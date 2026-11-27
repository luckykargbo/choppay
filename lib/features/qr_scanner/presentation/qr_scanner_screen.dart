import 'dart:async';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import '../../../core/theme/choppay_colors.dart';
import '../../../core/widgets/choppay_buttons.dart';

/// Section 6 — Customer Table & Storefront QR Scanner
/// Uses mobile_scanner 7.x (`SurfaceProducer` for Android Impeller/Vulkan),
/// explicit controller lifecycle management, actionable camera error recovery,
/// gallery QR scanning, and manual code entry fallback.
class QrScannerScreen extends StatefulWidget {
  const QrScannerScreen({super.key});

  @override
  State<QrScannerScreen> createState() => _QrScannerScreenState();
}

class _QrScannerScreenState extends State<QrScannerScreen> {
  final _manualCtrl = TextEditingController();
  final _picker = ImagePicker();
  late final MobileScannerController _controller;

  bool _handled = false;
  bool _torchOn = false;
  bool _scanningGallery = false;

  @override
  void initState() {
    super.initState();
    _controller = MobileScannerController(
      detectionSpeed: DetectionSpeed.noDuplicates,
      formats: const [BarcodeFormat.qrCode],
    );
  }

  Future<void> _onTokenDetected(String raw) async {
    if (_handled) return;
    final clean = raw.trim();
    if (clean.isEmpty) return;
    setState(() => _handled = true);
    try {
      await _controller.stop();
    } catch (_) {}
    if (!mounted) return;
    context.pushReplacement('/table-session/${Uri.encodeComponent(clean)}');
  }

  Future<void> _scanFromGallery() async {
    if (_scanningGallery) return;
    setState(() => _scanningGallery = true);
    try {
      final file = await _picker.pickImage(source: ImageSource.gallery);
      if (file == null || !mounted) return;
      final capture = await _controller.analyzeImage(file.path);
      String? found;
      if (capture != null) {
        for (final barcode in capture.barcodes) {
          final val = barcode.rawValue?.trim();
          if (val != null && val.isNotEmpty) {
            found = val;
            break;
          }
        }
      }
      if (!mounted) return;
      if (found != null) {
        await _onTokenDetected(found);
      } else {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('No valid ChopPay QR code was found in that image.'),
          ),
        );
      }
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Could not read QR from photo: $e')),
      );
    } finally {
      if (mounted) setState(() => _scanningGallery = false);
    }
  }

  Future<void> _retryCamera() async {
    try {
      await _controller.stop();
    } catch (_) {}
    try {
      await _controller.start();
    } catch (_) {}
    if (mounted) setState(() {});
  }

  @override
  void dispose() {
    _manualCtrl.dispose();
    unawaited(_controller.dispose());
    super.dispose();
  }

  String _friendlyErrorTitle(MobileScannerException error) {
    switch (error.errorCode) {
      case MobileScannerErrorCode.permissionDenied:
        return 'Camera permission required';
      case MobileScannerErrorCode.unsupported:
        return 'Camera unavailable on this device';
      default:
        return 'Camera could not start';
    }
  }

  String _friendlyErrorSubtitle(MobileScannerException error) {
    switch (error.errorCode) {
      case MobileScannerErrorCode.permissionDenied:
        return 'Allow Camera access for ChopPay in your Android Settings, then tap Retry — or scan a QR photo from your gallery below.';
      case MobileScannerErrorCode.unsupported:
        return 'You can still pick a QR code image from your gallery or type the table code below.';
      default:
        final detail = error.errorDetails?.message;
        if (detail != null && detail.trim().isNotEmpty) {
          return '$detail\nYou can retry the camera, pick a QR photo, or enter the code manually below.';
        }
        return 'Please retry starting the camera, scan a QR photo from your gallery, or enter the table code below.';
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Scan Restaurant Table QR'),
        actions: [
          IconButton(
            tooltip: 'Scan QR from gallery',
            icon: _scanningGallery
                ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  )
                : const Icon(Icons.photo_library_outlined),
            onPressed: _scanningGallery ? null : _scanFromGallery,
          ),
          IconButton(
            tooltip: _torchOn ? 'Turn flashlight off' : 'Turn flashlight on',
            icon: Icon(
              _torchOn ? Icons.flash_on_rounded : Icons.flash_off_rounded,
            ),
            onPressed: () async {
              try {
                await _controller.toggleTorch();
                if (mounted) setState(() => _torchOn = !_torchOn);
              } catch (_) {}
            },
          ),
          IconButton(
            tooltip: 'Switch camera',
            icon: const Icon(Icons.cameraswitch_outlined),
            onPressed: () async {
              try {
                await _controller.switchCamera();
              } catch (_) {}
            },
          ),
        ],
      ),
      body: Column(
        children: [
          Expanded(
            flex: 3,
            child: Stack(
              children: [
                MobileScanner(
                  controller: _controller,
                  tapToFocus: true,
                  useAppLifecycleState: true,
                  placeholderBuilder: (context) => const ColoredBox(
                    color: Colors.black,
                    child: Center(
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          CircularProgressIndicator(
                            color: ChopPayColors.primaryGreen,
                          ),
                          SizedBox(height: 12),
                          Text(
                            'Starting camera...',
                            style: TextStyle(color: Colors.white70),
                          ),
                        ],
                      ),
                    ),
                  ),
                  errorBuilder: (context, error) => Container(
                    color: const Color(0xFF101815),
                    width: double.infinity,
                    padding: const EdgeInsets.all(24),
                    child: Center(
                      child: SingleChildScrollView(
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            const Icon(
                              Icons.videocam_off_outlined,
                              color: ChopPayColors.primaryGreen,
                              size: 46,
                            ),
                            const SizedBox(height: 12),
                            Text(
                              _friendlyErrorTitle(error),
                              textAlign: TextAlign.center,
                              style: const TextStyle(
                                color: Colors.white,
                                fontSize: 16,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                            const SizedBox(height: 8),
                            Text(
                              _friendlyErrorSubtitle(error),
                              textAlign: TextAlign.center,
                              style: const TextStyle(
                                color: Colors.white70,
                                fontSize: 13,
                                height: 1.35,
                              ),
                            ),
                            const SizedBox(height: 16),
                            Wrap(
                              spacing: 10,
                              runSpacing: 10,
                              alignment: WrapAlignment.center,
                              children: [
                                ElevatedButton.icon(
                                  onPressed: _retryCamera,
                                  icon: const Icon(Icons.refresh_rounded, size: 18),
                                  label: const Text('Retry Camera'),
                                ),
                                OutlinedButton.icon(
                                  style: OutlinedButton.styleFrom(
                                    foregroundColor: Colors.white,
                                    side: const BorderSide(color: Colors.white54),
                                  ),
                                  onPressed: _scanningGallery ? null : _scanFromGallery,
                                  icon: const Icon(Icons.photo_library_outlined, size: 18),
                                  label: const Text('Scan from Gallery'),
                                ),
                              ],
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                  onDetect: (capture) {
                    for (final barcode in capture.barcodes) {
                      final val = barcode.rawValue;
                      if (val != null && val.isNotEmpty) {
                        unawaited(_onTokenDetected(val));
                        break;
                      }
                    }
                  },
                ),
                IgnorePointer(
                  child: Center(
                    child: Container(
                      width: 240,
                      height: 240,
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(20),
                        border: Border.all(
                          color: ChopPayColors.primaryGreen,
                          width: 3,
                        ),
                      ),
                    ),
                  ),
                ),
                Positioned(
                  bottom: 16,
                  left: 20,
                  right: 20,
                  child: IgnorePointer(
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 14,
                        vertical: 10,
                      ),
                      decoration: BoxDecoration(
                        color: ChopPayColors.textPrimary.withValues(alpha: 0.78),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: const Text(
                        'Point your camera at the ChopPay QR code on your restaurant table to view your bill or order food.',
                        textAlign: TextAlign.center,
                        style: TextStyle(color: ChopPayColors.white, fontSize: 12.5),
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
          Container(
            color: ChopPayColors.white,
            padding: const EdgeInsets.all(20),
            child: SafeArea(
              top: false,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    'Or enter table code manually',
                    style: Theme.of(context).textTheme.titleSmall,
                  ),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: _manualCtrl,
                          decoration: const InputDecoration(
                            hintText: 'choppay_tbl_...',
                            prefixIcon: Icon(Icons.qr_code_2_rounded),
                          ),
                          onSubmitted: _onTokenDetected,
                        ),
                      ),
                      const SizedBox(width: 10),
                      SizedBox(
                        width: 110,
                        child: ChopPayPrimaryButton(
                          label: 'Open',
                          onPressed: () => _onTokenDetected(_manualCtrl.text),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
