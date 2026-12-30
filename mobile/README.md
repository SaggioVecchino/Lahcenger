# Lahcenger for Android

A minimal Android app that shows the Lahcenger website full screen (a WebView).
It has one Java file and no libraries. The website does all the work, so changes
to it appear in the app without installing a new APK.

## Build the APK

You only need Docker. The first build downloads the Android tools and accepts
the Android SDK licence; later builds take about a minute.

1. Copy `.env.example` to `.env` and set `APP_URL` to your website's address.
2. In this folder, run:

   ```bash
   docker compose run --rm apk
   ```

The APK is written to `out/lahcenger.apk`.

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

- No push notifications: messages arrive while the app is open or was recently
  used. Android may stop it in the background.
- It needs an internet connection and a website that phones can reach.
- Use `https://`. With `http://`, messages and passwords travel unencrypted.
