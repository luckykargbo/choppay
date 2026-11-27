import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/constants/app_constants.dart';
import '../../../core/theme/choppay_colors.dart';
import '../../../core/widgets/choppay_buttons.dart';
import '../../../core/widgets/choppay_states.dart';
import '../providers/cart_provider.dart';

/// Screen 5.9 — Shopping Cart
class CartScreen extends ConsumerWidget {
  const CartScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final cart = ref.watch(cartProvider);

    return Scaffold(
      appBar: AppBar(
        title: const Text('Your Cart'),
        actions: [
          if (!cart.isEmpty)
            TextButton(
              onPressed: () => ref.read(cartProvider.notifier).clear(),
              child: const Text('Clear'),
            ),
        ],
      ),
      body: cart.isEmpty
          ? ChopPayEmptyState(
              icon: Icons.shopping_bag_outlined,
              title: 'Your cart is empty',
              subtitle:
                  'Explore Sierra Leonean restaurants or ask our AI assistant to find delicious meals within your budget.',
              actionLabel: 'Browse Restaurants',
              onAction: () => context.pop(),
            )
          : ListView(
              padding: const EdgeInsets.all(16),
              children: [
                Container(
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: ChopPayColors.subtleSuccessGreen,
                    borderRadius: BorderRadius.circular(14),
                  ),
                  child: Row(
                    children: [
                      const Icon(Icons.storefront_rounded,
                          color: ChopPayColors.darkGreen),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text(
                          cart.restaurantName ?? 'Selected Restaurant',
                          style: const TextStyle(
                            fontWeight: FontWeight.w700,
                            color: ChopPayColors.darkGreen,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 14),
                ...cart.items.map(
                  (line) => Container(
                    margin: const EdgeInsets.only(bottom: 10),
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(
                      color: ChopPayColors.white,
                      borderRadius: BorderRadius.circular(14),
                      border: Border.all(color: ChopPayColors.border),
                    ),
                    child: Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                line.foodItem.name,
                                style: Theme.of(context).textTheme.titleSmall,
                              ),
                              if (line.selectedAddons.isNotEmpty)
                                Text(
                                  'Add-ons: ${line.selectedAddons.map((a) => a.name).join(', ')}',
                                  style: Theme.of(context).textTheme.bodySmall,
                                ),
                              if (line.specialInstructions != null &&
                                  line.specialInstructions!.isNotEmpty)
                                Text(
                                  'Note: ${line.specialInstructions}',
                                  style: Theme.of(context).textTheme.bodySmall,
                                ),
                              const SizedBox(height: 6),
                              Text(
                                AppConstants.formatMoney(line.lineTotalMinor),
                                style: const TextStyle(
                                  fontWeight: FontWeight.w700,
                                  color: ChopPayColors.darkGreen,
                                ),
                              ),
                            ],
                          ),
                        ),
                        Row(
                          children: [
                            IconButton(
                              onPressed: () => ref
                                  .read(cartProvider.notifier)
                                  .updateQuantity(line.id, line.quantity - 1),
                              icon: const Icon(Icons.remove_circle_outline),
                            ),
                            Text(
                              '${line.quantity}',
                              style: const TextStyle(fontWeight: FontWeight.w700),
                            ),
                            IconButton(
                              onPressed: () => ref
                                  .read(cartProvider.notifier)
                                  .updateQuantity(line.id, line.quantity + 1),
                              icon: const Icon(
                                Icons.add_circle_outline,
                                color: ChopPayColors.primaryGreen,
                              ),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 12),
                Container(
                  padding: const EdgeInsets.all(16),
                  decoration: BoxDecoration(
                    color: ChopPayColors.white,
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(color: ChopPayColors.border),
                  ),
                  child: Column(
                    children: [
                      _SummaryRow('Subtotal', AppConstants.formatMoney(cart.subtotalMinor)),
                      const SizedBox(height: 8),
                      _SummaryRow('ChopPay Service Fee (1.5%)',
                          AppConstants.formatMoney(cart.serviceFeeMinor)),
                      const SizedBox(height: 8),
                      _SummaryRow(
                        'Est. Delivery Fee',
                        AppConstants.formatMoney(cart.deliveryFeeMinor),
                      ),
                      const Divider(height: 22),
                      _SummaryRow(
                        'Estimated Total',
                        AppConstants.formatMoney(
                          cart.totalMinor(orderType: 'delivery'),
                        ),
                        isBold: true,
                      ),
                    ],
                  ),
                ),
              ],
            ),
      bottomNavigationBar: cart.isEmpty
          ? null
          : SafeArea(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: ChopPayPrimaryButton(
                  label: 'Proceed to Checkout',
                  icon: Icons.arrow_forward_rounded,
                  onPressed: () => context.push('/checkout'),
                ),
              ),
            ),
    );
  }
}

class _SummaryRow extends StatelessWidget {
  const _SummaryRow(this.label, this.value, {this.isBold = false});

  final String label;
  final String value;
  final bool isBold;

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(
          label,
          style: TextStyle(
            fontWeight: isBold ? FontWeight.w700 : FontWeight.w500,
            fontSize: isBold ? 15.5 : 14,
            color: isBold ? ChopPayColors.textPrimary : ChopPayColors.textSecondary,
          ),
        ),
        Text(
          value,
          style: TextStyle(
            fontWeight: isBold ? FontWeight.w800 : FontWeight.w600,
            fontSize: isBold ? 16 : 14,
            color: isBold ? ChopPayColors.darkGreen : ChopPayColors.textPrimary,
          ),
        ),
      ],
    );
  }
}
