import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import '../../../core/constants/app_constants.dart';
import '../../../core/theme/choppay_colors.dart';
import '../../../core/widgets/choppay_buttons.dart';
import '../../../data/repositories/choppay_repository.dart';
import '../../authentication/providers/auth_provider.dart';
import '../../cart/providers/cart_provider.dart';

/// Screens 5.10 & 5.11 — Order Type Selection (Delivery / Pre-Order / Dine-In) & Checkout
class CheckoutScreen extends ConsumerStatefulWidget {
  const CheckoutScreen({super.key});

  @override
  ConsumerState<CheckoutScreen> createState() => _CheckoutScreenState();
}

class _CheckoutScreenState extends ConsumerState<CheckoutScreen> {
  String _orderType = 'delivery'; // delivery | pre_order | dine_in
  final _addressCtrl = TextEditingController();
  final _instructionsCtrl = TextEditingController();
  final _phoneCtrl = TextEditingController();
  final _promoCtrl = TextEditingController();
  DateTime _scheduledDateTime = DateTime.now().add(const Duration(hours: 2));
  bool _submitting = false;

  @override
  void initState() {
    super.initState();
    final prof = ref.read(authControllerProvider).profile;
    _phoneCtrl.text = prof?.phoneNumber ?? '';
  }

  @override
  void dispose() {
    _addressCtrl.dispose();
    _instructionsCtrl.dispose();
    _phoneCtrl.dispose();
    _promoCtrl.dispose();
    super.dispose();
  }

  Future<void> _pickSchedule() async {
    final date = await showDatePicker(
      context: context,
      firstDate: DateTime.now(),
      lastDate: DateTime.now().add(const Duration(days: 14)),
      initialDate: _scheduledDateTime,
    );
    if (date == null || !mounted) return;
    final time = await showTimePicker(
      context: context,
      initialTime: TimeOfDay.fromDateTime(_scheduledDateTime),
    );
    if (time == null || !mounted) return;
    setState(() {
      _scheduledDateTime =
          DateTime(date.year, date.month, date.day, time.hour, time.minute);
    });
  }

  Future<void> _createOrderAndPay() async {
    if (_orderType == 'delivery' && _addressCtrl.text.trim().isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Please enter your delivery address.')),
      );
      return;
    }

    setState(() => _submitting = true);
    try {
      final repo = ref.read(chopPayRepositoryProvider);
      final city = ref.read(authControllerProvider).selectedCity;
      final order = await repo.createOrderFromCart(
        orderType: _orderType,
        deliveryAddress: _orderType == 'delivery' ? _addressCtrl.text.trim() : null,
        deliveryCity: _orderType == 'delivery' ? city : null,
        deliveryInstructions: _instructionsCtrl.text.trim(),
        contactPhone: _phoneCtrl.text.trim(),
        scheduledFor:
            _orderType == 'pre_order' ? _scheduledDateTime.millisecondsSinceEpoch : null,
        promoCode: _promoCtrl.text.trim(),
      );

      ref.read(cartProvider.notifier).clear();
      if (!mounted) return;
      context.pushReplacement('/payment', extra: {
        'orderId': order.id,
        'title': 'Order ${order.orderReference}',
        'amountMinor': order.totalAmountMinor,
      });
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.toString())),
      );
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final cart = ref.watch(cartProvider);
    final total = cart.totalMinor(orderType: _orderType);

    return Scaffold(
      appBar: AppBar(title: const Text('Checkout')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Text('Select Order Type', style: Theme.of(context).textTheme.titleMedium),
          const SizedBox(height: 10),
          SegmentedButton<String>(
            segments: const [
              ButtonSegment(
                value: 'delivery',
                icon: Icon(Icons.delivery_dining_outlined),
                label: Text('Delivery'),
              ),
              ButtonSegment(
                value: 'pre_order',
                icon: Icon(Icons.schedule_rounded),
                label: Text('Pre-Order'),
              ),
              ButtonSegment(
                value: 'dine_in',
                icon: Icon(Icons.table_restaurant_outlined),
                label: Text('Dine-In'),
              ),
            ],
            selected: {_orderType},
            onSelectionChanged: (set) => setState(() => _orderType = set.first),
          ),
          const SizedBox(height: 18),
          if (_orderType == 'delivery') ...[
            TextField(
              controller: _addressCtrl,
              decoration: const InputDecoration(
                labelText: 'Delivery Address & Landmark *',
                hintText: 'e.g. 24 Wilkinson Road, near Lumley Roundabout',
                prefixIcon: Icon(Icons.location_on_outlined),
              ),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _instructionsCtrl,
              decoration: const InputDecoration(
                labelText: 'Delivery Instructions (Optional)',
                prefixIcon: Icon(Icons.notes_outlined),
              ),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _phoneCtrl,
              keyboardType: TextInputType.phone,
              decoration: const InputDecoration(
                labelText: 'Contact Phone Number',
                prefixIcon: Icon(Icons.phone_outlined),
              ),
            ),
          ] else if (_orderType == 'pre_order') ...[
            ListTile(
              tileColor: ChopPayColors.white,
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(14),
                side: const BorderSide(color: ChopPayColors.border),
              ),
              leading: const Icon(Icons.event_available_outlined,
                  color: ChopPayColors.primaryGreen),
              title: const Text('Scheduled Pickup / Dining Time'),
              subtitle: Text(
                DateFormat('EEE, d MMM yyyy • HH:mm').format(_scheduledDateTime),
              ),
              trailing: const Text('Change'),
              onTap: _pickSchedule,
            ),
          ] else ...[
            Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: ChopPayColors.subtleSuccessGreen,
                borderRadius: BorderRadius.circular(14),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    'Dining at the restaurant right now?',
                    style: TextStyle(
                      fontWeight: FontWeight.w700,
                      color: ChopPayColors.darkGreen,
                    ),
                  ),
                  const SizedBox(height: 6),
                  const Text(
                    'You can also scan your table QR code to attach orders directly to your table bill.',
                    style: TextStyle(fontSize: 13),
                  ),
                  const SizedBox(height: 10),
                  OutlinedButton.icon(
                    onPressed: () => context.push('/qr-scanner'),
                    icon: const Icon(Icons.qr_code_scanner_rounded),
                    label: const Text('Scan Table QR Code'),
                  ),
                ],
              ),
            ),
          ],
          const SizedBox(height: 16),
          TextField(
            controller: _promoCtrl,
            textCapitalization: TextCapitalization.characters,
            decoration: const InputDecoration(
              labelText: 'Restaurant Promo Code (Optional)',
              prefixIcon: Icon(Icons.local_offer_outlined),
            ),
          ),
          const SizedBox(height: 18),
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: ChopPayColors.white,
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: ChopPayColors.border),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Amount You Are Authorising',
                    style: Theme.of(context).textTheme.titleSmall),
                const SizedBox(height: 10),
                _Row('Items (${cart.totalItemCount})',
                    AppConstants.formatMoney(cart.subtotalMinor)),
                const SizedBox(height: 6),
                _Row('Platform Fee', AppConstants.formatMoney(cart.serviceFeeMinor)),
                if (_orderType == 'delivery') ...[
                  const SizedBox(height: 6),
                  _Row('Delivery Charge',
                      AppConstants.formatMoney(cart.deliveryFeeMinor)),
                ],
                const Divider(height: 20),
                _Row('Final Total', AppConstants.formatMoney(total), bold: true),
              ],
            ),
          ),
        ],
      ),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: ChopPayPrimaryButton(
            label: 'Continue to Payment • ${AppConstants.formatMoney(total)}',
            isLoading: _submitting,
            onPressed: cart.isEmpty ? null : _createOrderAndPay,
          ),
        ),
      ),
    );
  }
}

class _Row extends StatelessWidget {
  const _Row(this.label, this.value, {this.bold = false});

  final String label;
  final String value;
  final bool bold;

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(
          label,
          style: TextStyle(
            fontWeight: bold ? FontWeight.w700 : FontWeight.w500,
            color: bold ? ChopPayColors.textPrimary : ChopPayColors.textSecondary,
          ),
        ),
        Text(
          value,
          style: TextStyle(
            fontWeight: bold ? FontWeight.w800 : FontWeight.w600,
            fontSize: bold ? 17 : 14,
            color: bold ? ChopPayColors.darkGreen : ChopPayColors.textPrimary,
          ),
        ),
      ],
    );
  }
}
