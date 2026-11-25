import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import '../../../core/theme/choppay_colors.dart';
import '../../../core/widgets/choppay_buttons.dart';

/// Section 6 — Customer Table QR Scanner
/// Scans opaque non-guessable table QR codes (`choppay_tbl_...`) and routes
/// to backend validation on TableSessionScreen. Also offers manual code entry
/// for low-light or camera-denied scenarios.
class QrScannerScreen extends StatefulWidget {
  const QrScannerScreen({super.key});

  @override
  State<QrScannerScreen> createState() => _QrScannerScreenState();
}

class _QrScannerScreenState extends State<QrScannerScreen> {
  final _manualCtrl = TextEditingController();
  bool _handled = false;

  void _onTokenDetected(String raw) {
    if (_handled) return;
    final clean = raw.trim();
    if (clean.isEmpty) return;
    setState(() => _handled = true);
    context.pushReplacement('/table-session/${Uri.encodeComponent(clean)}');
  }

  @override
  void dispose() {
    _manualCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Scan Restaurant Table QR')),
      body: Column(
        children: [
          Expanded(
            flex: 3,
            child: Stack(
              children: [
                MobileScanner(
                  onDetect: (capture) {
                    for (final barcode in capture.barcodes) {
                      final val = barcode.rawValue;
                      if (val != null && val.isNotEmpty) {
                        _onTokenDetected(val);
                        break;
                      }
                    }
                  },
                ),
                Center(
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
                Positioned(
                  bottom: 16,
                  left: 20,
                  right: 20,
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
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
                  Text('Or enter table code manually',
                      style: Theme.of(context).textTheme.titleSmall),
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
