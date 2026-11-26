import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import '../../../core/constants/app_constants.dart';
import '../../../core/theme/choppay_colors.dart';
import '../../../core/widgets/choppay_buttons.dart';
import '../../../core/widgets/choppay_states.dart';
import '../../../data/models/choppay_models.dart';
import '../../../data/repositories/choppay_repository.dart';

/// Screen 5.15 — Live Order Tracking, Status Timeline & Digital Receipt
class OrderTrackingScreen extends ConsumerStatefulWidget {
  const OrderTrackingScreen({super.key, required this.orderId});

  final String orderId;

  @override
  ConsumerState<OrderTrackingScreen> createState() => _OrderTrackingScreenState();
}

class _OrderTrackingScreenState extends ConsumerState<OrderTrackingScreen> {
  static const _steps = [
    'pending',
    'confirmed',
    'preparing',
    'out_for_delivery',
    'completed',
  ];

  int _selectedStars = 5;
  final _reviewCtrl = TextEditingController();
  bool _submittingReview = false;
  bool _reviewSubmitted = false;

  @override
  void dispose() {
    _reviewCtrl.dispose();
    super.dispose();
  }

  Future<void> _submitReview(String orderId) async {
    setState(() => _submittingReview = true);
    try {
      await ref.read(chopPayRepositoryProvider).submitReview(
            orderId: orderId,
            rating: _selectedStars,
            comment: _reviewCtrl.text.trim(),
          );
      if (!mounted) return;
      setState(() {
        _submittingReview = false;
        _reviewSubmitted = true;
      });
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Thank you! Your verified review was saved.')),
      );
    } catch (e) {
      if (!mounted) return;
      setState(() => _submittingReview = false);
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  @override
  Widget build(BuildContext context) {
    final repo = ref.watch(chopPayRepositoryProvider);

    return Scaffold(
      appBar: AppBar(
        title: const Text('Order Tracking'),
        actions: [
          IconButton(
            tooltip: 'Refresh status',
            icon: const Icon(Icons.refresh_rounded),
            onPressed: () => setState(() {}),
          ),
        ],
      ),
      body: FutureBuilder<Map<String, dynamic>>(
        future: repo.getOrderDetails(widget.orderId),
        builder: (ctx, snap) {
          if (snap.connectionState == ConnectionState.waiting) {
            return const ChopPayLoadingView(message: 'Loading live order status...');
          }
          if (snap.hasError || !snap.hasData) {
            return ChopPayErrorState(
              message: snap.error?.toString() ?? 'Could not load order.',
              onRetry: () => setState(() {}),
            );
          }

          final data = snap.data!;
          final order = OrderModel.fromJson(
            Map<String, dynamic>.from(data['order'] as Map),
          );
          final restaurant = data['restaurant'] is Map
              ? RestaurantModel.fromJson(
                  Map<String, dynamic>.from(data['restaurant'] as Map),
                )
              : null;
          final items = (data['items'] as List? ?? [])
              .map((e) => Map<String, dynamic>.from(e as Map))
              .toList();
          final history = (data['statusHistory'] as List? ?? [])
              .map((e) => Map<String, dynamic>.from(e as Map))
              .toList();

          final currentIdx = _steps.indexOf(
            order.status == 'ready_for_collection'
                ? 'out_for_delivery'
                : order.status,
          );

          return RefreshIndicator(
            color: ChopPayColors.primaryGreen,
            onRefresh: () async => setState(() {}),
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                // Order Header Card
                Container(
                  padding: const EdgeInsets.all(18),
                  decoration: BoxDecoration(
                    color: ChopPayColors.white,
                    borderRadius: BorderRadius.circular(18),
                    border: Border.all(color: ChopPayColors.border),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(
                            order.orderReference,
                            style: Theme.of(context).textTheme.titleLarge,
                          ),
                          ChopPayStatusBadge(
                            label: AppConstants.orderStatusLabel(order.status),
                            isPositive: order.status != 'cancelled' &&
                                order.status != 'rejected',
                            isError: order.status == 'cancelled' ||
                                order.status == 'rejected',
                          ),
                        ],
                      ),
                      const SizedBox(height: 6),
                      Text(
                        '${restaurant?.name ?? order.restaurantName} • ${order.orderType.replaceAll('_', ' ').toUpperCase()}',
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                      if (order.deliveryAddress != null) ...[
                        const SizedBox(height: 6),
                        Text(
                          'Delivery to: ${order.deliveryAddress}',
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                      ],
                    ],
                  ),
                ),
                const SizedBox(height: 16),

                // Progress Timeline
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
                      Text('Order Progress',
                          style: Theme.of(context).textTheme.titleMedium),
                      const SizedBox(height: 12),
                      ...List.generate(_steps.length, (i) {
                        final stepKey = _steps[i];
                        final label = stepKey == 'out_for_delivery' &&
                                order.orderType != 'delivery'
                            ? 'Ready for Collection'
                            : AppConstants.orderStatusLabel(stepKey);
                        final reached = currentIdx >= i && currentIdx != -1;
                        return Padding(
                          padding: const EdgeInsets.only(bottom: 12),
                          child: Row(
                            children: [
                              Icon(
                                reached
                                    ? Icons.check_circle_rounded
                                    : Icons.radio_button_unchecked_rounded,
                                color: reached
                                    ? ChopPayColors.primaryGreen
                                    : ChopPayColors.border,
                                size: 22,
                              ),
                              const SizedBox(width: 12),
                              Text(
                                label,
                                style: TextStyle(
                                  fontWeight:
                                      reached ? FontWeight.w700 : FontWeight.w400,
                                  color: reached
                                      ? ChopPayColors.textPrimary
                                      : ChopPayColors.textSecondary,
                                ),
                              ),
                            ],
                          ),
                        );
                      }),
                    ],
                  ),
                ),
                const SizedBox(height: 16),

                // Snapshotted Items & Receipt Breakdown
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
                      Text('Items & Payment Summary',
                          style: Theme.of(context).textTheme.titleMedium),
                      const SizedBox(height: 10),
                      ...items.map(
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
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          const Text('Total',
                              style: TextStyle(fontWeight: FontWeight.w700)),
                          Text(
                            AppConstants.formatMoney(order.totalAmountMinor),
                            style: const TextStyle(
                              fontWeight: FontWeight.w800,
                              fontSize: 16,
                              color: ChopPayColors.darkGreen,
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 6),
                      Text(
                        'Payment status: ${order.paymentStatus.toUpperCase()}',
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                      if (order.paymentStatus == 'unpaid' ||
                          order.paymentStatus == 'failed') ...[
                        const SizedBox(height: 14),
                        ChopPayPrimaryButton(
                          label: 'Complete Payment Now',
                          onPressed: () => context.push('/payment', extra: {
                            'orderId': order.id,
                            'title': 'Order ${order.orderReference}',
                            'amountMinor': order.totalAmountMinor,
                          }),
                        ),
                      ],
                    ],
                  ),
                ),

                if (order.status == 'completed' && !_reviewSubmitted) ...[
                  const SizedBox(height: 16),
                  Container(
                    padding: const EdgeInsets.all(16),
                    decoration: BoxDecoration(
                      color: ChopPayColors.subtleSuccessGreen,
                      borderRadius: BorderRadius.circular(16),
                      border: Border.all(color: ChopPayColors.border),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('Rate & Review Your Order',
                            style: Theme.of(context).textTheme.titleMedium),
                        const SizedBox(height: 8),
                        Row(
                          children: List.generate(5, (idx) {
                            final star = idx + 1;
                            return IconButton(
                              padding: EdgeInsets.zero,
                              constraints: const BoxConstraints(minWidth: 36, minHeight: 36),
                              icon: Icon(
                                star <= _selectedStars
                                    ? Icons.star_rounded
                                    : Icons.star_border_rounded,
                                color: ChopPayColors.primaryGreen,
                                size: 30,
                              ),
                              onPressed: () => setState(() => _selectedStars = star),
                            );
                          }),
                        ),
                        const SizedBox(height: 8),
                        TextField(
                          controller: _reviewCtrl,
                          maxLines: 2,
                          decoration: const InputDecoration(
                            labelText: 'Optional feedback on food & service',
                            fillColor: ChopPayColors.white,
                          ),
                        ),
                        const SizedBox(height: 12),
                        ChopPayPrimaryButton(
                          label: 'Submit Verified Review',
                          isLoading: _submittingReview,
                          onPressed: () => _submitReview(order.id),
                        ),
                      ],
                    ),
                  ),
                ],

                if (history.isNotEmpty) ...[
                  const SizedBox(height: 16),
                  Text('Status History',
                      style: Theme.of(context).textTheme.titleSmall),
                  const SizedBox(height: 8),
                  ...history.map((h) {
                    final ts = DateTime.fromMillisecondsSinceEpoch(
                      (h['createdAt'] as num).toInt(),
                    ).toLocal();
                    return ListTile(
                      dense: true,
                      contentPadding: EdgeInsets.zero,
                      leading: const Icon(Icons.history_rounded,
                          size: 18, color: ChopPayColors.secondaryGreen),
                      title: Text(
                        AppConstants.orderStatusLabel(
                          (h['toStatus'] ?? '').toString(),
                        ),
                      ),
                      subtitle: Text(
                        '${DateFormat('d MMM, HH:mm').format(ts)}${h['note'] != null ? ' • ${h['note']}' : ''}',
                      ),
                    );
                  }),
                ],
              ],
            ),
          );
        },
      ),
    );
  }
}
