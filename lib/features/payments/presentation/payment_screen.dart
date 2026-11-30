import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../../core/constants/app_constants.dart';
import '../../../core/theme/choppay_colors.dart';
import '../../../core/widgets/choppay_buttons.dart';
import '../../../core/widgets/choppay_states.dart';
import '../../../data/repositories/choppay_repository.dart';
import '../../authentication/providers/auth_provider.dart';

/// Complete Payment Selection, Initiation, Verification & Receipt Screen
/// Supports:
/// - Orange Money SL (Monime m17 Payment Code with +232 phone validation)
/// - Q Money SL (Monime m13 Payment Code with +232 phone validation)
/// - Monime Hosted Checkout (Orange Money, Q Money, AfriMoney & SL Banks)
/// - Clearly-labelled Development Payment Simulator when live Monime env vars are unset
/// NEVER assumes payment succeeded upon app return — always verifies on backend.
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

  /// Validates Sierra Leone 8-digit subscriber number (with optional 0 / 232 / +232 prefix).
  static String? validateSierraLeonePhone(String raw) {
    final digits = raw.replaceAll(RegExp(r'[\s\-()]'), '');
    String core = digits;
    if (core.startsWith('+232')) {
      core = core.substring(4);
    } else if (core.startsWith('232')) {
      core = core.substring(3);
    } else if (core.startsWith('0')) {
      core = core.substring(1);
    }
    if (!RegExp(r'^\d{8}$').hasMatch(core)) {
      return 'Enter a valid Sierra Leone mobile number (e.g. +232 76 123 456)';
    }
    return null;
  }

  @override
  ConsumerState<PaymentScreen> createState() => _PaymentScreenState();
}

class _PaymentScreenState extends ConsumerState<PaymentScreen> {
  final _phoneCtrl = TextEditingController();
  String _selectedChannel = '';
  String _selectedLabel = '';
  bool _requiresPhone = false;

  bool _initiating = false;
  bool _verifying = false;
  String? _transactionRef;
  String? _checkoutUrl;
  String? _paymentCode;
  String? _ussdCode;
  bool _isSimulated = true;
  String _status = 'select'; // select | processing | succeeded | failed | cancelled | expired
  String? _receiptNumber;
  String? _errorMsg;
  Timer? _pollTimer;

  @override
  void initState() {
    super.initState();
    final savedPhone = ref.read(authControllerProvider).profile?.phoneNumber?.trim();
    if (savedPhone != null && savedPhone.isNotEmpty) {
      _phoneCtrl.text = savedPhone;
    }
  }

  @override
  void dispose() {
    _pollTimer?.cancel();
    _phoneCtrl.dispose();
    super.dispose();
  }

  void _startLiveStatusPolling() {
    _pollTimer?.cancel();
    if (_isSimulated || _transactionRef == null) return;
    _pollTimer = Timer.periodic(const Duration(seconds: 10), (_) {
      if (!mounted || _status != 'processing' || _verifying) return;
      _verifyLiveMonimeStatus(silent: true);
    });
  }

  Future<void> _initiatePayment() async {
    if (_requiresPhone) {
      final phoneErr = PaymentScreen.validateSierraLeonePhone(_phoneCtrl.text);
      if (phoneErr != null) {
        setState(() => _errorMsg = phoneErr);
        return;
      }
    }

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
        paymentChannel: _selectedChannel.isNotEmpty ? _selectedChannel : null,
        customerPhoneNumber: _requiresPhone ? _phoneCtrl.text.trim() : null,
        paymentMethodLabel: _selectedLabel,
      );
      final payment = Map<String, dynamic>.from(res['payment'] as Map);
      setState(() {
        _transactionRef = payment['transactionReference']?.toString();
        _checkoutUrl = res['checkoutUrl']?.toString();
        _paymentCode = res['paymentCode']?.toString();
        _ussdCode = res['ussdCode']?.toString();
        _isSimulated = res['mode'] != 'monime';
        _status = 'processing';
        _initiating = false;
      });
      _startLiveStatusPolling();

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

  /// Queries backend Monime GET verification endpoint — never trusts client return!
  Future<void> _verifyLiveMonimeStatus({bool silent = false}) async {
    if (_transactionRef == null) return;
    if (!silent) {
      setState(() {
        _verifying = true;
        _errorMsg = null;
      });
    }
    try {
      final res = await ref
          .read(chopPayRepositoryProvider)
          .verifyMonimePaymentStatus(_transactionRef!);
      final status = (res['status'] ?? 'processing').toString();
      final settlement = res['settlement'] is Map
          ? Map<String, dynamic>.from(res['settlement'] as Map)
          : null;
      if (!mounted) return;
      if (status != 'processing') {
        _pollTimer?.cancel();
      }
      setState(() {
        _verifying = false;
        _status = status;
        _receiptNumber = settlement?['receiptNumber']?.toString();
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _verifying = false;
        if (!silent) _errorMsg = e.toString();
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
          if (snap.connectionState == ConnectionState.waiting &&
              _status == 'select') {
            return const ChopPayLoadingView(
              message: 'Loading available Sierra Leone payment channels...',
            );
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

          if (_selectedChannel.isEmpty && methods.isNotEmpty) {
            final first = methods.first;
            _selectedChannel = (first['channel'] ?? first['id'] ?? '').toString();
            _selectedLabel = (first['label'] ?? '').toString();
            _requiresPhone = first['requiresPhoneNumber'] == true;
          }

          return ListView(
            padding: const EdgeInsets.all(20),
            children: [
              if (isSimMode) ...[
                const SimulationModeBanner(),
                const SizedBox(height: 16),
              ],

              // Authoritative Payment Amount Header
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
                      InkWell(
                        onTap: () {
                          Clipboard.setData(ClipboardData(text: _transactionRef!));
                          ScaffoldMessenger.of(context).showSnackBar(
                            const SnackBar(content: Text('Transaction reference copied')),
                          );
                        },
                        borderRadius: BorderRadius.circular(12),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            ChopPayStatusBadge(
                              label: 'Ref: $_transactionRef',
                              isPositive: false,
                            ),
                            const SizedBox(width: 6),
                            const Icon(Icons.copy_rounded,
                                size: 15, color: ChopPayColors.textSecondary),
                          ],
                        ),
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
                Text('Select Payment Method',
                    style: Theme.of(context).textTheme.titleMedium),
                const SizedBox(height: 10),
                ...methods.map(
                  (m) {
                    final channel = (m['channel'] ?? m['id'] ?? '').toString();
                    final label = (m['label'] ?? '').toString();
                    final subtitle = (m['subtitle'] ?? '').toString();
                    final needsPhone = m['requiresPhoneNumber'] == true;
                    final selected = _selectedChannel == channel;

                    final icon = channel == 'orange_money'
                        ? Icons.phone_android_rounded
                        : channel == 'afrimoney'
                            ? Icons.mobile_friendly_rounded
                            : channel == 'q_money'
                                ? Icons.smartphone_rounded
                                : Icons.account_balance_wallet_outlined;

                    return Container(
                      margin: const EdgeInsets.only(bottom: 10),
                      child: InkWell(
                        onTap: () => setState(() {
                          _selectedChannel = channel;
                          _selectedLabel = label;
                          _requiresPhone = needsPhone;
                          _errorMsg = null;
                        }),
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
                              Container(
                                width: 40,
                                height: 40,
                                decoration: BoxDecoration(
                                  color: selected
                                      ? ChopPayColors.primaryGreen
                                      : ChopPayColors.background,
                                  borderRadius: BorderRadius.circular(10),
                                ),
                                child: Icon(
                                  icon,
                                  color: selected
                                      ? ChopPayColors.white
                                      : ChopPayColors.secondaryGreen,
                                ),
                              ),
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

                if (_requiresPhone) ...[
                  const SizedBox(height: 10),
                  TextField(
                    controller: _phoneCtrl,
                    keyboardType: TextInputType.phone,
                    decoration: InputDecoration(
                      labelText: _selectedChannel == 'orange_money'
                          ? 'Orange Money Phone Number (+232) *'
                          : _selectedChannel == 'afrimoney'
                              ? 'AfriMoney / Africell Phone Number (+232) *'
                              : 'Q Money Phone Number (+232) *',
                      hintText: _selectedChannel == 'afrimoney'
                          ? '+232 77 123 456'
                          : '+232 76 123 456',
                      prefixIcon: const Icon(Icons.phone_outlined),
                    ),
                  ),
                  const SizedBox(height: 10),
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: ChopPayColors.subtleSuccessGreen,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: ChopPayColors.border),
                    ),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Icon(Icons.info_outline_rounded,
                            size: 18, color: ChopPayColors.darkGreen),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            _selectedChannel == 'orange_money'
                                ? 'Orange Money SL (m17): Enter your active Orange Money number. Monime will issue a one-time USSD payment code to authorize with your Orange Money PIN.'
                                : _selectedChannel == 'afrimoney'
                                    ? 'AfriMoney / Africell Money SL (m18): Enter your active Africell number. Monime will issue a one-time USSD payment code to authorize with your AfriMoney PIN.'
                                    : 'Q Money SL (m13): Enter your active Q Money number. Monime will issue a one-time USSD payment code to authorize with your Q Money PIN.',
                            style: Theme.of(context).textTheme.bodySmall,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],

                const SizedBox(height: 18),
                ChopPayPrimaryButton(
                  label:
                      'Authorise & Pay ${AppConstants.formatMoney(widget.amountMinor)}',
                  isLoading: _initiating,
                  onPressed: _selectedChannel.isEmpty ? null : _initiatePayment,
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
                      const CircularProgressIndicator(
                        color: ChopPayColors.primaryGreen,
                      ),
                      const SizedBox(height: 14),
                      Text(
                        _isSimulated
                            ? 'Development Simulator — Choose Test Outcome'
                            : 'Awaiting Monime Payment Verification',
                        style: Theme.of(context).textTheme.titleMedium,
                        textAlign: TextAlign.center,
                      ),
                      if (_paymentCode != null || _ussdCode != null) ...[
                        const SizedBox(height: 12),
                        Container(
                          width: double.infinity,
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: ChopPayColors.subtleSuccessGreen,
                            borderRadius: BorderRadius.circular(12),
                          ),
                          child: Column(
                            children: [
                                if (_ussdCode != null)
                                  Text(
                                    'Dial USSD: $_ussdCode',
                                    style: const TextStyle(
                                      fontWeight: FontWeight.w800,
                                      fontSize: 16,
                                      color: ChopPayColors.darkGreen,
                                    ),
                                  ),
                                if (_paymentCode != null)
                                  Text(
                                    'Payment Code: $_paymentCode',
                                    style: const TextStyle(
                                      fontWeight: FontWeight.w600,
                                      color: ChopPayColors.textPrimary,
                                    ),
                                  ),
                                const SizedBox(height: 6),
                                TextButton.icon(
                                  onPressed: () {
                                    final toCopy = _ussdCode ?? _paymentCode ?? '';
                                    Clipboard.setData(ClipboardData(text: toCopy));
                                    ScaffoldMessenger.of(context).showSnackBar(
                                      const SnackBar(
                                        content: Text('Payment code copied to clipboard'),
                                      ),
                                    );
                                  },
                                  icon: const Icon(Icons.copy_rounded, size: 16),
                                  label: const Text('Copy Payment Code'),
                                ),
                              ],
                            ),
                          ),
                        ],
                        const SizedBox(height: 8),
                        Text(
                          _isSimulated
                              ? 'Backend verification, transaction ledger sync, and digital receipt issuance will execute for your selected test scenario:'
                              : 'Authorise the payment on your phone (Orange Money / Q Money / Monime Checkout), then tap Verify Payment Status below.',
                          textAlign: TextAlign.center,
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                        const SizedBox(height: 16),
                        if (_isSimulated) ...[
                          ChopPayPrimaryButton(
                            label: 'Simulate Verified Success',
                            isLoading: _verifying,
                            onPressed: () => _triggerSimulation('succeeded'),
                          ),
                          const SizedBox(height: 10),
                          ChopPayOutlinedButton(
                            label: 'Simulate Failed Payment',
                            onPressed:
                                _verifying ? null : () => _triggerSimulation('failed'),
                          ),
                          const SizedBox(height: 8),
                          Wrap(
                            spacing: 12,
                            alignment: WrapAlignment.center,
                            children: [
                              TextButton(
                                onPressed: _verifying
                                    ? null
                                    : () => _triggerSimulation('cancelled'),
                                child: const Text('Simulate Cancelled'),
                              ),
                              TextButton(
                                onPressed: _verifying
                                    ? null
                                    : () => _triggerSimulation('expired'),
                                child: const Text('Simulate Expired'),
                              ),
                            ],
                          ),
                        ] else ...[
                          if (_checkoutUrl != null && _checkoutUrl!.isNotEmpty) ...[
                            ChopPayOutlinedButton(
                              label: 'Open Monime Hosted Checkout',
                              icon: Icons.open_in_new_rounded,
                              onPressed: () async {
                                final uri = Uri.parse(_checkoutUrl!);
                                if (await canLaunchUrl(uri)) {
                                  await launchUrl(
                                    uri,
                                    mode: LaunchMode.externalApplication,
                                  );
                                }
                              },
                            ),
                            const SizedBox(height: 10),
                          ],
                          ChopPayPrimaryButton(
                            label: 'Verify Payment Status with Monime',
                            isLoading: _verifying,
                            onPressed: _verifyLiveMonimeStatus,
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
                        label: 'View Orders & Digital Receipts',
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
                            : _status == 'expired'
                                ? 'Payment Expired'
                                : 'Payment Failed',
                        style: Theme.of(context).textTheme.titleMedium,
                      ),
                      const SizedBox(height: 14),
                      ChopPayPrimaryButton(
                        label: 'Retry Payment',
                        onPressed: () => setState(() {
                          _status = 'select';
                          _transactionRef = null;
                          _paymentCode = null;
                          _ussdCode = null;
                        }),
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
