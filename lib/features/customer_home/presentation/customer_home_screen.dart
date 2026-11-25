import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/constants/app_constants.dart';
import '../../../core/theme/choppay_colors.dart';
import '../../../core/widgets/choppay_cards.dart';
import '../../../core/widgets/choppay_states.dart';
import '../../../data/models/choppay_models.dart';
import '../../../data/repositories/choppay_repository.dart';
import '../../authentication/providers/auth_provider.dart';
import '../../cart/providers/cart_provider.dart';

final customerHomeDataProvider = FutureProvider.autoDispose<Map<String, dynamic>>((ref) async {
  final repo = ref.watch(chopPayRepositoryProvider);
  final city = ref.watch(authControllerProvider).selectedCity;
  if (!repo.isBackendConnected) {
    return {
      'categories': const [],
      'popularRestaurants': const [],
      'nearbyRestaurants': const [],
      'recommendedMeals': const [],
      'activePromotions': const [],
    };
  }
  return repo.getCustomerHomeData(city: city);
});

/// Screen 5.3 — Customer Home Dashboard
/// Preserves the reference Screen 3 layout (greeting + avatar + notification icon,
/// conversational AI search input, "Try asking..." chips, controlled offer card,
/// Food Categories, Nearby Restaurants) redesigned in Sierra Leone green & white.
class CustomerHomeScreen extends ConsumerStatefulWidget {
  const CustomerHomeScreen({
    super.key,
    required this.onOpenExplore,
    required this.onOpenAiWithPrompt,
  });

  final VoidCallback onOpenExplore;
  final ValueChanged<String> onOpenAiWithPrompt;

  @override
  ConsumerState<CustomerHomeScreen> createState() => _CustomerHomeScreenState();
}

class _CustomerHomeScreenState extends ConsumerState<CustomerHomeScreen> {
  final _searchCtrl = TextEditingController();

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  String _greeting() {
    final hour = DateTime.now().hour;
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
  }

  void _pickCity() {
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: ChopPayColors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (ctx) => SafeArea(
        child: ListView(
          shrinkWrap: true,
          padding: const EdgeInsets.all(20),
          children: [
            Text('Select Delivery City', style: Theme.of(ctx).textTheme.titleMedium),
            const SizedBox(height: 12),
            ...AppConstants.sierraLeoneCities.map(
              (city) => ListTile(
                leading: const Icon(Icons.location_on_outlined,
                    color: ChopPayColors.secondaryGreen),
                title: Text(city),
                subtitle: Text(AppConstants.cityToDistrict[city] ?? 'Sierra Leone'),
                onTap: () {
                  ref.read(authControllerProvider.notifier).setSelectedCity(city);
                  ref.invalidate(customerHomeDataProvider);
                  Navigator.pop(ctx);
                },
              ),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final auth = ref.watch(authControllerProvider);
    final cart = ref.watch(cartProvider);
    final homeAsync = ref.watch(customerHomeDataProvider);
    final displayName = auth.profile?.fullName ?? 'Guest';

    return Scaffold(
      backgroundColor: ChopPayColors.background,
      body: SafeArea(
        child: RefreshIndicator(
          color: ChopPayColors.primaryGreen,
          onRefresh: () async => ref.invalidate(customerHomeDataProvider),
          child: ListView(
            padding: const EdgeInsets.fromLTRB(18, 14, 18, 100),
            children: [
              // Top bar: Avatar + Greeting + Location + Cart & Notifications
              Row(
                children: [
                  CircleAvatar(
                    radius: 22,
                    backgroundColor: ChopPayColors.subtleSuccessGreen,
                    backgroundImage: auth.profile?.avatarUrl != null
                        ? NetworkImage(auth.profile!.avatarUrl!)
                        : null,
                    child: auth.profile?.avatarUrl == null
                        ? Text(
                            displayName.isNotEmpty ? displayName[0].toUpperCase() : 'C',
                            style: const TextStyle(
                              color: ChopPayColors.darkGreen,
                              fontWeight: FontWeight.w700,
                            ),
                          )
                        : null,
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: InkWell(
                      onTap: _pickCity,
                      borderRadius: BorderRadius.circular(10),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            '${_greeting()}, $displayName',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: Theme.of(context).textTheme.titleSmall,
                          ),
                          Row(
                            children: [
                              const Icon(
                                Icons.location_on_rounded,
                                size: 14,
                                color: ChopPayColors.primaryGreen,
                              ),
                              const SizedBox(width: 3),
                              Text(
                                '${auth.selectedCity}, Sierra Leone',
                                style: Theme.of(context).textTheme.bodySmall?.copyWith(
                                      color: ChopPayColors.secondaryGreen,
                                      fontWeight: FontWeight.w600,
                                    ),
                              ),
                              const Icon(
                                Icons.keyboard_arrow_down_rounded,
                                size: 16,
                                color: ChopPayColors.secondaryGreen,
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ),
                  IconButton(
                    tooltip: 'Notifications',
                    onPressed: () => context.push('/notifications'),
                    icon: const Icon(Icons.notifications_none_rounded),
                  ),
                  IconButton(
                    tooltip: 'Shopping Cart',
                    onPressed: () => context.push('/cart'),
                    icon: Badge(
                      isLabelVisible: cart.totalItemCount > 0,
                      label: Text('${cart.totalItemCount}'),
                      backgroundColor: ChopPayColors.primaryGreen,
                      child: const Icon(Icons.shopping_bag_outlined),
                    ),
                  ),
                  IconButton(
                    tooltip: 'QR Table Scanner',
                    onPressed: () => context.push('/qr-scanner'),
                    icon: const Icon(
                      Icons.qr_code_scanner_rounded,
                      color: ChopPayColors.darkGreen,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 16),

              // Conversational AI Search Bar matching reference Screen 3
              Container(
                decoration: BoxDecoration(
                  color: ChopPayColors.white,
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(color: ChopPayColors.border),
                ),
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
                child: Row(
                  children: [
                    const Icon(
                      Icons.chat_bubble_outline_rounded,
                      color: ChopPayColors.secondaryGreen,
                      size: 20,
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: TextField(
                        controller: _searchCtrl,
                        decoration: const InputDecoration(
                          hintText: 'Chat or search restaurants, meals, budgets...',
                          border: InputBorder.none,
                          enabledBorder: InputBorder.none,
                          focusedBorder: InputBorder.none,
                          filled: false,
                          contentPadding: EdgeInsets.symmetric(vertical: 12),
                        ),
                        onSubmitted: (val) {
                          if (val.trim().isNotEmpty) {
                            widget.onOpenAiWithPrompt(val.trim());
                            _searchCtrl.clear();
                          }
                        },
                      ),
                    ),
                    InkWell(
                      onTap: () {
                        final text = _searchCtrl.text.trim();
                        widget.onOpenAiWithPrompt(
                          text.isEmpty ? 'What food can I buy with NLe 100?' : text,
                        );
                        _searchCtrl.clear();
                      },
                      borderRadius: BorderRadius.circular(12),
                      child: Container(
                        width: 40,
                        height: 40,
                        decoration: BoxDecoration(
                          color: ChopPayColors.primaryGreen,
                          borderRadius: BorderRadius.circular(12),
                        ),
                        child: const Icon(
                          Icons.send_rounded,
                          color: ChopPayColors.white,
                          size: 18,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 12),

              // "Try asking..." quick AI chips
              Text(
                'Try asking...',
                style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      fontWeight: FontWeight.w600,
                      color: ChopPayColors.textPrimary,
                    ),
              ),
              const SizedBox(height: 8),
              SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: Row(
                  children: [
                    'Food under NLe 100',
                    'Good jollof rice',
                    'Pizza in Freetown',
                    'Dine-in restaurants',
                  ]
                      .map(
                        (prompt) => Padding(
                          padding: const EdgeInsets.only(right: 8),
                          child: ActionChip(
                            label: Text(prompt),
                            avatar: const Icon(
                              Icons.auto_awesome_rounded,
                              size: 15,
                              color: ChopPayColors.primaryGreen,
                            ),
                            onPressed: () => widget.onOpenAiWithPrompt(prompt),
                          ),
                        ),
                      )
                      .toList(),
                ),
              ),
              const SizedBox(height: 16),

              // Controlled, clean green-and-white feature/offer highlight (no third-party ads)
              Container(
                padding: const EdgeInsets.all(18),
                decoration: BoxDecoration(
                  color: ChopPayColors.darkGreen,
                  borderRadius: BorderRadius.circular(18),
                ),
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 8,
                              vertical: 3,
                            ),
                            decoration: BoxDecoration(
                              color: ChopPayColors.primaryGreen,
                              borderRadius: BorderRadius.circular(8),
                            ),
                            child: const Text(
                              'DINE-IN & DELIVERY',
                              style: TextStyle(
                                color: ChopPayColors.white,
                                fontSize: 10.5,
                                fontWeight: FontWeight.w700,
                                letterSpacing: 0.4,
                              ),
                            ),
                          ),
                          const SizedBox(height: 8),
                          const Text(
                            'Order Ahead or Scan Your Table QR',
                            style: TextStyle(
                              color: ChopPayColors.white,
                              fontSize: 17,
                              fontWeight: FontWeight.w700,
                              height: 1.2,
                            ),
                          ),
                          const SizedBox(height: 6),
                          Text(
                            'Pay seamlessly with Monime mobile money & bank channels.',
                            style: TextStyle(
                              color: ChopPayColors.white.withValues(alpha: 0.85),
                              fontSize: 12.5,
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 12),
                    ElevatedButton(
                      onPressed: () => context.push('/qr-scanner'),
                      style: ElevatedButton.styleFrom(
                        backgroundColor: ChopPayColors.white,
                        foregroundColor: ChopPayColors.darkGreen,
                        minimumSize: const Size(96, 44),
                        padding: const EdgeInsets.symmetric(horizontal: 14),
                      ),
                      child: const Text('Scan QR'),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 20),

              // Food Categories horizontal selector
              SectionHeader(
                title: 'Food Categories',
                actionLabel: 'See all',
                onAction: widget.onOpenExplore,
              ),
              const SizedBox(height: 10),
              SizedBox(
                height: 86,
                child: ListView.separated(
                  scrollDirection: Axis.horizontal,
                  itemCount: AppConstants.foodCategories.length - 1,
                  separatorBuilder: (_, __) => const SizedBox(width: 10),
                  itemBuilder: (ctx, i) {
                    final cat = AppConstants.foodCategories[i + 1];
                    final icons = [
                      Icons.rice_bowl_outlined,
                      Icons.outdoor_grill_outlined,
                      Icons.lunch_dining_outlined,
                      Icons.local_pizza_outlined,
                      Icons.set_meal_outlined,
                      Icons.local_drink_outlined,
                    ];
                    return InkWell(
                      onTap: widget.onOpenExplore,
                      borderRadius: BorderRadius.circular(14),
                      child: Container(
                        width: 84,
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: ChopPayColors.white,
                          borderRadius: BorderRadius.circular(14),
                          border: Border.all(color: ChopPayColors.border),
                        ),
                        child: Column(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            Icon(
                              icons[i % icons.length],
                              color: ChopPayColors.secondaryGreen,
                              size: 26,
                            ),
                            const SizedBox(height: 6),
                            Text(
                              cat,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                fontSize: 11.5,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ],
                        ),
                      ),
                    );
                  },
                ),
              ),
              const SizedBox(height: 22),

              // Live Convex Restaurants & Meals
              homeAsync.when(
                loading: () => const ChopPayLoadingView(
                  message: 'Loading restaurants across Sierra Leone...',
                ),
                error: (err, _) => ChopPayErrorState(
                  message: err.toString(),
                  onRetry: () => ref.invalidate(customerHomeDataProvider),
                ),
                data: (data) {
                  final nearby = (data['nearbyRestaurants'] as List? ?? [])
                      .map((e) => RestaurantModel.fromJson(
                            Map<String, dynamic>.from(e as Map),
                          ))
                      .toList();
                  final meals = (data['recommendedMeals'] as List? ?? [])
                      .map((e) => FoodItemModel.fromJson(
                            Map<String, dynamic>.from(e as Map),
                          ))
                      .toList();

                  if (nearby.isEmpty) {
                    return ChopPayEmptyState(
                      icon: Icons.storefront_outlined,
                      title: 'No approved restaurants yet',
                      subtitle:
                          'Connect your Convex deployment and seed development data (or approve your first registered restaurant) to start ordering.',
                      actionLabel: 'Explore Restaurants',
                      onAction: widget.onOpenExplore,
                    );
                  }

                  return Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      SectionHeader(
                        title: 'Nearby Restaurants',
                        actionLabel: 'See all',
                        onAction: widget.onOpenExplore,
                      ),
                      const SizedBox(height: 10),
                      ...nearby.map(
                        (r) => Padding(
                          padding: const EdgeInsets.only(bottom: 12),
                          child: RestaurantCard(
                            name: r.name,
                            cuisine: r.cuisineLabel,
                            city: r.city,
                            rating: r.averageRating,
                            reviewCount: r.reviewCount,
                            deliveryMinutes: r.estimatedDeliveryMinutes,
                            isOpen: r.isOpenNow,
                            isVerified: r.isApproved,
                            imageUrl: r.coverImageUrl ?? r.logoUrl,
                            onTap: () => context.push('/restaurant/${r.id}'),
                          ),
                        ),
                      ),
                      if (meals.isNotEmpty) ...[
                        const SizedBox(height: 14),
                        const SectionHeader(title: 'Recommended Meals'),
                        const SizedBox(height: 10),
                        ...meals.map(
                          (m) => Padding(
                            padding: const EdgeInsets.only(bottom: 10),
                            child: FoodItemCard(
                              name: m.name,
                              restaurantName: m.restaurantName,
                              description: m.description,
                              priceMinor: m.priceMinor,
                              isAvailable: m.canOrder,
                              imageUrl: m.imageUrl,
                              onTap: () => context.push('/restaurant/${m.restaurantId}'),
                              onAddToCart: () async {
                                final ok = await ref
                                    .read(cartProvider.notifier)
                                    .addItem(
                                      restaurantId: m.restaurantId,
                                      restaurantName: m.restaurantName ?? 'Restaurant',
                                      deliveryFeeMinor: 2500,
                                      foodItem: m,
                                    );
                                if (!context.mounted) return;
                                ScaffoldMessenger.of(context).showSnackBar(
                                  SnackBar(
                                    content: Text(
                                      ok
                                          ? '${m.name} added to cart'
                                          : 'Your cart has items from another restaurant. Clear it first.',
                                    ),
                                  ),
                                );
                              },
                            ),
                          ),
                        ),
                      ],
                    ],
                  );
                },
              ),
            ],
          ),
        ),
      ),
    );
  }
}
