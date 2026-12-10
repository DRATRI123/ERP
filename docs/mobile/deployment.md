# Building, signing and installing

## What gets built

| Artifact | Use |
|---|---|
| `app-release.apk` | Install directly on a phone (sideload) |
| `app-release.aab` | Upload to Google Play |

Both contain `libbilling_core.so` for `arm64-v8a`, `armeabi-v7a` and `x86_64`. Minimum Android
version: 8.0 (API 26).

## In GitHub Actions (recommended)

`.github/workflows/mobile.yml` runs on every change under `rust-core/` or `mobile/`:

1. **rust** — fmt, clippy, all Rust tests, JNI smoke test.
2. **app** — `npm ci`, TypeScript, Jest, Android JS bundle.
3. **android** — builds the Rust library with `cargo-ndk`, `expo prebuild`, then
   `./gradlew assembleRelease bundleRelease`, checks the `.so` is inside the APK, and uploads
   both files as the `billing-android-<commit>` artifact (Actions → run → Artifacts).

### Release signing

Without secrets the release build is signed with the debug key — fine for testing, refused by
Google Play. To sign with your own key add these repository secrets:

| Secret | Value |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | `base64 -w0 release.jks` |
| `ANDROID_KEYSTORE_PASSWORD` | keystore password |
| `ANDROID_KEY_ALIAS` | key alias |
| `ANDROID_KEY_PASSWORD` | key password |

Create a key once with
`keytool -genkeypair -v -keystore release.jks -alias billing -keyalg RSA -keysize 4096 -validity 10000`
and keep the file and passwords safe and **out of the repository**. For Play, enrol in Play App
Signing and use this as the upload key.

## On your own computer

Needs Node 22, JDK 17, Android SDK + NDK, Rust (`rustup`), `cargo install cargo-ndk`, perl and make.

```bash
# 1. engine for Android → mobile/modules/billing-core/android/src/main/jniLibs/
export ANDROID_NDK_HOME=$HOME/Android/Sdk/ndk/<version>
rust-core/scripts/build-android.sh            # or: build-android.sh arm64-v8a  (faster)

# 2. app
cd mobile
npm ci
npx expo prebuild --platform android
cd android && ./gradlew assembleRelease bundleRelease
# → app/build/outputs/apk/release/app-release.apk, app/build/outputs/bundle/release/app-release.aab
```

Development: after step 1, `npx expo run:android` installs a development build on a connected
phone or emulator. Expo Go cannot be used — it does not contain the Rust engine (the app shows
"Billing engine missing").

## Installing the APK on a phone

1. Download the APK (from the Actions artifact, unzip first).
2. Copy it to the phone or open the download on the phone.
3. Allow "Install unknown apps" for the app you open it with, when Android asks.
4. Open the app, create your business, and **set a PIN and make a first backup** (Settings).

Updates: install the newer APK over the old one (same signing key) — data is kept. A build
signed with a different key cannot update the installed app; Android requires uninstalling
first, which deletes the app's data. Make a backup before switching keys.

## Android permissions

| Permission | Why | When asked |
|---|---|---|
| Camera | barcode scanning | first scan |
| Biometric | fingerprint/face unlock | when turned on |
| Nearby devices (`BLUETOOTH_CONNECT`; `BLUETOOTH` up to Android 11) | printing to a paired Bluetooth printer | first time a printer is looked up or used |

No location, contacts, storage or microphone permission is requested. Bluetooth is limited to
printers already paired in Android's settings: the app never scans for devices.

## Release checklist

- `versionCode` / `version` bumped in `mobile/app.json`.
- CI green on the commit; artifact downloaded and installed on at least one real device.
- Create bill → share PDF → print preview → backup → restore on a second device.
- Bluetooth printer: pair it in Android settings → Settings → Bluetooth printer → print test page
  (checks width, QR support and a Gujarati/Hindi line) → print a bill with a Gujarati item name.
- Release signing secrets configured.
