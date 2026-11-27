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
import '../../authentication/providers/auth_provider.dart';
import '../../cart/providers/cart_provider.dart';

/// Screens 5.6, 5.7, 5.8 — Restaurant Details, Menu & Food Details Sheet
class RestaurantDetailScreen extends ConsumerStatefulWidget {
  const RestaurantDetailScreen({super.key, required this.restaurantId});

  final String restaurantId;

  @override
  ConsumerState<RestaurantDetailScreen> createState() =>
      _RestaurantDetailScreenState();
}

class _RestaurantDetailScreenState
    extends ConsumerState<RestaurantDetailScreen> {
  final _menuSearchCtrl = TextEditingController();
  late Future<Map<String, dynamic>> _detailsFuture;
  bool _isFavourite = false;

  @override
  void initState() {
    super.initState();
    _detailsFuture =
        ref.read(chopPayRepositoryProvider).getRestaurantDetails(widget.restaurantId);
  }

  void _reloadDetails() {
    setState(() {
      _detailsFuture =
          ref.read(chopPayRepositoryProvider).getRestaurantDetails(widget.restaurantId);
    });
  }

  @override
  void dispose() {
    _menuSearchCtrl.dispose();
    super.dispose();
  }

  void _openFoodDetailSheet(RestaurantModel restaurant, FoodItemModel item) {
    int qty = 1;
    final selectedAddons = <FoodAddonModel>{};
    final instructionsCtrl = TextEditingController();

    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: ChopPayColors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setModalState) {
          final addonsSum =
              selectedAddons.fold<int>(0, (s, a) => s + a.priceMinor);
          final lineTotal = (item.priceMinor + addonsSum) * qty;

          return Padding(
            padding: EdgeInsets.fromLTRB(
              20,
              20,
              20,
              MediaQuery.of(ctx).viewInsets.bottom + 20,
            ),
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  if (item.imageUrl != null && item.imageUrl!.isNotEmpty)
                    ClipRRect(
                      borderRadius: BorderRadius.circular(16),
                      child: Image.network(
                        item.imageUrl!,
                        height: 170,
                        width: double.infinity,
                        fit: BoxFit.cover,
                        errorBuilder: (_, __, ___) => const SizedBox.shrink(),
                      ),
                    ),
                  const SizedBox(height: 14),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Expanded(
                        child: Text(
                          item.name,
                          style: Theme.of(ctx).textTheme.titleLarge,
                        ),
                      ),
                      Text(
                        AppConstants.formatMoney(item.priceMinor),
                        style: const TextStyle(
                          fontWeight: FontWeight.w800,
                          fontSize: 16,
                          color: ChopPayColors.darkGreen,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Text(item.description, style: Theme.of(ctx).textTheme.bodySmall),
                  if ((item.leadTimeHours ?? 0) >= 24 || item.isPreOrderOnly) ...[
                    const SizedBox(height: 8),
                    ChopPayStatusBadge(
                      label: (item.leadTimeHours ?? 0) >= 24
                          ? 'Pre-Order • ${((item.leadTimeHours ?? 24) / 24).ceil()} day(s) preparation notice'
                          : 'Pre-Order Dish • ChopPay Escrow Protected',
                      isWarning: true,
                    ),
                  ],
                  if (item.addons.isNotEmpty) ...[
                    const SizedBox(height: 16),
                    Text('Optional Add-ons',
                        style: Theme.of(ctx).textTheme.titleSmall),
                    const SizedBox(height: 6),
                    ...item.addons.where((a) => a.isAvailable).map(
                          (addon) => CheckboxListTile(
                            contentPadding: EdgeInsets.zero,
                            activeColor: ChopPayColors.primaryGreen,
                            title: Text(addon.name),
                            secondary: Text(
                              '+${AppConstants.formatMoney(addon.priceMinor)}',
                              style: const TextStyle(
                                color: ChopPayColors.secondaryGreen,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                            value: selectedAddons.contains(addon),
                            onChanged: (checked) {
                              setModalState(() {
                                if (checked == true) {
                                  selectedAddons.add(addon);
                                } else {
                                  selectedAddons.remove(addon);
                                }
                              });
                            },
                          ),
                        ),
                  ],
                  const SizedBox(height: 12),
                  TextField(
                    controller: instructionsCtrl,
                    decoration: const InputDecoration(
                      labelText: 'Special instructions (optional)',
                      hintText: 'e.g. Less pepper, extra sauce on the side',
                    ),
                  ),
                  const SizedBox(height: 16),
                  Row(
                    children: [
                      Container(
                        decoration: BoxDecoration(
                          border: Border.all(color: ChopPayColors.border),
                          borderRadius: BorderRadius.circular(12),
                        ),
                        child: Row(
                          children: [
                            IconButton(
                              onPressed: qty > 1
                                  ? () => setModalState(() => qty--)
                                  : null,
                              icon: const Icon(Icons.remove_rounded),
                            ),
                            Text(
                              '$qty',
                              style: const TextStyle(
                                fontWeight: FontWeight.w700,
                                fontSize: 16,
                              ),
                            ),
                            IconButton(
                              onPressed: () => setModalState(() => qty++),
                              icon: const Icon(Icons.add_rounded),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: ChopPayPrimaryButton(
                          label: 'Add • ${AppConstants.formatMoney(lineTotal)}',
                          onPressed: item.canOrder
                              ? () async {
                                  if (!ref.read(authControllerProvider).isAuthenticated) {
                                    Navigator.pop(ctx);
                                    if (!mounted) return;
                                    ScaffoldMessenger.of(context).showSnackBar(
                                      const SnackBar(
                                        content: Text('Please sign in with Google to add meals and order.'),
                                      ),
                                    );
                                    context.push('/auth');
                                    return;
                                  }
                                  try {
                                    final ok = await ref
                                        .read(cartProvider.notifier)
                                        .addItem(
                                          restaurantId: restaurant.id,
                                          restaurantName: restaurant.name,
                                          deliveryFeeMinor: restaurant.deliveryFeeMinor,
                                          foodItem: item,
                                          quantity: qty,
                                          selectedAddons: selectedAddons.toList(),
                                          specialInstructions: instructionsCtrl.text.trim(),
                                        );
                                    if (!ctx.mounted) return;
                                    Navigator.pop(ctx);
                                    if (!mounted) return;
                                    if (!ok) {
                                      _confirmReplaceCart(
                                        restaurant,
                                        item,
                                        qty,
                                        selectedAddons.toList(),
                                        instructionsCtrl.text.trim(),
                                      );
                                    } else {
                                      ScaffoldMessenger.of(context).showSnackBar(
                                        SnackBar(content: Text('${item.name} added to cart')),
                                      );
                                    }
                                  } catch (e) {
                                    if (!ctx.mounted) return;
                                    Navigator.pop(ctx);
                                    if (!mounted) return;
                                    ScaffoldMessenger.of(context).showSnackBar(
                                      SnackBar(content: Text(e.toString())),
                                    );
                                  }
                                }
                              : null,
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }

  Future<void> _confirmReplaceCart(
    RestaurantModel restaurant,
    FoodItemModel item,
    int qty,
    List<FoodAddonModel> addons,
    String instructions,
  ) async {
    final replace = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Start a new cart?'),
        content: const Text(
          'Your cart currently holds items from another restaurant. Replace it with this meal?',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Keep Current'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Replace Cart'),
          ),
        ],
      ),
    );
    if (replace == true) {
      await ref.read(cartProvider.notifier).addItem(
            restaurantId: restaurant.id,
            restaurantName: restaurant.name,
            deliveryFeeMinor: restaurant.deliveryFeeMinor,
            foodItem: item,
            quantity: qty,
            selectedAddons: addons,
            specialInstructions: instructions,
            replaceExisting: true,
          );
    }
  }

  @override
  Widget build(BuildContext context) {
    final repo = ref.watch(chopPayRepositoryProvider);
    final cart = ref.watch(cartProvider);

    return Scaffold(
      appBar: AppBar(
        title: const Text('Restaurant Menu'),
        actions: [
          IconButton(
            icon: Icon(
              _isFavourite ? Icons.favorite_rounded : Icons.favorite_border_rounded,
              color: _isFavourite ? ChopPayColors.primaryGreen : null,
            ),
            onPressed: () async {
              if (!ref.read(authControllerProvider).isAuthenticated) {
                ScaffoldMessenger.of(context).showSnackBar(
                  const SnackBar(
                    content: Text('Sign in with Google to save favourite restaurants.'),
                  ),
                );
                context.push('/auth');
                return;
              }
              if (repo.isBackendConnected) {
                final fav = await repo.toggleFavourite(widget.restaurantId);
                if (mounted) setState(() => _isFavourite = fav);
              } else {
                setState(() => _isFavourite = !_isFavourite);
              }
            },
          ),
          IconButton(
            onPressed: () => context.push('/cart'),
            icon: Badge(
              isLabelVisible: cart.totalItemCount > 0,
              label: Text('${cart.totalItemCount}'),
              backgroundColor: ChopPayColors.primaryGreen,
              child: const Icon(Icons.shopping_bag_outlined),
            ),
          ),
        ],
      ),
      body: FutureBuilder<Map<String, dynamic>>(
        future: _detailsFuture,
        builder: (ctx, snap) {
          if (snap.connectionState == ConnectionState.waiting) {
            return const ChopPayLoadingView(message: 'Loading menu...');
          }
          if (snap.hasError || !snap.hasData) {
            return ChopPayErrorState(
              message: snap.error?.toString() ?? 'Could not load restaurant details.',
              onRetry: _reloadDetails,
            );
          }

          final data = snap.data!;
          final restaurant = RestaurantModel.fromJson(
            Map<String, dynamic>.from(data['restaurant'] as Map),
          );
          final allFood = (data['foodItems'] as List? ?? [])
              .map((e) => FoodItemModel.fromJson(Map<String, dynamic>.from(e as Map)))
              .toList();
          final query = _menuSearchCtrl.text.trim().toLowerCase();
          final filteredFood = query.isEmpty
              ? allFood
              : allFood
                  .where((f) =>
                      f.name.toLowerCase().contains(query) ||
                      f.description.toLowerCase().contains(query) ||
                      f.categoryName.toLowerCase().contains(query))
                  .toList();

          return RefreshIndicator(
            color: ChopPayColors.primaryGreen,
            onRefresh: () async {
              _reloadDetails();
              await _detailsFuture;
            },
            child: ListView(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 90),
            children: [
              // Cover image & Restaurant Header Card
              Container(
                decoration: BoxDecoration(
                  color: ChopPayColors.white,
                  borderRadius: BorderRadius.circular(18),
                  border: Border.all(color: ChopPayColors.border),
                ),
                clipBehavior: Clip.antiAlias,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    SizedBox(
                      height: 160,
                      width: double.infinity,
                      child: restaurant.coverImageUrl != null
                          ? Image.network(
                              restaurant.coverImageUrl!,
                              fit: BoxFit.cover,
                              errorBuilder: (_, __, ___) => Container(
                                color: ChopPayColors.subtleSuccessGreen,
                                child: const Icon(Icons.storefront_rounded,
                                    size: 56, color: ChopPayColors.secondaryGreen),
                              ),
                            )
                          : Container(
                              color: ChopPayColors.subtleSuccessGreen,
                              child: const Icon(Icons.storefront_rounded,
                                  size: 56, color: ChopPayColors.secondaryGreen),
                            ),
                    ),
                    Padding(
                      padding: const EdgeInsets.all(16),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Expanded(
                                child: Text(
                                  restaurant.name,
                                  style: Theme.of(context).textTheme.titleLarge,
                                ),
                              ),
                              ChopPayStatusBadge(
                                label: restaurant.isOpenNow ? 'Open' : 'Closed',
                                isPositive: restaurant.isOpenNow,
                              ),
                            ],
                          ),
                          const SizedBox(height: 6),
                          Text(restaurant.description,
                              style: Theme.of(context).textTheme.bodySmall),
                          const SizedBox(height: 10),
                          Wrap(
                            spacing: 8,
                            runSpacing: 6,
                            children: [
                              ChopPayStatusBadge(
                                label:
                                    '★ ${restaurant.averageRating.toStringAsFixed(1)} (${restaurant.reviewCount})',
                              ),
                              ChopPayStatusBadge(
                                label: '${restaurant.city} • ${restaurant.operatingHours}',
                                isPositive: false,
                              ),
                              if (restaurant.supportsDelivery)
                                ChopPayStatusBadge(
                                  label:
                                      'Delivery ${AppConstants.formatMoney(restaurant.deliveryFeeMinor)}',
                                ),
                              if (restaurant.supportsDineIn)
                                const ChopPayStatusBadge(label: 'Dine-In QR'),
                              if (restaurant.supportsPreOrder)
                                const ChopPayStatusBadge(label: 'Pre-Order'),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 16),
              TextField(
                controller: _menuSearchCtrl,
                onChanged: (_) => setState(() {}),
                decoration: const InputDecoration(
                  hintText: 'Search this restaurant menu...',
                  prefixIcon: Icon(Icons.search_rounded),
                ),
              ),
              const SizedBox(height: 16),
              if (filteredFood.isEmpty)
                const ChopPayEmptyState(
                  icon: Icons.restaurant_menu_rounded,
                  title: 'No meals found',
                  subtitle: 'This restaurant has no matching available meals right now.',
                )
              else
                ...filteredFood.map(
                  (item) => Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: FoodItemCard(
                      name: item.name,
                      description: item.description,
                      priceMinor: item.priceMinor,
                      isAvailable: item.canOrder,
                      imageUrl: item.imageUrl,
                      onTap: () => _openFoodDetailSheet(restaurant, item),
                      onAddToCart: () => _openFoodDetailSheet(restaurant, item),
                    ),
                  ),
                ),
            ],
            ),
          );
        },
      ),
      bottomNavigationBar: cart.isEmpty
          ? null
          : SafeArea(
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: ChopPayPrimaryButton(
                  label:
                      'View Cart (${cart.totalItemCount}) • ${AppConstants.formatMoney(cart.subtotalMinor)}',
                  icon: Icons.shopping_bag_outlined,
                  onPressed: () => context.push('/cart'),
                ),
              ),
            ),
    );
  }
}
