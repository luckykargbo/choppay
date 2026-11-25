import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import '../../../core/constants/app_constants.dart';
import '../../../core/theme/choppay_colors.dart';
import '../../../core/widgets/choppay_cards.dart';
import '../../../core/widgets/choppay_states.dart';
import '../../../data/models/choppay_models.dart';
import '../../../data/repositories/choppay_repository.dart';

/// Saved Sierra Leone Delivery Addresses Screen
class SavedAddressesScreen extends ConsumerStatefulWidget {
  const SavedAddressesScreen({super.key});

  @override
  ConsumerState<SavedAddressesScreen> createState() =>
      _SavedAddressesScreenState();
}

class _SavedAddressesScreenState extends ConsumerState<SavedAddressesScreen> {
  Future<void> _openAddAddressDialog() async {
    final labelCtrl = TextEditingController(text: 'Home');
    final addrCtrl = TextEditingController();
    final landmarkCtrl = TextEditingController();
    final phoneCtrl = TextEditingController();
    String city = 'Freetown';

    await showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => AlertDialog(
          title: const Text('Add Delivery Address'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: labelCtrl,
                  decoration: const InputDecoration(
                    labelText: 'Label (e.g., Home, Office, Campus)',
                  ),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: addrCtrl,
                  decoration: const InputDecoration(labelText: 'Street Address *'),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: landmarkCtrl,
                  decoration: const InputDecoration(labelText: 'Nearby Landmark'),
                ),
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  initialValue: city,
                  decoration: const InputDecoration(labelText: 'City'),
                  items: AppConstants.sierraLeoneCities
                      .map((c) => DropdownMenuItem(value: c, child: Text(c)))
                      .toList(),
                  onChanged: (v) {
                    if (v != null) setLocal(() => city = v);
                  },
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: phoneCtrl,
                  keyboardType: TextInputType.phone,
                  decoration: const InputDecoration(labelText: 'Contact Phone'),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('Cancel'),
            ),
            ElevatedButton(
              onPressed: () async {
                if (addrCtrl.text.trim().isEmpty) return;
                await ref.read(chopPayRepositoryProvider).saveAddress(
                      label: labelCtrl.text.trim(),
                      addressLine: addrCtrl.text.trim(),
                      landmark: landmarkCtrl.text.trim(),
                      city: city,
                      district: AppConstants.cityToDistrict[city] ??
                          'Western Area Urban',
                      phoneNumber: phoneCtrl.text.trim(),
                    );
                if (!ctx.mounted) return;
                Navigator.pop(ctx);
                if (mounted) setState(() {});
              },
              child: const Text('Save'),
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
      appBar: AppBar(title: const Text('Saved Addresses')),
      floatingActionButton: FloatingActionButton.extended(
        backgroundColor: ChopPayColors.primaryGreen,
        foregroundColor: ChopPayColors.white,
        onPressed: _openAddAddressDialog,
        icon: const Icon(Icons.add_location_alt_outlined),
        label: const Text('Add Address'),
      ),
      body: FutureBuilder<List<Map<String, dynamic>>>(
        future: repo.listAddresses(),
        builder: (ctx, snap) {
          if (snap.connectionState == ConnectionState.waiting) {
            return const ChopPayLoadingView(message: 'Loading saved addresses...');
          }
          if (snap.hasError) {
            return ChopPayErrorState(
              message: snap.error.toString(),
              onRetry: () => setState(() {}),
            );
          }
          final addresses = snap.data ?? [];
          if (addresses.isEmpty) {
            return ChopPayEmptyState(
              icon: Icons.location_on_outlined,
              title: 'No saved delivery addresses',
              subtitle:
                  'Save your Freetown, Bo, Kenema, or Makeni addresses for faster checkout.',
              actionLabel: 'Add First Address',
              onAction: _openAddAddressDialog,
            );
          }
          return ListView.separated(
            padding: const EdgeInsets.all(16),
            itemCount: addresses.length,
            separatorBuilder: (_, __) => const SizedBox(height: 10),
            itemBuilder: (_, i) {
              final a = addresses[i];
              return ListTile(
                tileColor: ChopPayColors.white,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(14),
                  side: const BorderSide(color: ChopPayColors.border),
                ),
                leading: const Icon(Icons.location_on_rounded,
                    color: ChopPayColors.primaryGreen),
                title: Text(
                  '${a['label']}${a['isDefault'] == true ? ' (Default)' : ''}',
                  style: Theme.of(context).textTheme.titleSmall,
                ),
                subtitle: Text(
                  '${a['addressLine']}, ${a['city']}${a['landmark'] != null ? ' • ${a['landmark']}' : ''}',
                ),
                trailing: IconButton(
                  icon: const Icon(Icons.delete_outline_rounded,
                      color: ChopPayColors.error),
                  onPressed: () async {
                    await repo.deleteAddress(a['_id'].toString());
                    if (mounted) setState(() {});
                  },
                ),
              );
            },
          );
        },
      ),
    );
  }
}

/// Payment History & Digital Receipts Screen
class PaymentsReceiptsScreen extends ConsumerWidget {
  const PaymentsReceiptsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final repo = ref.watch(chopPayRepositoryProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('Payments & Digital Receipts')),
      body: FutureBuilder<Map<String, dynamic>>(
        future: repo.listCustomerPaymentsAndReceipts(),
        builder: (ctx, snap) {
          if (snap.connectionState == ConnectionState.waiting) {
            return const ChopPayLoadingView(message: 'Loading payment history...');
          }
          if (snap.hasError) {
            return ChopPayErrorState(message: snap.error.toString());
          }
          final receipts = (snap.data?['receipts'] as List? ?? [])
              .map((e) => Map<String, dynamic>.from(e as Map))
              .toList();
          final payments = (snap.data?['payments'] as List? ?? [])
              .map((e) => PaymentRecordModel.fromJson(
                    Map<String, dynamic>.from(e as Map),
                  ))
              .toList();

          if (receipts.isEmpty && payments.isEmpty) {
            return const ChopPayEmptyState(
              icon: Icons.receipt_outlined,
              title: 'No payment records yet',
              subtitle:
                  'Verified Monime and simulated test receipts will be stored here.',
            );
          }

          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              if (receipts.isNotEmpty) ...[
                Text('Digital Receipts',
                    style: Theme.of(context).textTheme.titleMedium),
                const SizedBox(height: 10),
                ...receipts.map((r) {
                  final issuedAt = DateTime.fromMillisecondsSinceEpoch(
                    (r['issuedAt'] as num).toInt(),
                  ).toLocal();
                  return Container(
                    margin: const EdgeInsets.only(bottom: 10),
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(
                      color: ChopPayColors.white,
                      borderRadius: BorderRadius.circular(14),
                      border: Border.all(color: ChopPayColors.border),
                    ),
                    child: Row(
                      children: [
                        const Icon(Icons.verified_outlined,
                            color: ChopPayColors.primaryGreen),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                '${r['receiptNumber']} • ${r['restaurantNameSnapshot']}',
                                style: Theme.of(context).textTheme.titleSmall,
                              ),
                              Text(
                                '${DateFormat('d MMM yyyy, HH:mm').format(issuedAt)}${r['isSimulated'] == true ? ' • [SIMULATION]' : ''}',
                                style: Theme.of(context).textTheme.bodySmall,
                              ),
                            ],
                          ),
                        ),
                        Text(
                          AppConstants.formatMoney(
                            (r['amountPaidMinor'] as num).toInt(),
                          ),
                          style: const TextStyle(
                            fontWeight: FontWeight.w800,
                            color: ChopPayColors.darkGreen,
                          ),
                        ),
                      ],
                    ),
                  );
                }),
                const SizedBox(height: 16),
              ],
              Text('Payment Attempts',
                  style: Theme.of(context).textTheme.titleMedium),
              const SizedBox(height: 10),
              ...payments.map(
                (p) => ListTile(
                  tileColor: ChopPayColors.white,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(14),
                    side: const BorderSide(color: ChopPayColors.border),
                  ),
                  title: Text(
                    '${p.transactionReference} • ${AppConstants.formatMoney(p.amountMinor)}',
                  ),
                  subtitle: Text(p.paymentMethodLabel),
                  trailing: ChopPayStatusBadge(
                    label: p.status.toUpperCase(),
                    isPositive: p.status == 'succeeded',
                    isError: p.status == 'failed' || p.status == 'cancelled',
                    isWarning: p.status == 'pending' || p.status == 'processing',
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

/// Favourite Restaurants Screen
class FavouriteRestaurantsScreen extends ConsumerWidget {
  const FavouriteRestaurantsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final repo = ref.watch(chopPayRepositoryProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('Favourite Restaurants')),
      body: FutureBuilder<List<RestaurantModel>>(
        future: repo.listFavourites(),
        builder: (ctx, snap) {
          if (snap.connectionState == ConnectionState.waiting) {
            return const ChopPayLoadingView(message: 'Loading favourites...');
          }
          if (snap.hasError) {
            return ChopPayErrorState(message: snap.error.toString());
          }
          final list = snap.data ?? [];
          if (list.isEmpty) {
            return const ChopPayEmptyState(
              icon: Icons.favorite_border_rounded,
              title: 'No favourite restaurants yet',
              subtitle: 'Tap the heart icon on any restaurant to save it here.',
            );
          }
          return ListView.separated(
            padding: const EdgeInsets.all(16),
            itemCount: list.length,
            separatorBuilder: (_, __) => const SizedBox(height: 10),
            itemBuilder: (_, i) {
              final r = list[i];
              return RestaurantCard(
                name: r.name,
                cuisine: r.cuisineLabel,
                city: r.city,
                rating: r.averageRating,
                reviewCount: r.reviewCount,
                deliveryMinutes: r.estimatedDeliveryMinutes,
                isOpen: r.isOpenNow,
                isVerified: r.isApproved,
                isFavourite: true,
                imageUrl: r.coverImageUrl ?? r.logoUrl,
                onTap: () => context.push('/restaurant/${r.id}'),
              );
            },
          );
        },
      ),
    );
  }
}

/// Customer Notifications Screen
class NotificationsScreen extends ConsumerStatefulWidget {
  const NotificationsScreen({super.key});

  @override
  ConsumerState<NotificationsScreen> createState() => _NotificationsScreenState();
}

class _NotificationsScreenState extends ConsumerState<NotificationsScreen> {
  @override
  Widget build(BuildContext context) {
    final repo = ref.watch(chopPayRepositoryProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('Notifications')),
      body: FutureBuilder<List<Map<String, dynamic>>>(
        future: repo.listNotifications(),
        builder: (ctx, snap) {
          if (snap.connectionState == ConnectionState.waiting) {
            return const ChopPayLoadingView(message: 'Loading notifications...');
          }
          if (snap.hasError) {
            return ChopPayErrorState(
              message: snap.error.toString(),
              onRetry: () => setState(() {}),
            );
          }
          final notifs = snap.data ?? [];
          if (notifs.isEmpty) {
            return const ChopPayEmptyState(
              icon: Icons.notifications_none_rounded,
              title: 'All caught up',
              subtitle: 'Order updates, payment receipts, and offers will appear here.',
            );
          }
          return ListView.separated(
            padding: const EdgeInsets.all(16),
            itemCount: notifs.length,
            separatorBuilder: (_, __) => const SizedBox(height: 10),
            itemBuilder: (_, i) {
              final n = notifs[i];
              final isRead = n['isRead'] == true;
              return ListTile(
                tileColor: isRead
                    ? ChopPayColors.white
                    : ChopPayColors.subtleSuccessGreen,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(14),
                  side: const BorderSide(color: ChopPayColors.border),
                ),
                leading: const Icon(Icons.notifications_active_outlined,
                    color: ChopPayColors.primaryGreen),
                title: Text(
                  (n['title'] ?? '').toString(),
                  style: Theme.of(context).textTheme.titleSmall,
                ),
                subtitle: Text((n['body'] ?? '').toString()),
                onTap: () async {
                  if (!isRead) {
                    await repo.markNotificationRead(n['_id'].toString());
                    if (mounted) setState(() {});
                  }
                },
              );
            },
          );
        },
      ),
    );
  }
}
