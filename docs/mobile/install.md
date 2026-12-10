# Install and run the app

## What it looks like

These screenshots come from the app's own screens, run in a browser preview against the real
Rust billing engine with demo data. They were not taken on a phone, so the status bar and the
system navigation are missing.

| Home | Billing | A bill | New bill | Products |
|---|---|---|---|---|
| ![](screenshots/01-home.png) | ![](screenshots/02-billing.png) | ![](screenshots/03-bill-view.png) | ![](screenshots/04-new-bill.png) | ![](screenshots/05-products.png) |

| Reports | Settings | Home (ગુજરાતી) | Billing (ગુજરાતી) |
|---|---|---|---|
| ![](screenshots/06-reports.png) | ![](screenshots/07-settings.png) | ![](screenshots/08-gujarati-home.png) | ![](screenshots/09-gujarati-billing.png) |

Invoices that the app shares as PDF and prints. They are rendered by the app's own invoice code:

| A4, modern (English, UPI QR) | A4, GST (Gujarati) | 80 mm thermal |
|---|---|---|
| ![](screenshots/inv-en.png) | ![](screenshots/inv-gu.png) | ![](screenshots/inv-thermal.png) |

## 1. Get the APK

The **mobile** workflow in GitHub Actions builds the app on every push.

1. On GitHub, open the repository, then **Actions → mobile**.
2. Pick the latest green run on your branch.
3. At the bottom of the run page, under **Artifacts**, download `billing-android-<commit>`.
4. Unzip it. Inside are:
   - `app-release.apk`, which you install on a phone;
   - `app-release.aab`, which is only for uploading to Google Play.

Artifacts are kept for the repository's retention period (90 days by default).

Without the signing secrets (see section 5), the APK is signed with a debug key. That is fine for your
own phones. Google Play refuses it, and a later APK signed with a different key cannot update it:
uninstall the old one first, after taking a backup.

## 2. Install it on an Android phone

The app needs Android 8.0 or newer.

1. Copy `app-release.apk` to the phone, for example over WhatsApp to yourself, Google Drive or a
   USB cable. You can also run `adb install app-release.apk` from a computer.
2. Tap the file. Android asks you to allow **Install unknown apps** for the app you opened it
   from (Files, Chrome, Drive…). Allow it, go back, and tap **Install**.
3. Google Play Protect may warn that the app is unknown. Choose **Install anyway**. This happens
   because the app is not from the Play Store.

## 3. First launch

1. **Welcome.** Create your business: name, GSTIN (optional), state, address and phone. If you
   have a backup from another phone, choose **I have a backup — restore it** instead.
2. **Settings → App lock.** Set a PIN and, if you want, fingerprint or face unlock. The app then
   locks whenever it goes to the background.
3. **Settings → Backup.**
   - Make a first encrypted backup and save it outside the phone, such as on Google Drive.
   - Turn on **Automatic backup**. Choose a passphrase you will remember: without it a backup
     cannot be opened, and nobody can recover it for you.
   - Choose a folder for automatic backups, ideally a Drive or SD-card folder.
4. **Settings → Invoice design & printing.** Choose the template, paper size, invoice language
   (English, हिन्दी, ગુજરાતી), colours and signature. To show a UPI QR code for the amount due, add
   your UPI ID in the business profile (Settings → your business → Edit), then turn on the QR here.
5. **Settings → App language.** Changes the language of the app's screens.
6. **Products.** Add products by hand, scan barcodes, or use **Import** with a CSV file.

All data stays on the phone, in an encrypted database. The app does not need the internet.

### Bluetooth thermal printer (58 mm / 80 mm)

1. Pair the printer in Android's own **Settings → Bluetooth**. Its PIN is usually `0000` or
   `1234`.
2. In the app, go to **Settings → Bluetooth printer**, allow the "Nearby devices" permission,
   pick the printer and its width, and print a test page.
3. On any bill, tap **Print receipt on <printer>**.

Only paired classic-Bluetooth (SPP) ESC/POS printers are supported. Gujarati and Hindi text is
printed as an image, so it works on printers without Indian fonts.

## 4. Build and run from source (developers)

Expo Go cannot run this app because it does not include the native Rust engine; the app would
show "Billing engine missing". Use a development build or the release APK instead.

You need:
- Node 22;
- JDK 17;
- the Android SDK and NDK;
- Rust (`rustup`) and `cargo install cargo-ndk`;
- `perl` and `make`.

```bash
# Engine tests
cd rust-core
cargo test --release

# Build the engine for Android (writes into mobile/modules/billing-core/android/src/main/jniLibs)
export ANDROID_NDK_HOME=$HOME/Android/Sdk/ndk/<version>
scripts/build-android.sh arm64-v8a        # one ABI is faster; no argument builds all three

# App
cd ../mobile
npm ci
npm run typecheck
npm test
npx expo run:android                      # development build on a connected phone or emulator

# Release files
npx expo prebuild --platform android
cd android && ./gradlew assembleRelease bundleRelease
# → app/build/outputs/apk/release/app-release.apk
# → app/build/outputs/bundle/release/app-release.aab
```

[testing.md](testing.md) lists every test suite. [deployment.md](deployment.md) covers the Android
permissions and the release checklist.

## 5. Signing for Google Play

1. Create an upload key once and keep the file and passwords **outside the repository**:

   ```bash
   keytool -genkeypair -v -keystore release.jks -alias billing -keyalg RSA -keysize 4096 -validity 10000
   ```

2. Under GitHub **Settings → Secrets and variables → Actions**, add these secrets:

   | Secret | Value |
   |---|---|
   | `ANDROID_KEYSTORE_BASE64` | `base64 -w0 release.jks` |
   | `ANDROID_KEYSTORE_PASSWORD` | the keystore password |
   | `ANDROID_KEY_ALIAS` | `billing` |
   | `ANDROID_KEY_PASSWORD` | the key password |

The next workflow run signs the APK and AAB with that key. Upload the AAB to Google Play, with
Play App Signing turned on.
