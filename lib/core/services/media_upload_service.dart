import 'dart:convert';
import 'dart:io';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:http/http.dart' as http;
import 'package:image_picker/image_picker.dart';
import '../../data/repositories/choppay_repository.dart';

class MediaUploadException implements Exception {
  MediaUploadException(this.message);
  final String message;

  @override
  String toString() => message;
}

final mediaUploadServiceProvider = Provider<MediaUploadService>((ref) {
  return MediaUploadService(ref.watch(chopPayRepositoryProvider));
});

/// Native image picking (`image_picker`) + secure Convex `_storage` upload service.
/// Automatically compresses images (maxWidth: 1280, quality: 80) for Sierra Leone
/// mobile bandwidth efficiency and surfaces upload progress & clear error messages.
class MediaUploadService {
  MediaUploadService(this._repo, {ImagePicker? picker, http.Client? client})
      : _picker = picker ?? ImagePicker(),
        _client = client ?? http.Client();

  final ChopPayRepository _repo;
  final ImagePicker _picker;
  final http.Client _client;

  static const int maxUploadBytes = 8 * 1024 * 1024; // 8 MB safety ceiling

  /// Picks an image from camera or gallery and uploads it directly to Convex Storage.
  /// Returns the Convex `storageId` or `null` if the user cancelled selection.
  Future<String?> pickAndUploadImage({
    required ImageSource source,
    void Function(double progress)? onProgress,
  }) async {
    final XFile? file = await _picker.pickImage(
      source: source,
      maxWidth: 1280,
      maxHeight: 1280,
      imageQuality: 80,
    );
    if (file == null) return null;

    onProgress?.call(0.15);
    final bytes = await file.readAsBytes();
    if (bytes.isEmpty) {
      throw MediaUploadException('Selected image file is empty.');
    }
    if (bytes.length > maxUploadBytes) {
      throw MediaUploadException(
        'Image exceeds the 8 MB limit. Please select a smaller photograph.',
      );
    }

    final lowerName = file.name.toLowerCase();
    final contentType = lowerName.endsWith('.png')
        ? 'image/png'
        : lowerName.endsWith('.webp')
            ? 'image/webp'
            : 'image/jpeg';

    onProgress?.call(0.35);
    final uploadUrl = await _repo.generateUploadUrl();

    onProgress?.call(0.60);
    try {
      final response = await _client
          .post(
            Uri.parse(uploadUrl),
            headers: {'Content-Type': contentType},
            body: bytes,
          )
          .timeout(const Duration(seconds: 45));

      onProgress?.call(0.95);
      if (response.statusCode < 200 || response.statusCode >= 300) {
        throw MediaUploadException(
          'Image upload failed (HTTP ${response.statusCode}). Please retry.',
        );
      }

      final decoded = jsonDecode(response.body) as Map<String, dynamic>;
      final storageId = decoded['storageId']?.toString();
      if (storageId == null || storageId.isEmpty) {
        throw MediaUploadException('Convex Storage did not return a storageId.');
      }

      onProgress?.call(1.0);
      return storageId;
    } on SocketException {
      throw MediaUploadException(
        'No internet connection. Connect to Wi-Fi or mobile data and try uploading again.',
      );
    }
  }
}
