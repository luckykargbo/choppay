/// Public runtime configuration injected via `--dart-define`.
///
/// SECURITY RULE: NEVER place secret API keys (Monime tokens, Gemini keys,
/// Convex deploy keys, or service-role credentials) inside Flutter code.
/// All secrets live strictly in Convex Dashboard environment variables.
class EnvConfig {
  EnvConfig._();

  /// Public Convex deployment URL (safe to embed in mobile builds; overrideable via --dart-define).
  static const String convexDeploymentUrl = String.fromEnvironment(
    'CONVEX_DEPLOYMENT_URL',
    defaultValue: 'https://lovely-hedgehog-598.convex.cloud',
  );

  /// Public Google OAuth Web Client ID (non-secret; required for Android/iOS OIDC ID token).
  static const String googleWebClientId = String.fromEnvironment(
    'GOOGLE_WEB_CLIENT_ID',
    defaultValue:
        '596165977401-sv97kmb8t5120hh4ll3918sp34juao74.apps.googleusercontent.com',
  );

  static bool get isLiveConvexConfigured =>
      convexDeploymentUrl.trim().isNotEmpty &&
      convexDeploymentUrl.startsWith('https://');

  static bool get isGoogleOAuthConfigured =>
      googleWebClientId.trim().isNotEmpty;
}
