package com.lahcenger.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

/** Receives new messages from Firebase, even when the app is closed. */
public class PushService extends FirebaseMessagingService {
    private static final String CHANNEL = "messages";
    private static final String PREFERENCES = "push";
    private static final String REGISTRATION_ID = "registration_id";

    static String getRegistrationId(Context context) {
        return context.getSharedPreferences(PREFERENCES, MODE_PRIVATE)
                .getString(REGISTRATION_ID, "");
    }

    @Override
    public void onRegistered(String registrationId) {
        getSharedPreferences(PREFERENCES, MODE_PRIVATE)
                .edit().putString(REGISTRATION_ID, registrationId).apply();
        MainActivity activity = MainActivity.current;
        if (activity != null) activity.tellPage();
    }

    @Override
    public void onMessageReceived(RemoteMessage message) {
        String senderId = message.getData().get("sender_id");
        String sender = message.getData().get("sender_username");
        // The website already shows the message while the app is on screen.
        if (senderId == null || sender == null || MainActivity.visible) return;

        Intent open = new Intent(this, MainActivity.class)
                .putExtra(MainActivity.EXTRA_CHAT, senderId);
        PendingIntent onTap = PendingIntent.getActivity(this, senderId.hashCode(), open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        NotificationManager manager = getSystemService(NotificationManager.class);
        Notification.Builder builder;
        if (Build.VERSION.SDK_INT >= 26) {
            manager.createNotificationChannel(new NotificationChannel(CHANNEL,
                    getString(R.string.messages_channel), NotificationManager.IMPORTANCE_HIGH));
            builder = new Notification.Builder(this, CHANNEL);
        } else {
            builder = new Notification.Builder(this)
                    .setPriority(Notification.PRIORITY_HIGH)
                    .setDefaults(Notification.DEFAULT_ALL);
        }
        // One notification per friend: a newer message replaces the older one.
        manager.notify(senderId, 1, builder
                .setSmallIcon(R.drawable.ic_message)
                .setColor(getColor(R.color.brand))
                .setContentTitle(getString(R.string.app_name))
                .setContentText(getString(R.string.new_message, sender))
                .setCategory(Notification.CATEGORY_MESSAGE)
                .setContentIntent(onTap)
                .setAutoCancel(true)
                .build());
    }
}
