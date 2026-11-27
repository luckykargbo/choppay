import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/constants/app_constants.dart';
import '../../../core/theme/choppay_colors.dart';
import '../../../core/widgets/choppay_states.dart';
import '../../../data/models/choppay_models.dart';
import '../../../data/repositories/choppay_repository.dart';

/// Screen 5.15 — Customer Orders & Tracking + Verified Reviews
class OrdersScreen extends ConsumerStatefulWidget {
  const OrdersScreen({super.key});

  @override
  ConsumerState<OrdersScreen> createState() => _OrdersScreenState();
}

class _OrdersScreenState extends ConsumerState<OrdersScreen> {
  Future<void> _openReviewDialog(OrderModel order) async {
    int rating = 5;
    final commentCtrl = TextEditingController();
    await showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setModalState) => AlertDialog(
          title: Text('Rate ${order.restaurantName}'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: List.generate(5, (i) {
                  final star = i + 1;
                  return IconButton(
                    onPressed: () => setModalState(() => rating = star),
                    icon: Icon(
                      star <= rating ? Icons.star_rounded : Icons.star_border_rounded,
                      color: ChopPayColors.ratingStar,
                      size: 32,
                    ),
                  );
                }),
              ),
              TextField(
                controller: commentCtrl,
                maxLines: 3,
                decoration: const InputDecoration(
                  hintText: 'Share how your meal & service were...',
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
              onPressed: () async {
                try {
                  await ref.read(chopPayRepositoryProvider).submitReview(
                        orderId: order.id,
                        rating: rating,
                        comment: commentCtrl.text.trim(),
                      );
                  if (!ctx.mounted) return;
                  Navigator.pop(ctx);
                  if (!mounted) return;
                  ScaffoldMessenger.of(context).showSnackBar(
                    const SnackBar(content: Text('Thank you for your review!')),
                  );
                } catch (e) {
                  if (!mounted) return;
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(content: Text(e.toString())),
                  );
                }
              },
              child: const Text('Submit Review'),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final repo = ref.watch(chopPayRepositoryProvider);

    return Scaffold(
      appBar: AppBar(title: const Text('My Orders')),
      body: !repo.isBackendConnected
          ? const ChopPayEmptyState(
              icon: Icons.receipt_long_outlined,
              title: 'No orders yet',
              subtitle:
                  'Your live delivery, pre-order, and dine-in orders will appear here once connected to Convex.',
            )
          : FutureBuilder<List<OrderModel>>(
              future: repo.listCustomerOrders(),
              builder: (ctx, snap) {
                if (snap.connectionState == ConnectionState.waiting) {
                  return const ChopPayLoadingView(message: 'Loading your orders...');
                }
                if (snap.hasError) {
                  return ChopPayErrorState(
                    message: snap.error.toString(),
                    onRetry: () => setState(() {}),
                  );
                }
                final orders = snap.data ?? [];
                if (orders.isEmpty) {
                  return const ChopPayEmptyState(
                    icon: Icons.receipt_long_outlined,
                    title: 'No orders yet',
                    subtitle: 'Place your first delivery, pre-order, or table QR order.',
                  );
                }

                return RefreshIndicator(
                  color: ChopPayColors.primaryGreen,
                  onRefresh: () async => setState(() {}),
                  child: ListView.separated(
                    padding: const EdgeInsets.fromLTRB(16, 14, 16, 100),
                    itemCount: orders.length,
                    separatorBuilder: (_, __) => const SizedBox(height: 12),
                    itemBuilder: (_, i) {
                      final o = orders[i];
                      return InkWell(
                        onTap: () => context.push('/order/${o.id}'),
                        borderRadius: BorderRadius.circular(16),
                        child: Container(
                          padding: const EdgeInsets.all(15),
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
                                  Expanded(
                                    child: Text(
                                      o.restaurantName,
                                      style: Theme.of(context).textTheme.titleSmall,
                                    ),
                                  ),
                                  ChopPayStatusBadge(
                                    label: AppConstants.orderStatusLabel(o.status),
                                    isPositive: o.status == 'completed' ||
                                        o.status == 'confirmed' ||
                                        o.status == 'preparing',
                                    isError: o.status == 'cancelled' ||
                                        o.status == 'rejected',
                                  ),
                                ],
                              ),
                              const SizedBox(height: 4),
                              Text(
                                '${o.orderReference} • ${o.orderType.replaceAll('_', ' ').toUpperCase()}',
                                style: Theme.of(context).textTheme.bodySmall,
                              ),
                              const SizedBox(height: 8),
                              Row(
                                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                children: [
                                  Text(
                                    AppConstants.formatMoney(o.totalAmountMinor),
                                    style: const TextStyle(
                                      fontWeight: FontWeight.w800,
                                      color: ChopPayColors.darkGreen,
                                    ),
                                  ),
                                  ChopPayStatusBadge(
                                    label: 'Payment: ${o.paymentStatus}',
                                    isPositive: o.paymentStatus == 'paid',
                                    isWarning: o.paymentStatus == 'pending' ||
                                        o.paymentStatus == 'unpaid',
                                    isError: o.paymentStatus == 'failed',
                                  ),
                                ],
                              ),
                              if ((o.paymentStatus == 'unpaid' ||
                                      o.paymentStatus == 'failed') &&
                                  o.status != 'cancelled' &&
                                  o.status != 'rejected') ...[
                                const SizedBox(height: 10),
                                OutlinedButton(
                                  onPressed: () => context.push('/payment', extra: {
                                    'orderId': o.id,
                                    'title': 'Order ${o.orderReference}',
                                    'amountMinor': o.totalAmountMinor,
                                  }),
                                  child: const Text('Pay Now'),
                                ),
                              ],
                              if (o.status == 'completed') ...[
                                const SizedBox(height: 8),
                                TextButton.icon(
                                  onPressed: () => _openReviewDialog(o),
                                  icon: const Icon(Icons.star_outline_rounded),
                                  label: const Text('Rate Restaurant'),
                                ),
                              ],
                            ],
                          ),
                        ),
                      );
                    },
                  ),
                );
              },
            ),
    );
  }
}
