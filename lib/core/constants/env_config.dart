/// Public runtime configuration injected via `--dart-define`.
///
/// SECURITY RULE: NEVER place secret API keys (Monime tokens, Gemini keys,
/// Convex deploy keys, or service-role credentials) inside Flutter code.
/// All secrets live strictly in Convex Dashboard environment variables.
class EnvConfig {
  EnvConfig._();

  static const String convexDeploymentUrl = String.fromEnvironment(
    'CONVEX_DEPLOYMENT_URL',
    defaultValue: '',
  );

  static const String googleWebClientId = String.fromEnvironment(
    'GOOGLE_WEB_CLIENT_ID',
    defaultValue: '',
  );

  static bool get isLiveConvexConfigured =>
      convexDeploymentUrl.trim().isNotEmpty &&
      convexDeploymentUrl.startsWith('https://');

  static bool get isGoogleOAuthConfigured =>
      googleWebClientId.trim().isNotEmpty;
}
