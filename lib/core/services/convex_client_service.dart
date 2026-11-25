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
/// cryptographic JWT verification and server-side RBAC on every request.
class ConvexClientService {
  ConvexClientService({
    String? deploymentUrl,
    http.Client? httpClient,
  })  : _deploymentUrl = (deploymentUrl ?? EnvConfig.convexDeploymentUrl)
            .replaceAll(RegExp(r'/+$'), ''),
        _client = httpClient ?? http.Client();

  final String _deploymentUrl;
  final http.Client _client;
  String? _authToken;

  bool get isConfigured =>
      _deploymentUrl.isNotEmpty && _deploymentUrl.startsWith('https://');

  void setAuthToken(String? idToken) {
    _authToken = idToken;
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
    Map<String, dynamic> args,
  ) async {
    if (!isConfigured) {
      throw ConvexException(
        'Convex deployment URL is not configured. Pass --dart-define=CONVEX_DEPLOYMENT_URL=https://<your-deployment>.convex.cloud',
        code: 'UNCONFIGURED',
      );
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
          .timeout(const Duration(seconds: 20));

      final decoded = jsonDecode(response.body) as Map<String, dynamic>;

      if (response.statusCode == 200 && decoded['status'] == 'success') {
        return decoded['value'];
      }

      final errorMsg = decoded['errorMessage']?.toString() ??
          decoded['errorData']?.toString() ??
          'Request failed (${response.statusCode})';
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
