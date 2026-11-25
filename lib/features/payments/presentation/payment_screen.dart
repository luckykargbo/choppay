import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../../core/constants/app_constants.dart';
import '../../../core/theme/choppay_colors.dart';
import '../../../core/widgets/choppay_buttons.dart';
import '../../../core/widgets/choppay_states.dart';
import '../../../data/repositories/choppay_repository.dart';

/// Screens 5.12, 5.13 & 5.14 — Payment Selection, Processing & Verification
/// Integrates with Monime (docs.monime.io) when configured on Convex backend,
/// and clearly labels Development Payment Simulator mode when Monime credentials
/// are not yet configured. NEVER pretends a simulated payment is a real transfer.
class PaymentScreen extends ConsumerStatefulWidget {
  const PaymentScreen({
    super.key,
    this.orderId,
    this.tableSessionId,
    this.partialAmountMinor,
    required this.title,
    required this.amountMinor,
  });

  final String? orderId;
  final String? tableSessionId;
  final int? partialAmountMinor;
  final String title;
  final int amountMinor;

  @override
  ConsumerState<PaymentScreen> createState() => _PaymentScreenState();
}

class _PaymentScreenState extends ConsumerState<PaymentScreen> {
  String _selectedMethod = '';
  bool _initiating = false;
  bool _verifying = false;
  String? _transactionRef;
  String? _checkoutUrl;
  bool _isSimulated = true;
  String _status = 'select'; // select | processing | succeeded | failed | cancelled
  String? _receiptNumber;
  String? _errorMsg;

  Future<void> _initiatePayment(String methodLabel) async {
    setState(() {
      _initiating = true;
      _errorMsg = null;
    });
    try {
      final repo = ref.read(chopPayRepositoryProvider);
      final res = await repo.initiatePayment(
        orderId: widget.orderId,
        tableSessionId: widget.tableSessionId,
        requestedPartialAmountMinor: widget.partialAmountMinor,
        paymentMethodLabel: methodLabel,
      );
      final payment = Map<String, dynamic>.from(res['payment'] as Map);
      setState(() {
        _transactionRef = payment['transactionReference']?.toString();
        _checkoutUrl = res['checkoutUrl']?.toString();
        _isSimulated = res['mode'] != 'monime';
        _status = 'processing';
        _initiating = false;
      });

      if (!_isSimulated && _checkoutUrl != null && _checkoutUrl!.isNotEmpty) {
        final uri = Uri.parse(_checkoutUrl!);
        if (await canLaunchUrl(uri)) {
          await launchUrl(uri, mode: LaunchMode.externalApplication);
        }
      }
    } catch (e) {
      setState(() {
        _initiating = false;
        _errorMsg = e.toString();
      });
    }
  }

  Future<void> _triggerSimulation(String outcome) async {
    if (_transactionRef == null) return;
    setState(() {
      _verifying = true;
      _errorMsg = null;
    });
    try {
      final repo = ref.read(chopPayRepositoryProvider);
      final res = await repo.completeSimulatedPayment(
        transactionReference: _transactionRef!,
        simulatedOutcome: outcome,
      );
      setState(() {
        _verifying = false;
        _status = outcome;
        _receiptNumber = res['receiptNumber']?.toString();
      });
    } catch (e) {
      setState(() {
        _verifying = false;
        _errorMsg = e.toString();
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final repo = ref.watch(chopPayRepositoryProvider);

    return Scaffold(
      appBar: AppBar(title: const Text('Pay with ChopPay')),
      body: FutureBuilder<Map<String, dynamic>>(
        future: repo.getPaymentProviderConfig(),
        builder: (ctx, snap) {
          if (snap.connectionState == ConnectionState.waiting && _status == 'select') {
            return const ChopPayLoadingView(message: 'Loading available payment methods...');
          }
          if (snap.hasError) {
            return ChopPayErrorState(
              message: snap.error.toString(),
              onRetry: () => setState(() {}),
            );
          }

          final config = snap.data ?? {};
          final isSimMode = config['isSimulated'] != false;
          final methods = (config['methods'] as List? ?? [])
              .map((e) => Map<String, dynamic>.from(e as Map))
              .toList();

          if (_selectedMethod.isEmpty && methods.isNotEmpty) {
            _selectedMethod = methods.first['label'].toString();
          }

          return ListView(
            padding: const EdgeInsets.all(20),
            children: [
              if (isSimMode) ...[
                const SimulationModeBanner(),
                const SizedBox(height: 16),
              ],
              // Authoritative Payment Amount Summary
              Container(
                padding: const EdgeInsets.all(18),
                decoration: BoxDecoration(
                  color: ChopPayColors.white,
                  borderRadius: BorderRadius.circular(18),
                  border: Border.all(color: ChopPayColors.border),
                ),
                child: Column(
                  children: [
                    Text(widget.title, style: Theme.of(context).textTheme.bodySmall),
                    const SizedBox(height: 6),
                    Text(
                      AppConstants.formatMoney(widget.amountMinor),
                      style: Theme.of(context).textTheme.displaySmall?.copyWith(
                            color: ChopPayColors.darkGreen,
                            fontSize: 30,
                          ),
                    ),
                    if (_transactionRef != null) ...[
                      const SizedBox(height: 8),
                      ChopPayStatusBadge(
                        label: 'Ref: $_transactionRef',
                        isPositive: false,
                      ),
                    ],
                  ],
                ),
              ),
              const SizedBox(height: 20),

              if (_errorMsg != null) ...[
                Container(
                  padding: const EdgeInsets.all(12),
                  margin: const EdgeInsets.only(bottom: 14),
                  decoration: BoxDecoration(
                    color: ChopPayColors.errorSurface,
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Text(
                    _errorMsg!,
                    style: const TextStyle(color: ChopPayColors.error, fontSize: 13),
                  ),
                ),
              ],

              if (_status == 'select') ...[
                Text('Available Payment Options',
                    style: Theme.of(context).textTheme.titleMedium),
                const SizedBox(height: 10),
                ...methods.map(
                  (m) {
                    final label = m['label'].toString();
                    final subtitle = m['subtitle'].toString();
                    final selected = _selectedMethod == label;
                    return Container(
                      margin: const EdgeInsets.only(bottom: 10),
                      child: InkWell(
                        onTap: () => setState(() => _selectedMethod = label),
                        borderRadius: BorderRadius.circular(14),
                        child: Container(
                          padding: const EdgeInsets.all(14),
                          decoration: BoxDecoration(
                            color: selected
                                ? ChopPayColors.subtleSuccessGreen
                                : ChopPayColors.white,
                            borderRadius: BorderRadius.circular(14),
                            border: Border.all(
                              color: selected
                                  ? ChopPayColors.primaryGreen
                                  : ChopPayColors.border,
                              width: selected ? 1.5 : 1,
                            ),
                          ),
                          child: Row(
                            children: [
                              const Icon(Icons.account_balance_wallet_outlined,
                                  color: ChopPayColors.secondaryGreen),
                              const SizedBox(width: 12),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(label,
                                        style: Theme.of(context).textTheme.titleSmall),
                                    Text(subtitle,
                                        style: Theme.of(context).textTheme.bodySmall),
                                  ],
                                ),
                              ),
                              Icon(
                                selected
                                    ? Icons.radio_button_checked
                                    : Icons.radio_button_off,
                                color: ChopPayColors.primaryGreen,
                              ),
                            ],
                          ),
                        ),
                      ),
                    );
                  },
                ),
                const SizedBox(height: 18),
                ChopPayPrimaryButton(
                  label:
                      'Authorise & Pay ${AppConstants.formatMoney(widget.amountMinor)}',
                  isLoading: _initiating,
                  onPressed: _selectedMethod.isEmpty
                      ? null
                      : () => _initiatePayment(_selectedMethod),
                ),
              ] else if (_status == 'processing') ...[
                Container(
                  padding: const EdgeInsets.all(18),
                  decoration: BoxDecoration(
                    color: ChopPayColors.white,
                    borderRadius: BorderRadius.circular(16),
                    border: Border.all(color: ChopPayColors.border),
                  ),
                  child: Column(
                    children: [
                      const CircularProgressIndicator(color: ChopPayColors.primaryGreen),
                      const SizedBox(height: 14),
                      Text(
                        _isSimulated
                            ? 'Development Simulator — Choose Test Outcome'
                            : 'Awaiting Monime Payment Verification',
                        style: Theme.of(context).textTheme.titleMedium,
                        textAlign: TextAlign.center,
                      ),
                      const SizedBox(height: 8),
                      Text(
                        _isSimulated
                            ? 'Backend payment verification & receipt generation will run for your selected test scenario:'
                            : 'Complete payment in the Monime checkout window. Your order updates automatically once our backend verifies the Monime webhook.',
                        textAlign: TextAlign.center,
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                      if (_isSimulated) ...[
                        const SizedBox(height: 16),
                        ChopPayPrimaryButton(
                          label: 'Simulate Verified Success',
                          isLoading: _verifying,
                          onPressed: () => _triggerSimulation('succeeded'),
                        ),
                        const SizedBox(height: 10),
                        ChopPayOutlinedButton(
                          label: 'Simulate Failed Payment',
                          onPressed: _verifying ? null : () => _triggerSimulation('failed'),
                        ),
                        const SizedBox(height: 10),
                        TextButton(
                          onPressed:
                              _verifying ? null : () => _triggerSimulation('cancelled'),
                          child: const Text('Simulate Customer Cancelled'),
                        ),
                      ],
                    ],
                  ),
                ),
              ] else if (_status == 'succeeded') ...[
                Container(
                  padding: const EdgeInsets.all(22),
                  decoration: BoxDecoration(
                    color: ChopPayColors.subtleSuccessGreen,
                    borderRadius: BorderRadius.circular(18),
                    border: Border.all(color: ChopPayColors.primaryGreen),
                  ),
                  child: Column(
                    children: [
                      const Icon(Icons.check_circle_rounded,
                          size: 56, color: ChopPayColors.primaryGreen),
                      const SizedBox(height: 12),
                      Text(
                        _isSimulated
                            ? 'Simulated Payment Confirmed'
                            : 'Payment Confirmed!',
                        style: Theme.of(context).textTheme.titleLarge,
                      ),
                      const SizedBox(height: 6),
                      if (_receiptNumber != null)
                        Text(
                          'Digital Receipt: $_receiptNumber',
                          style: const TextStyle(
                            fontWeight: FontWeight.w700,
                            color: ChopPayColors.darkGreen,
                          ),
                        ),
                      const SizedBox(height: 18),
                      ChopPayPrimaryButton(
                        label: 'Back to Orders & Receipts',
                        onPressed: () => context.go('/customer'),
                      ),
                    ],
                  ),
                ),
              ] else ...[
                Container(
                  padding: const EdgeInsets.all(20),
                  decoration: BoxDecoration(
                    color: ChopPayColors.errorSurface,
                    borderRadius: BorderRadius.circular(16),
                  ),
                  child: Column(
                    children: [
                      const Icon(Icons.error_outline_rounded,
                          size: 48, color: ChopPayColors.error),
                      const SizedBox(height: 10),
                      Text(
                        _status == 'cancelled'
                            ? 'Payment Cancelled'
                            : 'Payment Failed',
                        style: Theme.of(context).textTheme.titleMedium,
                      ),
                      const SizedBox(height: 14),
                      ChopPayPrimaryButton(
                        label: 'Retry Payment',
                        onPressed: () => setState(() => _status = 'select'),
                      ),
                    ],
                  ),
                ),
              ],
            ],
          );
        },
      ),
    );
  }
}
