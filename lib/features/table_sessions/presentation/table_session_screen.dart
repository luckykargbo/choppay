import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/constants/app_constants.dart';
import '../../../core/theme/choppay_colors.dart';
import '../../../core/widgets/choppay_buttons.dart';
import '../../../core/widgets/choppay_cards.dart';
import '../../../core/widgets/choppay_states.dart';
import '../../../data/models/choppay_models.dart';
import '../../../data/repositories/choppay_repository.dart';

/// Section 6 — Validated Table Session, Live Bill & Partial/Full Payment
class TableSessionScreen extends ConsumerStatefulWidget {
  const TableSessionScreen({super.key, required this.qrToken});

  final String qrToken;

  @override
  ConsumerState<TableSessionScreen> createState() => _TableSessionScreenState();
}

class _TableSessionScreenState extends ConsumerState<TableSessionScreen> {
  final _partialCtrl = TextEditingController();
  bool _ordering = false;

  @override
  void dispose() {
    _partialCtrl.dispose();
    super.dispose();
  }

  Future<void> _addMealToTable(String tableId, FoodItemModel meal) async {
    setState(() => _ordering = true);
    try {
      await ref.read(chopPayRepositoryProvider).addTableOrder(
        tableId: tableId,
        placedByRole: 'customer',
        items: [
          {'foodItemId': meal.id, 'quantity': 1},
        ],
      );
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('${meal.name} added to your table bill')),
      );
      setState(() {});
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    } finally {
      if (mounted) setState(() => _ordering = false);
    }
  }

  void _openPartialPaymentDialog(TableSessionModel session, String tableLabel) {
    _partialCtrl.text = (session.outstandingAmountMinor / 100).toStringAsFixed(2);
    showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Pay Partial Table Bill'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Outstanding balance: ${AppConstants.formatMoney(session.outstandingAmountMinor)}',
              style: Theme.of(ctx).textTheme.bodySmall,
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _partialCtrl,
              keyboardType: const TextInputType.numberWithOptions(decimal: true),
              decoration: const InputDecoration(
                labelText: 'Amount to pay (NLe)',
                prefixText: 'NLe ',
              ),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Cancel'),
          ),
          ElevatedButton(
            onPressed: () {
              final val = double.tryParse(_partialCtrl.text.trim());
              if (val == null || val <= 0) return;
              final minor = (val * 100).round();
              if (minor > session.outstandingAmountMinor) {
                ScaffoldMessenger.of(context).showSnackBar(
                  const SnackBar(
                    content: Text('Amount cannot exceed the outstanding balance.'),
                  ),
                );
                return;
              }
              Navigator.pop(ctx);
              context.push('/payment', extra: {
                'tableSessionId': session.id,
                'partialAmountMinor': minor,
                'title': '$tableLabel Partial Bill',
                'amountMinor': minor,
              });
            },
            child: const Text('Continue'),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final repo = ref.watch(chopPayRepositoryProvider);

    return Scaffold(
      appBar: AppBar(
        title: const Text('Table Bill & Dine-In'),
        actions: [
          IconButton(
            tooltip: 'Refresh table bill',
            icon: const Icon(Icons.refresh_rounded),
            onPressed: () => setState(() {}),
          ),
        ],
      ),
      body: FutureBuilder<Map<String, dynamic>>(
        future: repo.validateTableQr(widget.qrToken),
        builder: (ctx, snap) {
          if (snap.connectionState == ConnectionState.waiting) {
            return const ChopPayLoadingView(message: 'Validating table QR code...');
          }
          if (snap.hasError || !snap.hasData) {
            return ChopPayErrorState(
              message: snap.error?.toString() ?? 'Invalid table QR code.',
              onRetry: () => setState(() {}),
            );
          }

          final data = snap.data!;
          final qrScope = (data['qrScope'] ?? 'table').toString();
          final restaurant = RestaurantModel.fromJson(
            Map<String, dynamic>.from(data['restaurant'] as Map),
          );

          // Restaurant-level QR code scanned -> let customer pick their table!
          if (qrScope == 'restaurant' || data['table'] == null) {
            final availableTables = (data['availableTables'] as List? ?? [])
                .map((e) => RestaurantTableModel.fromJson(
                      Map<String, dynamic>.from(e as Map),
                    ))
                .toList();
            return ListView(
              padding: const EdgeInsets.all(16),
              children: [
                Container(
                  padding: const EdgeInsets.all(18),
                  decoration: BoxDecoration(
                    color: ChopPayColors.darkGreen,
                    borderRadius: BorderRadius.circular(18),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        restaurant.name,
                        style: const TextStyle(
                          color: ChopPayColors.white,
                          fontSize: 19,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        '${restaurant.cuisineLabel} • ${restaurant.address}, ${restaurant.city}',
                        style: TextStyle(
                          color: ChopPayColors.white.withValues(alpha: 0.92),
                          fontSize: 13,
                        ),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        'Browse the menu for delivery/pre-order/dine-in, or select your table below to pay or order at your table.',
                        style: TextStyle(
                          color: ChopPayColors.white.withValues(alpha: 0.85),
                          fontSize: 12,
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 14),
                ChopPayPrimaryButton(
                  label: 'Browse Full Menu & Order',
                  icon: Icons.restaurant_menu_rounded,
                  onPressed: () => context.push('/restaurant/${restaurant.id}'),
                ),
                const SizedBox(height: 18),
                Text(
                  'Or Select Your Dine-In Table',
                  style: Theme.of(context).textTheme.titleMedium,
                ),
                const SizedBox(height: 10),
                if (availableTables.isEmpty)
                  const ChopPayEmptyState(
                    icon: Icons.table_restaurant_outlined,
                    title: 'No tables configured yet',
                    subtitle: 'Ask a server to assign your table.',
                  )
                else
                  ...availableTables.map(
                    (t) => Container(
                      margin: const EdgeInsets.only(bottom: 10),
                      child: ListTile(
                        tileColor: ChopPayColors.white,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(14),
                          side: const BorderSide(color: ChopPayColors.border),
                        ),
                        leading: const CircleAvatar(
                          backgroundColor: ChopPayColors.subtleSuccessGreen,
                          child: Icon(Icons.table_restaurant_rounded,
                              color: ChopPayColors.darkGreen),
                        ),
                        title: Text('Table ${t.tableNumber}',
                            style: Theme.of(context).textTheme.titleSmall),
                        subtitle: Text('Seats up to ${t.capacity}'),
                        trailing: const Icon(Icons.arrow_forward_ios_rounded, size: 16),
                        onTap: () => context.pushReplacement(
                          '/table-session/${Uri.encodeComponent(t.qrToken)}',
                        ),
                      ),
                    ),
                  ),
              ],
            );
          }

          final table = RestaurantTableModel.fromJson(
            Map<String, dynamic>.from(data['table'] as Map),
          );
          final sessionItems = (data['sessionItems'] as List? ?? [])
              .map((e) => Map<String, dynamic>.from(e as Map))
              .toList();
          final activeSession = data['activeSession'] is Map
              ? TableSessionModel.fromJson(
                  Map<String, dynamic>.from(data['activeSession'] as Map),
                  items: sessionItems,
                )
              : null;
          final menu = (data['menuItems'] as List? ?? [])
              .map((e) => FoodItemModel.fromJson(Map<String, dynamic>.from(e as Map)))
              .toList();

          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              // Verified Table Banner
              Container(
                padding: const EdgeInsets.all(18),
                decoration: BoxDecoration(
                  color: ChopPayColors.darkGreen,
                  borderRadius: BorderRadius.circular(18),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Expanded(
                          child: Text(
                            restaurant.name,
                            style: const TextStyle(
                              color: ChopPayColors.white,
                              fontSize: 18,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 10,
                            vertical: 4,
                          ),
                          decoration: BoxDecoration(
                            color: ChopPayColors.primaryGreen,
                            borderRadius: BorderRadius.circular(12),
                          ),
                          child: Text(
                            'Table ${table.tableNumber}',
                            style: const TextStyle(
                              color: ChopPayColors.white,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text(
                      restaurant.address,
                      style: TextStyle(
                        color: ChopPayColors.white.withValues(alpha: 0.85),
                        fontSize: 13,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 16),

              // Active Table Bill Card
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
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text('Current Table Bill',
                            style: Theme.of(context).textTheme.titleMedium),
                        ChopPayStatusBadge(
                          label: activeSession == null
                              ? 'No Orders Yet'
                              : activeSession.status.replaceAll('_', ' ').toUpperCase(),
                          isPositive: activeSession?.outstandingAmountMinor == 0,
                          isWarning: (activeSession?.outstandingAmountMinor ?? 0) > 0,
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    if (sessionItems.isEmpty)
                      Text(
                        'No meals on this table yet. Add meals from the menu below or ask your server to add your existing order.',
                        style: Theme.of(context).textTheme.bodySmall,
                      )
                    else ...[
                      ...sessionItems.map(
                        (item) => Padding(
                          padding: const EdgeInsets.only(bottom: 6),
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Expanded(
                                child: Text(
                                  '${item['quantity']}x ${item['itemNameSnapshot']}',
                                ),
                              ),
                              Text(
                                AppConstants.formatMoney(
                                  (item['lineTotalMinor'] as num).toInt(),
                                ),
                                style: const TextStyle(fontWeight: FontWeight.w600),
                              ),
                            ],
                          ),
                        ),
                      ),
                      const Divider(height: 20),
                      if (activeSession!.serviceFeeMinor > 0) ...[
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            const Text('ChopPay Service Fee (1.5%)'),
                            Text(AppConstants.formatMoney(
                                activeSession.serviceFeeMinor)),
                          ],
                        ),
                        const SizedBox(height: 4),
                      ],
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          const Text('Paid So Far'),
                          Text(AppConstants.formatMoney(
                              activeSession.paidAmountMinor)),
                        ],
                      ),
                      const SizedBox(height: 4),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          const Text(
                            'Outstanding Balance',
                            style: TextStyle(fontWeight: FontWeight.w700),
                          ),
                          Text(
                            AppConstants.formatMoney(
                                activeSession.outstandingAmountMinor),
                            style: const TextStyle(
                              fontWeight: FontWeight.w800,
                              fontSize: 17,
                              color: ChopPayColors.darkGreen,
                            ),
                          ),
                        ],
                      ),
                      if (activeSession.outstandingAmountMinor > 0) ...[
                        const SizedBox(height: 14),
                        ChopPayPrimaryButton(
                          label:
                              'Pay Full Bill • ${AppConstants.formatMoney(activeSession.outstandingAmountMinor)}',
                          onPressed: () => context.push('/payment', extra: {
                            'tableSessionId': activeSession.id,
                            'title': '${restaurant.name} (Table ${table.tableNumber})',
                            'amountMinor': activeSession.outstandingAmountMinor,
                          }),
                        ),
                        if (activeSession.allowsPartialPayment) ...[
                          const SizedBox(height: 8),
                          ChopPayOutlinedButton(
                            label: 'Split / Pay Partial Amount',
                            onPressed: () => _openPartialPaymentDialog(
                              activeSession,
                              'Table ${table.tableNumber}',
                            ),
                          ),
                        ],
                      ],
                    ],
                  ],
                ),
              ),
              const SizedBox(height: 20),
              Text('Order More for Table ${table.tableNumber}',
                  style: Theme.of(context).textTheme.titleMedium),
              const SizedBox(height: 10),
              ...menu.map(
                (m) => Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: FoodItemCard(
                    name: m.name,
                    description: m.description,
                    priceMinor: m.priceMinor,
                    isAvailable: m.canOrder && !_ordering,
                    imageUrl: m.imageUrl,
                    onAddToCart: () => _addMealToTable(table.id, m),
                  ),
                ),
              ),
            ],
          );
        },
      ),
    );
  }
}
