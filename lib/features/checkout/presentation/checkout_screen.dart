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
import 'location_picker_screen.dart';

/// Screens 5.10 & 5.11 — Order Type Selection (Delivery / 1–3+ Day Pre-Order / Dine-In),
/// Saved Address Auto-Fill, ChopPay Escrow Protection Notice & Checkout.
class CheckoutScreen extends ConsumerStatefulWidget {
  const CheckoutScreen({super.key});

  @override
  ConsumerState<CheckoutScreen> createState() => _CheckoutScreenState();
}

class _CheckoutScreenState extends ConsumerState<CheckoutScreen> {
  String _orderType = 'delivery'; // delivery | pre_order | dine_in
  bool _preOrderDelivery = true;
  final _addressCtrl = TextEditingController();
  final _instructionsCtrl = TextEditingController();
  final _phoneCtrl = TextEditingController();
  final _promoCtrl = TextEditingController();
  late DateTime _scheduledDateTime;
  bool _submitting = false;
  double? _deliveryLat;
  double? _deliveryLng;
  List<Map<String, dynamic>> _savedAddresses = const [];

  @override
  void initState() {
    super.initState();
    final cart = ref.read(cartProvider);
    final leadHrs = cart.maxLeadTimeHours;
    if (cart.requiresPreOrder) {
      _orderType = 'pre_order';
    }
    _scheduledDateTime = DateTime.now().add(
      Duration(hours: leadHrs > 2 ? leadHrs + 2 : 48),
    );
    final prof = ref.read(authControllerProvider).profile;
    _phoneCtrl.text = prof?.phoneNumber ?? '';
    _loadSavedAddresses();
  }

  Future<void> _loadSavedAddresses() async {
    try {
      final list = await ref.read(chopPayRepositoryProvider).listAddresses();
      if (!mounted) return;
      setState(() {
        _savedAddresses = list;
        if (_addressCtrl.text.trim().isEmpty && list.isNotEmpty) {
          final def = list.firstWhere(
            (a) => a['isDefault'] == true,
            orElse: () => list.first,
          );
          final line = (def['addressLine'] ?? '').toString();
          final landmark = (def['landmark'] ?? '').toString();
          _addressCtrl.text = landmark.isNotEmpty ? '$line ($landmark)' : line;
        }
      });
    } catch (_) {}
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
    final cart = ref.read(cartProvider);
    final minDate = DateTime.now().add(
      Duration(hours: cart.maxLeadTimeHours > 0 ? cart.maxLeadTimeHours : 1),
    );
    final initial =
        _scheduledDateTime.isBefore(minDate) ? minDate : _scheduledDateTime;
    final date = await showDatePicker(
      context: context,
      firstDate: DateTime(minDate.year, minDate.month, minDate.day),
      lastDate: DateTime.now().add(const Duration(days: 30)),
      initialDate: initial,
    );
    if (date == null || !mounted) return;
    final time = await showTimePicker(
      context: context,
      initialTime: TimeOfDay.fromDateTime(initial),
    );
    if (time == null || !mounted) return;
    setState(() {
      _scheduledDateTime =
          DateTime(date.year, date.month, date.day, time.hour, time.minute);
    });
  }

  Future<void> _createOrderAndPay() async {
    final needsDeliveryAddress =
        _orderType == 'delivery' || (_orderType == 'pre_order' && _preOrderDelivery);
    if (needsDeliveryAddress && _addressCtrl.text.trim().isEmpty) {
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
        deliveryAddress: needsDeliveryAddress ? _addressCtrl.text.trim() : null,
        deliveryCity: needsDeliveryAddress ? city : null,
        deliveryLatitude: needsDeliveryAddress ? _deliveryLat : null,
        deliveryLongitude: needsDeliveryAddress ? _deliveryLng : null,
        deliveryInstructions: _instructionsCtrl.text.trim(),
        contactPhone: _phoneCtrl.text.trim(),
        scheduledFor:
            _orderType == 'pre_order' ? _scheduledDateTime.millisecondsSinceEpoch : null,
        promoCode: _promoCtrl.text.trim(),
      );

      // Server cart already consumed by createOrderFromCart — clear local copy cleanly
      await ref.read(cartProvider.notifier).clear(syncServer: false);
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
    final total = cart.totalMinor(
      orderType: _orderType,
      preOrderHasDelivery: _preOrderDelivery,
    );
    final showDeliveryFields =
        _orderType == 'delivery' || (_orderType == 'pre_order' && _preOrderDelivery);

    return Scaffold(
      appBar: AppBar(title: const Text('Checkout')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          // ChopPay Escrow Protection Banner
          Container(
            padding: const EdgeInsets.all(14),
            margin: const EdgeInsets.only(bottom: 16),
            decoration: BoxDecoration(
              color: ChopPayColors.subtleSuccessGreen,
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: ChopPayColors.primaryGreen.withValues(alpha: 0.4)),
            ),
            child: const Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Icon(Icons.verified_user_rounded,
                    color: ChopPayColors.darkGreen, size: 22),
                SizedBox(width: 10),
                Expanded(
                  child: Text(
                    'Protected by ChopPay Escrow: Your money is safely held by ChopPay until your food arrives. You will receive a private 6-digit delivery code to share ONLY when your food is delivered.',
                    style: TextStyle(
                      fontSize: 12.5,
                      color: ChopPayColors.darkGreen,
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                ),
              ],
            ),
          ),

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

          if (_orderType == 'pre_order') ...[
            if (cart.maxLeadTimeHours >= 24)
              Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: Text(
                  'This dish requires at least ${(cart.maxLeadTimeHours / 24).ceil()} day(s) preparation lead time. Funds stay safely held in ChopPay Escrow until delivery.',
                  style: const TextStyle(
                    fontSize: 12.5,
                    color: ChopPayColors.secondaryGreen,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ListTile(
              tileColor: ChopPayColors.white,
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(14),
                side: const BorderSide(color: ChopPayColors.border),
              ),
              leading: const Icon(Icons.event_available_outlined,
                  color: ChopPayColors.primaryGreen),
              title: const Text('Scheduled Delivery / Pickup Date'),
              subtitle: Text(
                DateFormat('EEE, d MMM yyyy • HH:mm').format(_scheduledDateTime),
              ),
              trailing: const Text('Change'),
              onTap: _pickSchedule,
            ),
            const SizedBox(height: 8),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              activeThumbColor: ChopPayColors.primaryGreen,
              title: const Text('Deliver this pre-order to my address'),
              subtitle: const Text('Turn off for in-person pickup'),
              value: _preOrderDelivery,
              onChanged: (v) => setState(() => _preOrderDelivery = v),
            ),
            const SizedBox(height: 8),
          ],

          if (showDeliveryFields) ...[
            if (_savedAddresses.isNotEmpty) ...[
              Text('Saved Addresses',
                  style: Theme.of(context).textTheme.bodySmall),
              const SizedBox(height: 6),
              Wrap(
                spacing: 8,
                runSpacing: 6,
                children: _savedAddresses.map((addr) {
                  final label = (addr['label'] ?? 'Address').toString();
                  final line = (addr['addressLine'] ?? '').toString();
                  return ActionChip(
                    avatar: const Icon(Icons.location_on_outlined, size: 16),
                    label: Text(label),
                    onPressed: () => setState(() => _addressCtrl.text = line),
                  );
                }).toList(),
              ),
              const SizedBox(height: 10),
            ],
            SizedBox(
              width: double.infinity,
              child: OutlinedButton.icon(
                onPressed: () async {
                  final picked = await Navigator.of(context).push<PickedDeliveryLocation>(
                    MaterialPageRoute(
                      builder: (_) => LocationPickerScreen(
                        initialLatitude: _deliveryLat,
                        initialLongitude: _deliveryLng,
                      ),
                    ),
                  );
                  if (picked != null && mounted) {
                    setState(() {
                      _deliveryLat = picked.latitude;
                      _deliveryLng = picked.longitude;
                      _addressCtrl.text = picked.address;
                    });
                  }
                },
                icon: Icon(
                  _deliveryLat != null
                      ? Icons.gps_fixed_rounded
                      : Icons.add_location_alt_outlined,
                  color: ChopPayColors.primaryGreen,
                ),
                label: Text(
                  _deliveryLat != null
                      ? 'GPS Pin Attached (${_deliveryLat!.toStringAsFixed(4)}, ${_deliveryLng!.toStringAsFixed(4)}) • Change'
                      : 'Pin My Live Location on Map (Optional)',
                ),
              ),
            ),
            const SizedBox(height: 10),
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
                labelText: 'Custom Food / Delivery Instructions (Optional)',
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
          ] else if (_orderType == 'dine_in') ...[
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
                Text('Amount Held in ChopPay Escrow',
                    style: Theme.of(context).textTheme.titleSmall),
                const SizedBox(height: 10),
                _Row('Items (${cart.totalItemCount})',
                    AppConstants.formatMoney(cart.subtotalMinor)),
                const SizedBox(height: 6),
                _Row('ChopPay Service Fee (1.5%)',
                    AppConstants.formatMoney(cart.serviceFeeMinor)),
                if (showDeliveryFields) ...[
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
            label: 'Pay into Escrow • ${AppConstants.formatMoney(total)}',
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
