package com.lahcenger.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.NotificationManager;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

/** Shows the Lahcenger website full screen. */
public class MainActivity extends Activity {
    static final String EXTRA_CHAT = "chat";
    private static final int PICK_IMAGE = 1;
    private static final int ASK_NOTIFICATIONS = 2;

    /** The activity while it exists, for PushService. */
    static volatile MainActivity current;
    /** Whether the user is looking at the app right now. */
    static volatile boolean visible;

    private WebView webView;
    private View errorView;
    private boolean loadFailed;
    private ValueCallback<Uri[]> pendingFile;
    private String chatToOpen = "";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        webView = createWebView();
        errorView = createErrorView();
        FrameLayout root = new FrameLayout(this);
        root.addView(webView);
        root.addView(errorView);
        keepClearOfSystemBars(root);
        setContentView(root);

        current = this;
        readChatToOpen(getIntent());
        webView.loadUrl(BuildConfig.APP_URL);
    }

    @SuppressLint("SetJavaScriptEnabled") // The website is a React app.
    private WebView createWebView() {
        WebView view = new WebView(this);
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true); // Keeps the user logged in.
        settings.setMediaPlaybackRequiresUserGesture(false); // New message sound.
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        view.setWebViewClient(new PageClient());
        view.setWebChromeClient(new FilePickerClient());
        if (BuildConfig.PUSH_ENABLED) {
            view.addJavascriptInterface(new PageBridge(), "LahcengerApp");
        }
        return view;
    }

    private View createErrorView() {
        TextView message = new TextView(this);
        message.setText(R.string.cannot_connect);
        message.setTextColor(Color.WHITE);
        message.setTextSize(18);
        message.setGravity(Gravity.CENTER);

        Button retry = new Button(this);
        retry.setText(R.string.retry);
        retry.setOnClickListener(v -> webView.reload());

        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setGravity(Gravity.CENTER);
        layout.setBackgroundResource(R.color.brand);
        layout.setVisibility(View.GONE);
        int wrap = LinearLayout.LayoutParams.WRAP_CONTENT;
        layout.addView(message, new LinearLayout.LayoutParams(wrap, wrap));
        layout.addView(retry, new LinearLayout.LayoutParams(wrap, wrap));
        return layout;
    }

    /** Android 15+ draws apps behind the system bars and the keyboard. */
    private void keepClearOfSystemBars(View root) {
        if (Build.VERSION.SDK_INT < 35) return;
        root.setBackgroundResource(R.color.brand);
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            Insets bars = insets.getInsets(WindowInsets.Type.systemBars()
                    | WindowInsets.Type.displayCutout()
                    | WindowInsets.Type.ime());
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return WindowInsets.CONSUMED;
        });
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        readChatToOpen(intent);
        tellPage();
    }

    private void readChatToOpen(Intent intent) {
        String chat = intent.getStringExtra(EXTRA_CHAT);
        if (chat == null) return;
        synchronized (this) {
            chatToOpen = chat;
        }
    }

    /** Makes the page read PageBridge again; see useAndroidApp.js. */
    void tellPage() {
        runOnUiThread(() -> {
            if (current != this) return;
            webView.evaluateJavascript(
                    "window.dispatchEvent(new Event('lahcenger-app'))", null);
        });
    }

    @Override
    protected void onStart() {
        super.onStart();
        visible = true;
        getSystemService(NotificationManager.class).cancelAll();
    }

    @Override
    protected void onStop() {
        visible = false;
        super.onStop();
    }

    @Override
    public void onBackPressed() {
        if (webView.canGoBack()) {
            webView.goBack();
        } else {
            moveTaskToBack(true); // Like the home button: stay connected.
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode != PICK_IMAGE || pendingFile == null) return;
        Uri image = resultCode == RESULT_OK && data != null ? data.getData() : null;
        pendingFile.onReceiveValue(image == null ? null : new Uri[] {image});
        pendingFile = null;
    }

    @Override
    protected void onDestroy() {
        if (current == this) current = null;
        webView.destroy();
        super.onDestroy();
    }

    /** What the website can call, as window.LahcengerApp. */
    private class PageBridge {
        /** Called once the user is logged in. Empty until Firebase answers. */
        @JavascriptInterface
        public String getRegistrationId() {
            runOnUiThread(MainActivity.this::askToShowNotifications);
            return PushService.getRegistrationId(MainActivity.this);
        }

        /** The friend whose notification was tapped, given only once. */
        @JavascriptInterface
        public String takeChatToOpen() {
            synchronized (MainActivity.this) {
                String chat = chatToOpen;
                chatToOpen = "";
                return chat;
            }
        }
    }

    private void askToShowNotifications() {
        if (Build.VERSION.SDK_INT < 33) return;
        String permission = Manifest.permission.POST_NOTIFICATIONS;
        if (checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[] {permission}, ASK_NOTIFICATIONS);
        }
    }

    private class PageClient extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            Uri home = Uri.parse(BuildConfig.APP_URL);
            if (home.getScheme().equals(url.getScheme())
                    && home.getAuthority().equalsIgnoreCase(url.getAuthority())) {
                return false;
            }
            // Other websites open in the browser, never inside the app.
            if ("http".equals(url.getScheme()) || "https".equals(url.getScheme())) {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, url));
                } catch (ActivityNotFoundException ignored) {
                    // No browser installed.
                }
            }
            return true;
        }

        @Override
        public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
            loadFailed = false;
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (!request.isForMainFrame()) return;
            loadFailed = true;
            errorView.setVisibility(View.VISIBLE);
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            if (!loadFailed) errorView.setVisibility(View.GONE);
        }
    }

    private class FilePickerClient extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (pendingFile != null) pendingFile.onReceiveValue(null);
            pendingFile = callback;
            Intent intent = new Intent(Intent.ACTION_GET_CONTENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("image/*")
                    .putExtra(Intent.EXTRA_MIME_TYPES, params.getAcceptTypes());
            try {
                startActivityForResult(intent, PICK_IMAGE);
            } catch (ActivityNotFoundException e) {
                pendingFile = null;
                return false;
            }
            return true;
        }
    }
}
