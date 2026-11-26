# ChopPay Google OAuth Configuration Guide (Android, iOS & Convex)

ChopPay enforces **Google OAuth ONLY** (no Apple sign-in, no Phone/SMS OTP login, no Facebook login).
No placeholder credentials are activated in this repository. Follow the steps below to enable live Google Sign-In.

---

## 1. Google Cloud Console Setup

1. Open **Google Cloud Console → APIs & Services → OAuth consent screen**:
   - Configure App Name (`ChopPay`), support email, and scopes (`openid`, `email`, `profile`).
2. Create **three OAuth 2.0 Client IDs** under **APIs & Services → Credentials**:
   - **Web Application Client ID** *(used as `GOOGLE_CLIENT_ID` in Convex and `GOOGLE_WEB_CLIENT_ID` in Flutter `--dart-define` so Google issues verifiable OIDC ID Tokens)*.
   - **Android Client ID**:
     - Package name: `sl.choppay.choppay`
     - **Testing/Debug SHA-1** *(verified on this machine)*:
       `E1:F7:8C:F5:87:87:01:C5:C7:7A:D2:4B:B5:BB:62:05:0E:C7:A3:0F`
     - **Production Release SHA-1**: Add a second Android OAuth Client ID (or update SHA-1) from your Play Store upload keystore (`keytool -list -v -keystore choppay-release.jks -alias choppay`) before Play Store release.
   - **iOS Client ID** *(required when compiling on macOS/Xcode)*:
     - Bundle ID: `sl.choppay.choppay`
     - Copy the generated **Reversed Client ID** (`com.googleusercontent.apps.<id>`).

---

## 2. Convex Backend Activation

1. Store your Web OAuth Client ID securely in Convex Dashboard (never in Flutter source):
   ```powershell
   npx convex env set GOOGLE_CLIENT_ID <your-web-client-id>.apps.googleusercontent.com
   ```
2. Uncomment the provider block in `convex/auth.config.ts`:
   ```ts
   export default {
     providers: [
       {
         domain: "https://accounts.google.com",
         applicationID: process.env.GOOGLE_CLIENT_ID!,
       },
     ],
   };
   ```
3. Push the updated auth config:
   ```powershell
   npx convex dev --once
   ```

---

## 3. Android & iOS Client Configuration

- **Android:** No secrets in `AndroidManifest.xml`. Pass your Web Client ID at build time:
  ```powershell
  flutter build apk --release \
    --dart-define=CONVEX_DEPLOYMENT_URL=https://lovely-hedgehog-598.convex.cloud \
    --dart-define=GOOGLE_WEB_CLIENT_ID=<your-web-client-id>.apps.googleusercontent.com
  ```
- **iOS (`ios/Runner/Info.plist` on macOS):** Add `GIDClientID` (your iOS Client ID), `GIDServerClientID` (your Web Client ID), and `CFBundleURLTypes` containing your reversed iOS client ID before running `flutter build ipa --release`.

---

## 4. Provisioning the First Platform Administrator

Public onboarding intentionally blocks Administrator self-selection. To provision your first Admin securely:
1. Sign in once through ChopPay with your Google account.
2. Open the **Convex Dashboard → Data → `profiles`** (`https://dashboard.convex.dev/d/lovely-hedgehog-598`).
3. Edit your own profile document and set `accountType: "admin"` and `onboardingCompleted: true`.
