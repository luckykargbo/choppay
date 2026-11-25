import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/constants/app_constants.dart';
import '../../../core/theme/choppay_colors.dart';
import '../../../core/widgets/choppay_cards.dart';
import '../../../core/widgets/choppay_states.dart';
import '../../../data/models/choppay_models.dart';
import '../../../data/repositories/choppay_repository.dart';

/// Screen 5.5 — Restaurant Discovery
class ExploreRestaurantsScreen extends ConsumerStatefulWidget {
  const ExploreRestaurantsScreen({super.key});

  @override
  ConsumerState<ExploreRestaurantsScreen> createState() =>
      _ExploreRestaurantsScreenState();
}

class _ExploreRestaurantsScreenState
    extends ConsumerState<ExploreRestaurantsScreen> {
  final _searchCtrl = TextEditingController();
  String _selectedCity = 'All';
  String _selectedCuisine = 'All';
  bool _deliveryOnly = false;
  bool _dineInOnly = false;
  bool _preOrderOnly = false;
  bool _openOnly = false;
  String _sortBy = 'rating';

  Future<List<RestaurantModel>> _load() async {
    final repo = ref.read(chopPayRepositoryProvider);
    if (!repo.isBackendConnected) return [];
    return repo.discoverRestaurants(
      searchQuery: _searchCtrl.text.trim(),
      city: _selectedCity,
      cuisine: _selectedCuisine,
      supportsDelivery: _deliveryOnly,
      supportsDineIn: _dineInOnly,
      supportsPreOrder: _preOrderOnly,
      openOnly: _openOnly,
      sortBy: _sortBy,
    );
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Explore Restaurants'),
        actions: [
          PopupMenuButton<String>(
            icon: const Icon(Icons.sort_rounded),
            onSelected: (v) => setState(() => _sortBy = v),
            itemBuilder: (_) => const [
              PopupMenuItem(value: 'rating', child: Text('Top Rated')),
              PopupMenuItem(value: 'delivery_time', child: Text('Fastest Delivery')),
              PopupMenuItem(value: 'newest', child: Text('Newest')),
            ],
          ),
        ],
      ),
      body: Column(
        children: [
          Container(
            color: ChopPayColors.white,
            padding: const EdgeInsets.fromLTRB(16, 10, 16, 12),
            child: Column(
              children: [
                TextField(
                  controller: _searchCtrl,
                  onChanged: (_) => setState(() {}),
                  decoration: const InputDecoration(
                    hintText: 'Search restaurants, cuisines, cities...',
                    prefixIcon: Icon(Icons.search_rounded),
                  ),
                ),
                const SizedBox(height: 10),
                SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children: [
                      DropdownButton<String>(
                        value: _selectedCity,
                        underline: const SizedBox.shrink(),
                        items: ['All', ...AppConstants.sierraLeoneCities]
                            .map((c) => DropdownMenuItem(value: c, child: Text(c)))
                            .toList(),
                        onChanged: (v) {
                          if (v != null) setState(() => _selectedCity = v);
                        },
                      ),
                      const SizedBox(width: 8),
                      FilterChip(
                        label: const Text('Open Now'),
                        selected: _openOnly,
                        onSelected: (v) => setState(() => _openOnly = v),
                      ),
                      const SizedBox(width: 8),
                      FilterChip(
                        label: const Text('Delivery'),
                        selected: _deliveryOnly,
                        onSelected: (v) => setState(() => _deliveryOnly = v),
                      ),
                      const SizedBox(width: 8),
                      FilterChip(
                        label: const Text('Dine-In'),
                        selected: _dineInOnly,
                        onSelected: (v) => setState(() => _dineInOnly = v),
                      ),
                      const SizedBox(width: 8),
                      FilterChip(
                        label: const Text('Pre-Order'),
                        selected: _preOrderOnly,
                        onSelected: (v) => setState(() => _preOrderOnly = v),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 8),
                SizedBox(
                  height: 36,
                  child: ListView.separated(
                    scrollDirection: Axis.horizontal,
                    itemCount: AppConstants.foodCategories.length,
                    separatorBuilder: (_, __) => const SizedBox(width: 8),
                    itemBuilder: (_, i) {
                      final cat = AppConstants.foodCategories[i];
                      return ChoiceChip(
                        label: Text(cat),
                        selected: _selectedCuisine == cat,
                        onSelected: (_) => setState(() => _selectedCuisine = cat),
                      );
                    },
                  ),
                ),
              ],
            ),
          ),
          const Divider(height: 1),
          Expanded(
            child: FutureBuilder<List<RestaurantModel>>(
              future: _load(),
              builder: (ctx, snap) {
                if (snap.connectionState == ConnectionState.waiting) {
                  return const ChopPayLoadingView(message: 'Finding restaurants...');
                }
                if (snap.hasError) {
                  return ChopPayErrorState(
                    message: snap.error.toString(),
                    onRetry: () => setState(() {}),
                  );
                }
                final restaurants = snap.data ?? [];
                if (restaurants.isEmpty) {
                  return ChopPayEmptyState(
                    icon: Icons.search_off_rounded,
                    title: 'No matching restaurants',
                    subtitle: 'Try clearing some filters or selecting another Sierra Leonean city.',
                    actionLabel: 'Reset Filters',
                    onAction: () => setState(() {
                      _searchCtrl.clear();
                      _selectedCity = 'All';
                      _selectedCuisine = 'All';
                      _deliveryOnly = false;
                      _dineInOnly = false;
                      _preOrderOnly = false;
                      _openOnly = false;
                    }),
                  );
                }
                return ListView.separated(
                  padding: const EdgeInsets.fromLTRB(16, 14, 16, 100),
                  itemCount: restaurants.length,
                  separatorBuilder: (_, __) => const SizedBox(height: 12),
                  itemBuilder: (_, i) {
                    final r = restaurants[i];
                    return RestaurantCard(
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
                    );
                  },
                );
              },
            ),
          ),
        ],
      ),
    );
  }
}
