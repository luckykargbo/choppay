import 'package:flutter/services.dart';
import 'package:google_sign_in/google_sign_in.dart';
import '../constants/env_config.dart';

class GoogleAuthResult {
  const GoogleAuthResult({
    required this.idToken,
    required this.email,
    required this.displayName,
    this.photoUrl,
  });

  final String idToken;
  final String email;
  final String displayName;
  final String? photoUrl;
}

/// Google OAuth ONLY authentication service.
/// Strictly excludes Apple sign-in, Phone/SMS OTP login, and Facebook login.
class GoogleAuthService {
  GoogleAuthService()
      : _googleSignIn = GoogleSignIn(
          scopes: const ['email', 'profile', 'openid'],
          serverClientId: EnvConfig.isGoogleOAuthConfigured
              ? EnvConfig.googleWebClientId
              : null,
        );

  final GoogleSignIn _googleSignIn;

  Future<GoogleAuthResult?> signInWithGoogle() async {
    try {
      // Ensure interactive sign-in always opens the Google account chooser
      // cleanly and issues a fresh OIDC ID token even after a previous failure.
      if (_googleSignIn.currentUser != null) {
        try {
          await _googleSignIn.signOut();
        } catch (_) {}
      }

      final account = await _googleSignIn.signIn();
      if (account == null) return null;

      final auth = await account.authentication;
      final idToken = auth.idToken;
      if (idToken == null || idToken.isEmpty) {
        throw StateError(
          'Google OAuth did not return an ID Token. Ensure GOOGLE_WEB_CLIENT_ID is configured.',
        );
      }

      return GoogleAuthResult(
        idToken: idToken,
        email: account.email,
        displayName: account.displayName ?? account.email.split('@').first,
        photoUrl: account.photoUrl,
      );
    } on PlatformException catch (e) {
      throw StateError(
        'Google Sign-In failed (${e.code}): ${e.message ?? 'Please check your internet connection and Google account permissions.'}',
      );
    }
  }

  /// Restores an existing Google OAuth session silently on app launch.
  Future<GoogleAuthResult?> restoreSession() async {
    try {
      final account = await _googleSignIn.signInSilently();
      if (account == null) return null;
      final auth = await account.authentication;
      final idToken = auth.idToken;
      if (idToken == null || idToken.isEmpty) return null;
      return GoogleAuthResult(
        idToken: idToken,
        email: account.email,
        displayName: account.displayName ?? account.email.split('@').first,
        photoUrl: account.photoUrl,
      );
    } catch (_) {
      return null;
    }
  }

  /// Silently obtains a fresh Google OIDC ID Token when the 1-hour JWT expires.
  /// Clears Android's cached auth token first so Play Services mints a fresh `exp`.
  Future<String?> refreshIdTokenSilently() async {
    try {
      GoogleSignInAccount? account = _googleSignIn.currentUser;
      if (account != null) {
        try {
          await account.clearAuthCache();
        } catch (_) {}
      }
      account = await _googleSignIn.signInSilently(suppressErrors: true) ?? account;
      if (account == null) return null;
      final auth = await account.authentication;
      final freshToken = auth.idToken;
      if (freshToken == null || freshToken.isEmpty) return null;
      return freshToken;
    } catch (_) {
      return null;
    }
  }

  Future<void> signOut() async {
    try {
      await _googleSignIn.signOut();
    } catch (_) {
      // Ignore sign-out errors on unsupported desktop test runners
    }
  }
}
