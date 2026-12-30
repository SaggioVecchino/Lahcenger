#!/bin/bash
# Runs inside the container started by docker-compose.yml.
set -euo pipefail
cd /project

# Android only installs an update signed with the same key as the installed
# app, so the key is created once and then reused.
if [ ! -f signing/release.p12 ]; then
  mkdir -p signing
  head -c 24 /dev/urandom | base64 | tr -d '/+=\n' > signing/password.txt
  keytool -genkeypair -storetype PKCS12 -keystore signing/release.p12 \
    -storepass:file signing/password.txt -alias lahcenger \
    -keyalg RSA -keysize 3072 -validity 10000 -dname "CN=Lahcenger"
  echo "Created a new signing key in mobile/signing. Back it up."
fi

# Build on the container's own disk: much faster than a Windows folder.
rm -rf /tmp/build && mkdir /tmp/build
cp -r app signing build.gradle settings.gradle gradle.properties /tmp/build/
cd /tmp/build
gradle --no-daemon -g /home/gradle/.gradle assembleRelease

mkdir -p /project/out
cp app/build/outputs/apk/release/app-release.apk /project/out/lahcenger.apk
echo "Done: mobile/out/lahcenger.apk (opens $APP_URL)"
