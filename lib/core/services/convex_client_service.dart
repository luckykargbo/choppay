import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:http/http.dart' as http;
import '../constants/env_config.dart';

class ConvexException implements Exception {
  ConvexException(this.message, {this.code, this.statusCode});

  final String message;
  final String? code;
  final int? statusCode;

  @override
  String toString() => message;
}

/// Official HTTPS client for Convex Cloud (`/api/query`, `/api/mutation`, `/api/action`).
/// Attaches the verified Google OIDC JWT as a Bearer token so Convex executes
/// cryptographic JWT verification and server-side RBAC on every request, and
/// automatically refreshes expired 1-hour Google OIDC ID tokens before/on 401.
class ConvexClientService {
  ConvexClientService({
    String? deploymentUrl,
    http.Client? httpClient,
    this.onRefreshAuthToken,
  })  : _deploymentUrl = (deploymentUrl ?? EnvConfig.convexDeploymentUrl)
            .replaceAll(RegExp(r'/+$'), ''),
        _client = httpClient ?? http.Client();

  final String _deploymentUrl;
  final http.Client _client;
  Future<String?> Function()? onRefreshAuthToken;
  String? _authToken;
  Future<String?>? _refreshInFlight;

  bool get isConfigured =>
      _deploymentUrl.isNotEmpty && _deploymentUrl.startsWith('https://');

  void setAuthToken(String? idToken) {
    _authToken = idToken;
  }

  /// Checks whether a JWT's `exp` claim is expired or within 120 seconds of expiry.
  static bool isJwtExpiringSoon(String? token) {
    if (token == null || token.isEmpty) return false;
    try {
      final parts = token.split('.');
      if (parts.length != 3) return false;
      final normalized = base64Url.normalize(parts[1]);
      final payload =
          jsonDecode(utf8.decode(base64Url.decode(normalized))) as Map<String, dynamic>;
      final exp = (payload['exp'] as num?)?.toInt();
      if (exp == null) return false;
      final nowSec = DateTime.now().millisecondsSinceEpoch ~/ 1000;
      return exp <= nowSec + 120;
    } catch (_) {
      return false;
    }
  }

  Future<String?> _refreshTokenDeduplicated() async {
    final refresher = onRefreshAuthToken;
    if (refresher == null) return null;
    if (_refreshInFlight != null) return _refreshInFlight!;
    final future = refresher();
    _refreshInFlight = future;
    try {
      final fresh = await future;
      if (fresh != null && fresh.isNotEmpty) {
        _authToken = fresh;
      }
      return fresh;
    } finally {
      _refreshInFlight = null;
    }
  }

  bool _isAuthFailure(int statusCode, String message) {
    if (statusCode == 401) return true;
    final lower = message.toLowerCase();
    return lower.contains('oidc') ||
        lower.contains('jwt') ||
        lower.contains('expired') ||
        lower.contains('unauthenticated') ||
        lower.contains('invalid auth') ||
        lower.contains('could not verify');
  }

  Future<dynamic> query(String path, [Map<String, dynamic> args = const {}]) {
    return _call('query', path, args);
  }

  Future<dynamic> mutation(String path, [Map<String, dynamic> args = const {}]) {
    return _call('mutation', path, args);
  }

  Future<dynamic> action(String path, [Map<String, dynamic> args = const {}]) {
    return _call('action', path, args);
  }

  Future<dynamic> _call(
    String kind,
    String path,
    Map<String, dynamic> args, {
    bool retriedAfterRefresh = false,
  }) async {
    if (!isConfigured) {
      throw ConvexException(
        'Convex deployment URL is not configured. Pass --dart-define=CONVEX_DEPLOYMENT_URL=https://<your-deployment>.convex.cloud',
        code: 'UNCONFIGURED',
      );
    }

    // Proactively refresh the 1-hour Google OIDC ID token before it expires!
    if (!retriedAfterRefresh && isJwtExpiringSoon(_authToken)) {
      await _refreshTokenDeduplicated();
    }

    final uri = Uri.parse('$_deploymentUrl/api/$kind');
    final headers = <String, String>{
      'Content-Type': 'application/json',
      if (_authToken != null && _authToken!.isNotEmpty)
        'Authorization': 'Bearer $_authToken',
    };

    try {
      final response = await _client
          .post(
            uri,
            headers: headers,
            body: jsonEncode({
              'path': path,
              'args': args,
              'format': 'json',
            }),
          )
          .timeout(const Duration(seconds: 25));

      Map<String, dynamic> decoded = const {};
      if (response.body.isNotEmpty) {
        try {
          final parsed = jsonDecode(response.body);
          if (parsed is Map<String, dynamic>) {
            decoded = parsed;
          }
        } catch (_) {}
      }

      if (response.statusCode == 200 && decoded['status'] == 'success') {
        return decoded['value'];
      }

      final errorMsg = decoded['errorMessage']?.toString() ??
          decoded['errorData']?.toString() ??
          'Request failed (${response.statusCode})';

      // Reactive 401 / expired-JWT recovery: refresh Google ID token and retry once seamlessly
      if (!retriedAfterRefresh &&
          _authToken != null &&
          _isAuthFailure(response.statusCode, errorMsg)) {
        final refreshed = await _refreshTokenDeduplicated();
        if (refreshed != null && refreshed.isNotEmpty) {
          return _call(kind, path, args, retriedAfterRefresh: true);
        }
        // For public read-only queries, retry once without the expired Bearer header
        // so browsing menus & restaurants never fails with 401.
        if (kind == 'query' &&
            (path == 'restaurants:getRestaurantDetails' ||
                path == 'restaurants:discoverRestaurants' ||
                path == 'restaurants:getCustomerHomeData' ||
                path == 'payments:getPaymentProviderConfig')) {
          _authToken = null;
          return _call(kind, path, args, retriedAfterRefresh: true);
        }
        throw ConvexException(
          'Your Google session expired. Please sign out and sign in again to continue.',
          code: 'SESSION_EXPIRED',
          statusCode: 401,
        );
      }

      throw ConvexException(errorMsg, statusCode: response.statusCode);
    } on TimeoutException {
      throw ConvexException(
        'Slow internet connection detected. Please check your network and try again.',
        code: 'TIMEOUT',
      );
    } on SocketException {
      throw ConvexException(
        'You appear to be offline. Connect to mobile data or Wi-Fi and retry.',
        code: 'OFFLINE',
      );
    }
  }
}
