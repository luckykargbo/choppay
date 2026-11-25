# ChopPay Phase 10 — Release Build & Signing Guide (Android & iOS)

## 1. Pre-Configured Live Convex Endpoint
ChopPay defaults to your live Convex deployment (`https://lovely-hedgehog-598.convex.cloud`) in `lib/core/constants/env_config.dart`, overrideable at build time via `--dart-define`. Zero private keys exist in the Flutter app.

---

## 2. Android APK & Play Store App Bundle (AAB)

### Installable Testing APK
```powershell
flutter build apk --release --dart-define=CONVEX_DEPLOYMENT_URL=https://lovely-hedgehog-598.convex.cloud --dart-define=GOOGLE_WEB_CLIENT_ID=<your-google-web-client-id>
```
Output: `build/app/outputs/flutter-apk/app-release.apk`

### Google Play Store App Bundle (AAB)
```powershell
flutter build appbundle --release --dart-define=CONVEX_DEPLOYMENT_URL=https://lovely-hedgehog-598.convex.cloud --dart-define=GOOGLE_WEB_CLIENT_ID=<your-google-web-client-id>
```
Output: `build/app/outputs/bundle/release/app-release.aab`

### Production Release Keystore (Required Before Google Play Upload)
1. Generate a private upload keystore (keep outside Git):
   ```powershell
   keytool -genkey -v -keystore choppay-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias choppay
   ```
2. Create `android/key.properties` (already ignored by `.gitignore`) and configure `signingConfigs.release` in `android/app/build.gradle.kts`.
3. Register the release SHA-1 fingerprint in **Google Cloud Console → Credentials → Android OAuth Client (`sl.choppay.choppay`)** so Google OAuth sign-in succeeds on physical Android phones.

---

## 3. iOS IPA Build (Requires macOS + Xcode + Apple Developer Account)

iOS `.ipa` binaries cannot be compiled on Windows. On a macOS machine with Xcode installed:
1. Open `ios/Runner.xcworkspace` in Xcode and select your Apple Developer Team & Bundle Identifier (`sl.choppay.choppay`).
2. Add your iOS Google OAuth reversed client ID (`CFBundleURLTypes`) to `ios/Runner/Info.plist`.
3. Build the signed archive:
   ```bash
   flutter build ipa --release \
     --dart-define=CONVEX_DEPLOYMENT_URL=https://lovely-hedgehog-598.convex.cloud \
     --dart-define=GOOGLE_WEB_CLIENT_ID=<your-google-web-client-id>
   ```
Output: `build/ios/ipa/choppay.ipa`
