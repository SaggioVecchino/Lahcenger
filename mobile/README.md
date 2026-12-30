# Lahcenger for Android

A minimal Android app that shows the Lahcenger website full screen (a WebView).
The website does all the work, so changes to it appear in the app without
installing a new APK. Firebase, for notifications, is the only library.

## Build the APK

You only need Docker. The first build downloads the Android tools and accepts
the Android SDK licence; later builds take about a minute.

1. Copy `.env.example` to `.env` and set `APP_URL` to your website's address.
2. In this folder, run:

   ```bash
   docker compose run --rm apk
   ```

The APK is written to `out/lahcenger.apk`.

## Push notifications (optional)

Without this setup the app works, but shows no notifications.

1. On https://console.firebase.google.com, create a project (free; Google
   Analytics is not needed).
2. Add an **Android** app to it with the package name `com.lahcenger.app`, and
   save the `google-services.json` it gives you as `app/google-services.json`.
3. In **Project settings > Service accounts**, click **Generate new private
   key**. This file is **private**: anyone who has it can notify your users.
4. On the server, turn that file into one line:

   ```bash
   base64 -w0 your-key.json
   ```

   and add it to the server's `.env` (the one with `SECRET_KEY`):

   ```text
   FIREBASE_KEY_BASE64=the_long_line
   ```

   Then delete the key file and restart with
   `docker compose -f docker-compose.prod.yml up -d --build`. The backend log
   says `Push notifications are on`.
5. Build the APK again and install it. Allow notifications when asked.

A notification says who wrote, never what: messages do not go through Google.
Logging out stops them for that phone.

## Install it

Copy the APK to an Android phone (7.0 or later), open it and allow installing
from that source when asked.

## Keep the signing key

The first build creates `signing/`, which Git ignores. **Back it up and keep it
private.** Without it, Android refuses to update the installed app; it has to be
uninstalled first.

## When to rebuild

Only when `APP_URL` or a file in this folder changes. Increase `versionCode` in
`app/build.gradle` for each APK you share.

## Limits

- Notifications need Google Play services on the phone. Android holds them back
  after a "Force stop" in the settings, until the app is opened again.
- It needs an internet connection and a website that phones can reach.
- Use `https://`. With `http://`, messages and passwords travel unencrypted.
