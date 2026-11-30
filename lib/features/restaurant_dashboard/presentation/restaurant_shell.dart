import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';
import 'package:flutter/services.dart';
import 'package:qr_flutter/qr_flutter.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../../core/constants/app_constants.dart';
import '../../../core/services/media_upload_service.dart';
import '../../../core/theme/choppay_colors.dart';
import '../../../core/widgets/choppay_states.dart';
import '../../../data/models/choppay_models.dart';
import '../../../data/repositories/choppay_repository.dart';
import '../../authentication/providers/auth_provider.dart';

/// Section 7 & Section 15 — Dedicated Restaurant Management Navigation Shell
/// 5 Bottom Tabs: Dashboard, Orders, Menu, Tables (with QR generation), Settings & Staff
class RestaurantShell extends ConsumerStatefulWidget {
  const RestaurantShell({super.key});

  @override
  ConsumerState<RestaurantShell> createState() => _RestaurantShellState();
}

class _RestaurantShellState extends ConsumerState<RestaurantShell> {
  int _index = 0;

  @override
  Widget build(BuildContext context) {
    final restaurantId = ref.watch(authControllerProvider).activeRestaurantId;

    if (restaurantId == null) {
      return Scaffold(
        appBar: AppBar(title: const Text('Restaurant Portal')),
        body: ChopPayEmptyState(
          icon: Icons.storefront_outlined,
          title: 'No restaurant linked to your account',
          subtitle: 'Complete restaurant onboarding or accept a staff invitation first.',
          actionLabel: 'Back to Customer Home',
          onAction: () => context.go('/customer'),
        ),
      );
    }

    final tabs = [
      _RestaurantDashboardTab(restaurantId: restaurantId),
      _RestaurantOrdersTab(restaurantId: restaurantId),
      _RestaurantMenuTab(restaurantId: restaurantId),
      _RestaurantTablesTab(restaurantId: restaurantId),
      _RestaurantSettingsTab(restaurantId: restaurantId),
    ];

    return Scaffold(
      body: IndexedStack(index: _index, children: tabs),
      bottomNavigationBar: NavigationBar(
        backgroundColor: ChopPayColors.white,
        indicatorColor: ChopPayColors.subtleSuccessGreen,
        selectedIndex: _index,
        onDestinationSelected: (i) => setState(() => _index = i),
        destinations: const [
          NavigationDestination(
            icon: Icon(Icons.dashboard_outlined),
            selectedIcon: Icon(Icons.dashboard_rounded, color: ChopPayColors.primaryGreen),
            label: 'Dashboard',
          ),
          NavigationDestination(
            icon: Icon(Icons.receipt_long_outlined),
            selectedIcon: Icon(Icons.receipt_long_rounded, color: ChopPayColors.primaryGreen),
            label: 'Orders',
          ),
          NavigationDestination(
            icon: Icon(Icons.restaurant_menu_outlined),
            selectedIcon: Icon(Icons.restaurant_menu_rounded, color: ChopPayColors.primaryGreen),
            label: 'Menu',
          ),
          NavigationDestination(
            icon: Icon(Icons.qr_code_2_outlined),
            selectedIcon: Icon(Icons.qr_code_2_rounded, color: ChopPayColors.primaryGreen),
            label: 'Tables',
          ),
          NavigationDestination(
            icon: Icon(Icons.settings_outlined),
            selectedIcon: Icon(Icons.settings_rounded, color: ChopPayColors.primaryGreen),
            label: 'Settings',
          ),
        ],
      ),
    );
  }
}

class _RestaurantDashboardTab extends ConsumerStatefulWidget {
  const _RestaurantDashboardTab({required this.restaurantId});
  final String restaurantId;

  @override
  ConsumerState<_RestaurantDashboardTab> createState() => _RestaurantDashboardTabState();
}

class _RestaurantDashboardTabState extends ConsumerState<_RestaurantDashboardTab> {
  @override
  Widget build(BuildContext context) {
    final repo = ref.watch(chopPayRepositoryProvider);
    return Scaffold(
      appBar: AppBar(
        title: const Text('Restaurant Dashboard'),
        actions: [
          IconButton(
            tooltip: 'Switch to Customer View',
            icon: const Icon(Icons.shopping_bag_outlined),
            onPressed: () => context.go('/customer'),
          ),
        ],
      ),
      body: FutureBuilder<Map<String, dynamic>>(
        future: repo.getRestaurantDashboardMetrics(widget.restaurantId),
        builder: (ctx, snap) {
          if (snap.connectionState == ConnectionState.waiting) {
            return const ChopPayLoadingView(message: 'Loading restaurant metrics...');
          }
          if (snap.hasError || !snap.hasData) {
            return ChopPayErrorState(
              message: snap.error?.toString() ?? 'Unable to load dashboard',
              onRetry: () => setState(() {}),
            );
          }
          final d = snap.data!;
          final canViewFinancials = d['canViewFinancials'] == true;
          final restaurant = RestaurantModel.fromJson(
            Map<String, dynamic>.from(d['restaurant'] as Map),
          );

          return RefreshIndicator(
            color: ChopPayColors.primaryGreen,
            onRefresh: () async => setState(() {}),
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                if (!restaurant.isApproved)
                  Container(
                    margin: const EdgeInsets.only(bottom: 14),
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(
                      color: ChopPayColors.warningSurface,
                      borderRadius: BorderRadius.circular(14),
                    ),
                    child: Text(
                      'Verification Status: ${restaurant.verificationStatus.toUpperCase()} — Your restaurant will appear publicly to customers once approved by a ChopPay Administrator.',
                      style: const TextStyle(
                        color: ChopPayColors.warning,
                        fontWeight: FontWeight.w600,
                        fontSize: 13,
                      ),
                    ),
                  ),
                GridView.count(
                  crossAxisCount: 2,
                  shrinkWrap: true,
                  physics: const NeverScrollableScrollPhysics(),
                  mainAxisSpacing: 12,
                  crossAxisSpacing: 12,
                  childAspectRatio: 1.55,
                  children: [
                    _KpiCard(
                      label: "Today's Sales",
                      value: canViewFinancials
                          ? AppConstants.formatMoney(
                              (d['todaySalesMinor'] as num? ?? 0).toInt(),
                            )
                          : 'Restricted',
                    ),
                    _KpiCard(
                      label: "Today's Orders",
                      value: '${d['todayOrdersCount'] ?? 0}',
                    ),
                    _KpiCard(
                      label: 'Pending / Preparing',
                      value: '${d['pendingOrders'] ?? 0} / ${d['preparingOrders'] ?? 0}',
                    ),
                    _KpiCard(
                      label: 'Open Table Bills',
                      value: AppConstants.formatMoney(
                        (d['outstandingPaymentsMinor'] as num? ?? 0).toInt(),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          );
        },
      ),
    );
  }
}

class _RestaurantOrdersTab extends ConsumerStatefulWidget {
  const _RestaurantOrdersTab({required this.restaurantId});
  final String restaurantId;

  @override
  ConsumerState<_RestaurantOrdersTab> createState() => _RestaurantOrdersTabState();
}

class _RestaurantOrdersTabState extends ConsumerState<_RestaurantOrdersTab> {
  Timer? _autoRefresh;

  @override
  void initState() {
    super.initState();
    _autoRefresh = Timer.periodic(const Duration(seconds: 15), (_) {
      if (mounted) setState(() {});
    });
  }

  @override
  void dispose() {
    _autoRefresh?.cancel();
    super.dispose();
  }

  Future<void> _transition(String orderId, String nextStatus, {String? reason}) async {
    await ref.read(chopPayRepositoryProvider).updateOrderStatus(
          orderId: orderId,
          nextStatus: nextStatus,
          reason: reason,
        );
    if (mounted) setState(() {});
  }

  @override
  Widget build(BuildContext context) {
    final repo = ref.watch(chopPayRepositoryProvider);
    return Scaffold(
      appBar: AppBar(
        title: const Text('Incoming & Active Orders'),
        actions: [
          IconButton(
            tooltip: 'Refresh orders',
            icon: const Icon(Icons.refresh_rounded),
            onPressed: () => setState(() {}),
          ),
        ],
      ),
      body: FutureBuilder<List<OrderModel>>(
        future: repo.listRestaurantOrders(widget.restaurantId),
        builder: (ctx, snap) {
          if (snap.connectionState == ConnectionState.waiting) {
            return const ChopPayLoadingView(message: 'Loading orders...');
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
              icon: Icons.inbox_outlined,
              title: 'No orders received yet',
              subtitle: 'New customer delivery, pre-order, and dine-in orders appear here.',
            );
          }

          return ListView.separated(
            padding: const EdgeInsets.all(16),
            itemCount: orders.length,
            separatorBuilder: (_, __) => const SizedBox(height: 12),
            itemBuilder: (_, i) {
              final o = orders[i];
              return Container(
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
                        Text(
                          '${o.orderReference} • ${o.customerName ?? 'Customer'}',
                          style: Theme.of(context).textTheme.titleSmall,
                        ),
                        ChopPayStatusBadge(label: AppConstants.orderStatusLabel(o.status)),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text(
                      '${o.orderType.replaceAll('_', ' ').toUpperCase()} • ${AppConstants.formatMoney(o.totalAmountMinor)} (${o.paymentStatus.toUpperCase()})',
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                    if (o.orderType != 'dine_in' &&
                        o.paymentStatus != 'paid' &&
                        o.status != 'cancelled' &&
                        o.status != 'rejected') ...[
                      const SizedBox(height: 8),
                      Container(
                        width: double.infinity,
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 8,
                        ),
                        decoration: BoxDecoration(
                          color: ChopPayColors.warningSurface,
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(
                            color: ChopPayColors.warning.withValues(alpha: 0.4),
                          ),
                        ),
                        child: const Text(
                          'AWAITING CUSTOMER PAYMENT — Do not prepare this order until payment is verified in ChopPay Escrow.',
                          style: TextStyle(
                            color: ChopPayColors.warning,
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                    ],
                    const SizedBox(height: 10),
                    Wrap(
                      spacing: 8,
                      runSpacing: 6,
                      children: [
                        if (o.status == 'pending') ...[
                          if (o.paymentStatus == 'paid' || o.orderType == 'dine_in')
                            ElevatedButton(
                              style: ElevatedButton.styleFrom(minimumSize: const Size(96, 36)),
                              onPressed: () => _transition(o.id, 'confirmed'),
                              child: const Text('Accept'),
                            ),
                          OutlinedButton(
                            style: OutlinedButton.styleFrom(minimumSize: const Size(96, 36)),
                            onPressed: () async {
                              final reasonCtrl = TextEditingController();
                              final reason = await showDialog<String>(
                                context: context,
                                builder: (dCtx) => AlertDialog(
                                  title: const Text('Reject Order'),
                                  content: TextField(
                                    controller: reasonCtrl,
                                    decoration: const InputDecoration(
                                      labelText: 'Reason for rejection *',
                                      hintText: 'e.g. Ingredient temporarily sold out',
                                    ),
                                  ),
                                  actions: [
                                    TextButton(
                                      onPressed: () => Navigator.pop(dCtx),
                                      child: const Text('Cancel'),
                                    ),
                                    ElevatedButton(
                                      onPressed: () {
                                        if (reasonCtrl.text.trim().isNotEmpty) {
                                          Navigator.pop(dCtx, reasonCtrl.text.trim());
                                        }
                                      },
                                      child: const Text('Reject'),
                                    ),
                                  ],
                                ),
                              );
                              if (reason != null && reason.isNotEmpty) {
                                await _transition(o.id, 'rejected', reason: reason);
                              }
                            },
                            child: const Text('Reject'),
                          ),
                        ],
                        if (o.googleMapsPinUrl != null)
                          OutlinedButton.icon(
                            style: OutlinedButton.styleFrom(
                              minimumSize: const Size(120, 36),
                            ),
                            onPressed: () async {
                              final uri = Uri.tryParse(o.googleMapsPinUrl!);
                              if (uri != null) {
                                await launchUrl(
                                  uri,
                                  mode: LaunchMode.externalApplication,
                                );
                              }
                            },
                            icon: const Icon(Icons.map_outlined, size: 16),
                            label: const Text('Open GPS Map'),
                          ),
                        if (o.googleMapsPinUrl != null ||
                            (o.deliveryAddress != null &&
                                o.deliveryAddress!.trim().isNotEmpty))
                          OutlinedButton.icon(
                            style: OutlinedButton.styleFrom(
                              minimumSize: const Size(130, 36),
                            ),
                            onPressed: () async {
                              final buf = StringBuffer()
                                ..writeln('ChopPay Delivery Dispatch')
                                ..writeln('Order: ${o.orderReference}')
                                ..writeln('Customer: ${o.customerName ?? "Customer"}');
                              if (o.contactPhone != null &&
                                  o.contactPhone!.trim().isNotEmpty) {
                                buf.writeln('Phone: ${o.contactPhone}');
                              }
                              if (o.deliveryAddress != null &&
                                  o.deliveryAddress!.trim().isNotEmpty) {
                                buf.writeln('Address: ${o.deliveryAddress}');
                              }
                              if (o.googleMapsPinUrl != null) {
                                buf.writeln('Live GPS Map: ${o.googleMapsPinUrl}');
                              }
                              final shareText = buf.toString().trim();
                              await Clipboard.setData(
                                ClipboardData(text: shareText),
                              );
                              final waUri = Uri.parse(
                                'https://wa.me/?text=${Uri.encodeComponent(shareText)}',
                              );
                              if (await canLaunchUrl(waUri)) {
                                await launchUrl(
                                  waUri,
                                  mode: LaunchMode.externalApplication,
                                );
                              } else if (mounted) {
                                ScaffoldMessenger.of(context).showSnackBar(
                                  const SnackBar(
                                    content: Text(
                                      'Delivery GPS details copied! Paste into WhatsApp or SMS for your rider.',
                                    ),
                                  ),
                                );
                              }
                            },
                            icon: const Icon(Icons.share_location_rounded, size: 16),
                            label: const Text('Share to Rider'),
                          ),
                        if (o.status == 'confirmed')
                          ElevatedButton(
                            style: ElevatedButton.styleFrom(minimumSize: const Size(110, 36)),
                            onPressed: () => _transition(o.id, 'preparing'),
                            child: const Text('Preparing'),
                          ),
                        if (o.status == 'preparing')
                          ElevatedButton(
                            style: ElevatedButton.styleFrom(minimumSize: const Size(110, 36)),
                            onPressed: () => _transition(
                              o.id,
                              o.orderType == 'delivery'
                                  ? 'out_for_delivery'
                                  : 'ready_for_collection',
                            ),
                            child: Text(o.orderType == 'delivery' ? 'Dispatch' : 'Ready'),
                          ),
                        if (o.status == 'out_for_delivery' ||
                            o.status == 'ready_for_collection' ||
                            (o.paymentStatus == 'paid' &&
                                o.status != 'completed' &&
                                o.status != 'cancelled' &&
                                o.status != 'rejected')) ...[
                          ElevatedButton.icon(
                            style: ElevatedButton.styleFrom(minimumSize: const Size(150, 36)),
                            icon: const Icon(Icons.verified_rounded, size: 16),
                            onPressed: () async {
                              final codeCtrl = TextEditingController();
                              final ok = await showDialog<bool>(
                                context: context,
                                builder: (dCtx) => AlertDialog(
                                  title: const Text('Enter Customer 6-Digit Code'),
                                  content: Column(
                                    mainAxisSize: MainAxisSize.min,
                                    children: [
                                      Text(
                                        'Ask ${o.customerName ?? 'the customer'} for their secret 6-digit ChopPay Escrow code upon food handover to release your funds immediately.',
                                        style: Theme.of(dCtx).textTheme.bodySmall,
                                      ),
                                      const SizedBox(height: 12),
                                      TextField(
                                        controller: codeCtrl,
                                        keyboardType: TextInputType.number,
                                        maxLength: 6,
                                        decoration: const InputDecoration(
                                          labelText: '6-Digit Delivery Code *',
                                          hintText: 'e.g. 482917',
                                        ),
                                      ),
                                    ],
                                  ),
                                  actions: [
                                    TextButton(
                                      onPressed: () => Navigator.pop(dCtx, false),
                                      child: const Text('Cancel'),
                                    ),
                                    ElevatedButton(
                                      onPressed: () => Navigator.pop(dCtx, true),
                                      child: const Text('Verify & Release Funds'),
                                    ),
                                  ],
                                ),
                              );
                              if (ok == true && codeCtrl.text.trim().length == 6) {
                                try {
                                  await repo.confirmDeliveryWithCode(
                                    orderId: o.id,
                                    confirmationCode: codeCtrl.text.trim(),
                                  );
                                  if (!mounted) return;
                                  ScaffoldMessenger.of(context).showSnackBar(
                                    const SnackBar(
                                      content: Text(
                                        'Delivery confirmed! Escrow funds released to your ChopPay wallet.',
                                      ),
                                    ),
                                  );
                                  setState(() {});
                                } catch (e) {
                                  if (!mounted) return;
                                  ScaffoldMessenger.of(context).showSnackBar(
                                    SnackBar(content: Text(e.toString())),
                                  );
                                }
                              }
                            },
                            label: const Text('Enter Delivery Code'),
                          ),
                          if (o.status == 'out_for_delivery' ||
                              o.status == 'ready_for_collection')
                            OutlinedButton.icon(
                              style: OutlinedButton.styleFrom(minimumSize: const Size(150, 36)),
                              icon: const Icon(Icons.camera_alt_outlined, size: 16),
                              onPressed: () async {
                                final noteCtrl = TextEditingController();
                                final ok = await showDialog<bool>(
                                  context: context,
                                  builder: (pCtx) => AlertDialog(
                                    title: const Text('Submit Delivery Proof'),
                                    content: Column(
                                      mainAxisSize: MainAxisSize.min,
                                      children: [
                                        Text(
                                          'Customer refused food or withheld the 6-digit code? Record delivery proof to protect your payout (auto-releases in 24h if no valid defect is proven).',
                                          style: Theme.of(pCtx).textTheme.bodySmall,
                                        ),
                                        const SizedBox(height: 10),
                                        TextField(
                                          controller: noteCtrl,
                                          maxLines: 3,
                                          decoration: const InputDecoration(
                                            labelText: 'Delivery Proof Notes *',
                                            hintText: 'Arrived at address on time; food delivered fresh...',
                                          ),
                                        ),
                                      ],
                                    ),
                                    actions: [
                                      TextButton(
                                        onPressed: () => Navigator.pop(pCtx, false),
                                        child: const Text('Cancel'),
                                      ),
                                      ElevatedButton(
                                        onPressed: () => Navigator.pop(pCtx, true),
                                        child: const Text('Submit Proof'),
                                      ),
                                    ],
                                  ),
                                );
                                if (ok == true && noteCtrl.text.trim().length >= 6) {
                                  try {
                                    await repo.submitDeliveryProofByVendor(
                                      orderId: o.id,
                                      notes: noteCtrl.text.trim(),
                                    );
                                    if (!mounted) return;
                                    ScaffoldMessenger.of(context).showSnackBar(
                                      const SnackBar(
                                        content: Text(
                                          'Delivery proof submitted — 24h vendor protection timer started.',
                                        ),
                                      ),
                                    );
                                    setState(() {});
                                  } catch (e) {
                                    if (!mounted) return;
                                    ScaffoldMessenger.of(context).showSnackBar(
                                      SnackBar(content: Text(e.toString())),
                                    );
                                  }
                                }
                              },
                              label: const Text('Submit Proof'),
                            ),
                        ],
                      ],
                    ),
                  ],
                ),
              );
            },
          );
        },
      ),
    );
  }
}

class _RestaurantMenuTab extends ConsumerStatefulWidget {
  const _RestaurantMenuTab({required this.restaurantId});
  final String restaurantId;

  @override
  ConsumerState<_RestaurantMenuTab> createState() => _RestaurantMenuTabState();
}

class _RestaurantMenuTabState extends ConsumerState<_RestaurantMenuTab> {
  Future<void> _openCategoryDialog() async {
    final nameCtrl = TextEditingController();
    final descCtrl = TextEditingController();
    await showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Create Food Category'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: nameCtrl,
              decoration: const InputDecoration(labelText: 'Category Name *'),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: descCtrl,
              decoration: const InputDecoration(labelText: 'Description (Optional)'),
            ),
          ],
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
          ElevatedButton(
            onPressed: () async {
              if (nameCtrl.text.trim().isEmpty) return;
              await ref.read(chopPayRepositoryProvider).createFoodCategory(
                    restaurantId: widget.restaurantId,
                    name: nameCtrl.text.trim(),
                    description: descCtrl.text.trim(),
                  );
              if (!ctx.mounted) return;
              Navigator.pop(ctx);
              if (mounted) {
                ScaffoldMessenger.of(context).showSnackBar(
                  SnackBar(content: Text('Category "${nameCtrl.text.trim()}" created')),
                );
                setState(() {});
              }
            },
            child: const Text('Create'),
          ),
        ],
      ),
    );
  }

  Future<void> _openMealDialog({FoodItemModel? existing}) async {
    final nameCtrl = TextEditingController(text: existing?.name ?? '');
    final descCtrl = TextEditingController(text: existing?.description ?? '');
    final priceCtrl = TextEditingController(
      text: existing != null ? (existing.priceMinor / 100).toStringAsFixed(2) : '',
    );
    String category = existing?.categoryName ?? 'Rice & Local';
    int leadTimeHours = existing?.leadTimeHours ?? 0;
    String? uploadedStorageId;
    bool removeExistingImage = false;
    bool isUploading = false;
    double uploadProgress = 0;
    String? uploadError;

    await showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) {
          Future<void> handlePick(ImageSource source) async {
            setLocal(() {
              isUploading = true;
              uploadProgress = 0.1;
              uploadError = null;
            });
            try {
              final storageId = await ref
                  .read(mediaUploadServiceProvider)
                  .pickAndUploadImage(
                    source: source,
                    onProgress: (p) => setLocal(() => uploadProgress = p),
                  );
              if (storageId != null) {
                setLocal(() {
                  uploadedStorageId = storageId;
                  removeExistingImage = false;
                });
              }
            } catch (e) {
              setLocal(() => uploadError = e.toString());
            } finally {
              setLocal(() => isUploading = false);
            }
          }

          final hasCurrentImage = !removeExistingImage &&
              (uploadedStorageId != null ||
                  (existing?.imageUrl != null && existing!.imageUrl!.isNotEmpty));

          return AlertDialog(
            title: Text(existing == null ? 'Add Menu Meal' : 'Edit Meal'),
            content: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  TextField(
                    controller: nameCtrl,
                    decoration: const InputDecoration(labelText: 'Meal Name *'),
                  ),
                  const SizedBox(height: 10),
                  DropdownButtonFormField<String>(
                    initialValue: AppConstants.foodCategories.contains(category) &&
                            category != 'All'
                        ? category
                        : 'Rice & Local',
                    decoration: const InputDecoration(labelText: 'Category'),
                    items: AppConstants.foodCategories
                        .where((c) => c != 'All')
                        .map((c) => DropdownMenuItem(value: c, child: Text(c)))
                        .toList(),
                    onChanged: (v) {
                      if (v != null) setLocal(() => category = v);
                    },
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: descCtrl,
                    decoration: const InputDecoration(labelText: 'Description *'),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: priceCtrl,
                    keyboardType:
                        const TextInputType.numberWithOptions(decimal: true),
                    decoration: const InputDecoration(
                      labelText: 'Price (NLe) *',
                      prefixText: 'NLe ',
                    ),
                  ),
                  const SizedBox(height: 10),
                  DropdownButtonFormField<int>(
                    initialValue: const [0, 24, 48, 72].contains(leadTimeHours)
                        ? leadTimeHours
                        : 0,
                    decoration: const InputDecoration(
                      labelText: 'Pre-Order Prep Lead Time',
                    ),
                    items: const [
                      DropdownMenuItem(value: 0, child: Text('Same-Day (Ready Now)')),
                      DropdownMenuItem(value: 24, child: Text('1 Day Pre-Order (24h)')),
                      DropdownMenuItem(value: 48, child: Text('2 Days Pre-Order (48h)')),
                      DropdownMenuItem(value: 72, child: Text('3 Days Pre-Order (72h)')),
                    ],
                    onChanged: (v) {
                      if (v != null) setLocal(() => leadTimeHours = v);
                    },
                  ),
                  const SizedBox(height: 14),
                  Text('Food Photo (Convex Storage)',
                      style: Theme.of(ctx).textTheme.titleSmall),
                  const SizedBox(height: 6),
                  if (existing?.imageUrl != null &&
                      existing!.imageUrl!.isNotEmpty &&
                      !removeExistingImage &&
                      uploadedStorageId == null)
                    ClipRRect(
                      borderRadius: BorderRadius.circular(10),
                      child: Image.network(
                        existing.imageUrl!,
                        height: 100,
                        width: double.infinity,
                        fit: BoxFit.cover,
                        errorBuilder: (_, __, ___) => const SizedBox.shrink(),
                      ),
                    ),
                  if (uploadedStorageId != null)
                    const ChopPayStatusBadge(
                      label: 'New photo uploaded — ready to save',
                    ),
                  if (isUploading) ...[
                    const SizedBox(height: 8),
                    LinearProgressIndicator(
                      value: uploadProgress > 0 ? uploadProgress : null,
                      color: ChopPayColors.primaryGreen,
                    ),
                  ],
                  if (uploadError != null) ...[
                    const SizedBox(height: 6),
                    Text(
                      uploadError!,
                      style: const TextStyle(
                        color: ChopPayColors.error,
                        fontSize: 12,
                      ),
                    ),
                  ],
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 8,
                    runSpacing: 6,
                    children: [
                      OutlinedButton.icon(
                        style: OutlinedButton.styleFrom(
                          minimumSize: const Size(100, 36),
                          padding: const EdgeInsets.symmetric(horizontal: 10),
                        ),
                        onPressed:
                            isUploading ? null : () => handlePick(ImageSource.gallery),
                        icon: const Icon(Icons.photo_library_outlined, size: 16),
                        label: Text(hasCurrentImage ? 'Replace' : 'Gallery'),
                      ),
                      OutlinedButton.icon(
                        style: OutlinedButton.styleFrom(
                          minimumSize: const Size(100, 36),
                          padding: const EdgeInsets.symmetric(horizontal: 10),
                        ),
                        onPressed:
                            isUploading ? null : () => handlePick(ImageSource.camera),
                        icon: const Icon(Icons.camera_alt_outlined, size: 16),
                        label: const Text('Camera'),
                      ),
                      if (hasCurrentImage)
                        TextButton.icon(
                          onPressed: isUploading
                              ? null
                              : () => setLocal(() {
                                    uploadedStorageId = null;
                                    removeExistingImage = true;
                                  }),
                          icon: const Icon(Icons.delete_outline,
                              size: 16, color: ChopPayColors.error),
                          label: const Text(
                            'Remove',
                            style: TextStyle(color: ChopPayColors.error),
                          ),
                        ),
                    ],
                  ),
                ],
              ),
            ),
            actions: [
              TextButton(
                onPressed: isUploading ? null : () => Navigator.pop(ctx),
                child: const Text('Cancel'),
              ),
              ElevatedButton(
                onPressed: isUploading
                    ? null
                    : () async {
                        final priceVal = double.tryParse(priceCtrl.text.trim());
                        if (nameCtrl.text.trim().isEmpty ||
                            priceVal == null ||
                            priceVal <= 0) {
                          return;
                        }
                        await ref.read(chopPayRepositoryProvider).upsertFoodItem(
                              restaurantId: widget.restaurantId,
                              foodItemId: existing?.id,
                              categoryName: category,
                              name: nameCtrl.text.trim(),
                              description: descCtrl.text.trim(),
                              priceMinor: (priceVal * 100).round(),
                              imageStorageId: uploadedStorageId,
                              removeImage: removeExistingImage,
                              isAvailable: existing?.isAvailable ?? true,
                              isSoldOut: existing?.isSoldOut ?? false,
                              leadTimeHours: leadTimeHours > 0 ? leadTimeHours : null,
                              isPreOrderOnly: leadTimeHours >= 24,
                            );
                        if (!ctx.mounted) return;
                        Navigator.pop(ctx);
                        if (mounted) setState(() {});
                      },
                child: const Text('Save Meal'),
              ),
            ],
          );
        },
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final repo = ref.watch(chopPayRepositoryProvider);
    return Scaffold(
      appBar: AppBar(
        title: const Text('Menu Management'),
        actions: [
          TextButton.icon(
            onPressed: _openCategoryDialog,
            icon: const Icon(Icons.category_outlined, size: 18),
            label: const Text('Category'),
          ),
        ],
      ),
      floatingActionButton: FloatingActionButton.extended(
        heroTag: 'restaurant_menu_add_meal_fab',
        backgroundColor: ChopPayColors.primaryGreen,
        foregroundColor: ChopPayColors.white,
        onPressed: () => _openMealDialog(),
        icon: const Icon(Icons.add),
        label: const Text('Add Meal'),
      ),
      body: FutureBuilder<Map<String, dynamic>>(
        future: repo.getRestaurantDetails(widget.restaurantId),
        builder: (ctx, snap) {
          if (snap.connectionState == ConnectionState.waiting) {
            return const ChopPayLoadingView(message: 'Loading menu...');
          }
          if (snap.hasError) {
            return ChopPayErrorState(
              message: snap.error.toString(),
              onRetry: () => setState(() {}),
            );
          }
          final meals = (snap.data?['foodItems'] as List? ?? [])
              .map((e) => FoodItemModel.fromJson(Map<String, dynamic>.from(e as Map)))
              .toList();

          if (meals.isEmpty) {
            return ChopPayEmptyState(
              icon: Icons.restaurant_menu_outlined,
              title: 'Your menu is empty',
              subtitle: 'Add your Sierra Leonean dishes and set real prices in NLe.',
              actionLabel: 'Add First Meal',
              onAction: () => _openMealDialog(),
            );
          }

          return ListView.separated(
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 90),
            itemCount: meals.length,
            separatorBuilder: (_, __) => const SizedBox(height: 10),
            itemBuilder: (_, i) {
              final m = meals[i];
              return ListTile(
                onTap: () => _openMealDialog(existing: m),
                tileColor: ChopPayColors.white,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(14),
                  side: const BorderSide(color: ChopPayColors.border),
                ),
                title: Text(m.name, style: Theme.of(context).textTheme.titleSmall),
                subtitle: Text(
                  '${m.categoryName} • ${AppConstants.formatMoney(m.priceMinor)} (Tap to edit)',
                ),
                trailing: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    IconButton(
                      tooltip: 'Add Meal Extra / Add-on',
                      icon: const Icon(Icons.add_box_outlined,
                          size: 20, color: ChopPayColors.secondaryGreen),
                      onPressed: () async {
                        final addonNameCtrl = TextEditingController();
                        final addonPriceCtrl = TextEditingController();
                        await showDialog<void>(
                          context: context,
                          builder: (aCtx) => AlertDialog(
                            title: Text('Add-on for ${m.name}'),
                            content: Column(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                TextField(
                                  controller: addonNameCtrl,
                                  decoration: const InputDecoration(
                                    labelText: 'Add-on Name (e.g. Fried Plantain)',
                                  ),
                                ),
                                const SizedBox(height: 10),
                                TextField(
                                  controller: addonPriceCtrl,
                                  keyboardType:
                                      const TextInputType.numberWithOptions(decimal: true),
                                  decoration: const InputDecoration(
                                    labelText: 'Price (NLe)',
                                    prefixText: 'NLe ',
                                  ),
                                ),
                              ],
                            ),
                            actions: [
                              TextButton(
                                onPressed: () => Navigator.pop(aCtx),
                                child: const Text('Cancel'),
                              ),
                              ElevatedButton(
                                onPressed: () async {
                                  final n = addonNameCtrl.text.trim();
                                  final p = double.tryParse(addonPriceCtrl.text.trim());
                                  if (n.isEmpty || p == null || p < 0) return;
                                  await repo.upsertFoodAddon(
                                    restaurantId: widget.restaurantId,
                                    foodItemId: m.id,
                                    name: n,
                                    priceMinor: (p * 100).round(),
                                  );
                                  if (!aCtx.mounted) return;
                                  Navigator.pop(aCtx);
                                  if (mounted) {
                                    ScaffoldMessenger.of(context).showSnackBar(
                                      SnackBar(content: Text('Add-on "$n" saved')),
                                    );
                                  }
                                },
                                child: const Text('Save'),
                              ),
                            ],
                          ),
                        );
                      },
                    ),
                    IconButton(
                      tooltip: 'Archive Meal',
                      icon: const Icon(Icons.archive_outlined,
                          size: 20, color: ChopPayColors.error),
                      onPressed: () async {
                        final confirm = await showDialog<bool>(
                          context: context,
                          builder: (cCtx) => AlertDialog(
                            title: const Text('Archive Menu Item?'),
                            content: Text(
                              'Archive "${m.name}"? Past orders and receipts remain preserved.',
                            ),
                            actions: [
                              TextButton(
                                onPressed: () => Navigator.pop(cCtx, false),
                                child: const Text('Cancel'),
                              ),
                              ElevatedButton(
                                onPressed: () => Navigator.pop(cCtx, true),
                                child: const Text('Archive'),
                              ),
                            ],
                          ),
                        );
                        if (confirm == true) {
                          await repo.archiveFoodItem(
                            restaurantId: widget.restaurantId,
                            foodItemId: m.id,
                          );
                          if (mounted) setState(() {});
                        }
                      },
                    ),
                    Switch(
                      activeThumbColor: ChopPayColors.primaryGreen,
                      value: m.canOrder,
                      onChanged: (available) async {
                        await repo.upsertFoodItem(
                          restaurantId: widget.restaurantId,
                          foodItemId: m.id,
                          categoryName: m.categoryName,
                          name: m.name,
                          description: m.description,
                          priceMinor: m.priceMinor,
                          imageUrl: m.imageUrl,
                          isAvailable: available,
                          isSoldOut: !available,
                        );
                        if (mounted) setState(() {});
                      },
                    ),
                  ],
                ),
              );
            },
          );
        },
      ),
    );
  }
}

class _RestaurantTablesTab extends ConsumerStatefulWidget {
  const _RestaurantTablesTab({required this.restaurantId});
  final String restaurantId;

  @override
  ConsumerState<_RestaurantTablesTab> createState() => _RestaurantTablesTabState();
}

class _RestaurantTablesTabState extends ConsumerState<_RestaurantTablesTab> {
  Future<void> _addTable() async {
    final numCtrl = TextEditingController();
    await showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Add Restaurant Table'),
        content: TextField(
          controller: numCtrl,
          decoration: const InputDecoration(labelText: 'Table Number (e.g., T4)'),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
          ElevatedButton(
            onPressed: () async {
              if (numCtrl.text.trim().isEmpty) return;
              await ref.read(chopPayRepositoryProvider).createTable(
                    restaurantId: widget.restaurantId,
                    tableNumber: numCtrl.text.trim(),
                    capacity: 4,
                  );
              if (!ctx.mounted) return;
              Navigator.pop(ctx);
              if (mounted) setState(() {});
            },
            child: const Text('Generate Table & QR'),
          ),
        ],
      ),
    );
  }

  void _showQrDialog(RestaurantTableModel table) {
    showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Table ${table.tableNumber} QR Code'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            QrImageView(
              data: table.qrToken,
              version: QrVersions.auto,
              size: 210,
              eyeStyle: const QrEyeStyle(
                eyeShape: QrEyeShape.square,
                color: ChopPayColors.darkGreen,
              ),
              dataModuleStyle: const QrDataModuleStyle(
                dataModuleShape: QrDataModuleShape.square,
                color: ChopPayColors.textPrimary,
              ),
            ),
            const SizedBox(height: 10),
            Text(
              'Opaque Secure Token:\n${table.qrToken}',
              textAlign: TextAlign.center,
              style: Theme.of(ctx).textTheme.bodySmall,
            ),
          ],
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Close')),
        ],
      ),
    );
  }

  Future<void> _showRestaurantQr() async {
    try {
      final token = await ref
          .read(chopPayRepositoryProvider)
          .ensureRestaurantQrToken(widget.restaurantId);
      if (!mounted) return;
      showDialog<void>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const Text('Restaurant Storefront QR'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              QrImageView(
                data: token,
                version: QrVersions.auto,
                size: 210,
                eyeStyle: const QrEyeStyle(
                  eyeShape: QrEyeShape.square,
                  color: ChopPayColors.darkGreen,
                ),
                dataModuleStyle: const QrDataModuleStyle(
                  dataModuleShape: QrDataModuleShape.square,
                  color: ChopPayColors.textPrimary,
                ),
              ),
              const SizedBox(height: 10),
              Text(
                'Customers scan this QR to open your menu and select their table.\n$token',
                textAlign: TextAlign.center,
                style: Theme.of(ctx).textTheme.bodySmall,
              ),
            ],
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Close')),
          ],
        ),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  @override
  Widget build(BuildContext context) {
    final repo = ref.watch(chopPayRepositoryProvider);
    return Scaffold(
      appBar: AppBar(
        title: const Text('Tables & QR Codes'),
        actions: [
          TextButton.icon(
            onPressed: _showRestaurantQr,
            icon: const Icon(Icons.storefront_outlined, size: 18),
            label: const Text('Store QR'),
          ),
        ],
      ),
      floatingActionButton: FloatingActionButton.extended(
        heroTag: 'restaurant_tables_new_qr_fab',
        backgroundColor: ChopPayColors.primaryGreen,
        foregroundColor: ChopPayColors.white,
        onPressed: _addTable,
        icon: const Icon(Icons.add),
        label: const Text('New Table QR'),
      ),
      body: FutureBuilder<List<RestaurantTableModel>>(
        future: repo.listRestaurantTables(widget.restaurantId),
        builder: (ctx, snap) {
          if (snap.connectionState == ConnectionState.waiting) {
            return const ChopPayLoadingView(message: 'Loading tables...');
          }
          if (snap.hasError) {
            return ChopPayErrorState(
              message: snap.error.toString(),
              onRetry: () => setState(() {}),
            );
          }
          final tables = snap.data ?? [];
          if (tables.isEmpty) {
            return ChopPayEmptyState(
              icon: Icons.qr_code_2_rounded,
              title: 'No tables configured',
              subtitle: 'Create tables to generate unique secure ChopPay QR codes for dine-in bills.',
              actionLabel: 'Create First Table',
              onAction: _addTable,
            );
          }
          return ListView.separated(
            padding: const EdgeInsets.all(16),
            itemCount: tables.length,
            separatorBuilder: (_, __) => const SizedBox(height: 10),
            itemBuilder: (_, i) {
              final t = tables[i];
              final bill = t.activeSession?.outstandingAmountMinor ?? 0;
              return Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: ChopPayColors.white,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: ChopPayColors.border),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        const CircleAvatar(
                          backgroundColor: ChopPayColors.subtleSuccessGreen,
                          child: Icon(Icons.table_restaurant_rounded,
                              color: ChopPayColors.darkGreen),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text('Table ${t.tableNumber}',
                                  style: Theme.of(context).textTheme.titleSmall),
                              Text(
                                t.activeSession == null
                                    ? 'No active session'
                                    : 'Bill: ${AppConstants.formatMoney(bill)} (${t.activeSession!.status})',
                                style: Theme.of(context).textTheme.bodySmall,
                              ),
                            ],
                          ),
                        ),
                        IconButton(
                          tooltip: 'Show Table QR',
                          icon: const Icon(Icons.qr_code_rounded,
                              color: ChopPayColors.primaryGreen),
                          onPressed: () => _showQrDialog(t),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    Wrap(
                      spacing: 8,
                      runSpacing: 6,
                      children: [
                        ElevatedButton.icon(
                          style: ElevatedButton.styleFrom(
                            minimumSize: const Size(128, 36),
                            padding: const EdgeInsets.symmetric(horizontal: 12),
                          ),
                          onPressed: () async {
                            await context.push(
                              '/restaurant/${widget.restaurantId}/table/${t.id}?number=${Uri.encodeComponent(t.tableNumber)}',
                            );
                            if (mounted) setState(() {});
                          },
                          icon: const Icon(Icons.restaurant_menu_rounded, size: 16),
                          label: const Text('Manage Orders'),
                        ),
                        if (t.activeSession == null)
                          OutlinedButton(
                            style: OutlinedButton.styleFrom(
                                minimumSize: const Size(110, 36)),
                            onPressed: () async {
                              await repo.openTableSession(t.id);
                              if (mounted) setState(() {});
                            },
                            child: const Text('Open Session'),
                          )
                        else
                          OutlinedButton(
                            style: OutlinedButton.styleFrom(
                                minimumSize: const Size(110, 36)),
                            onPressed: () async {
                              try {
                                await repo.closeTableSession(
                                  t.activeSession!.id,
                                  forceCloseWithBalanceNote: bill > 0
                                      ? 'Closed manually by restaurant staff'
                                      : null,
                                );
                                if (mounted) setState(() {});
                              } catch (e) {
                                if (!context.mounted) return;
                                ScaffoldMessenger.of(context).showSnackBar(
                                  SnackBar(content: Text(e.toString())),
                                );
                              }
                            },
                            child: const Text('Close Session'),
                          ),
                      ],
                    ),
                  ],
                ),
              );
            },
          );
        },
      ),
    );
  }
}

class _RestaurantSettingsTab extends ConsumerStatefulWidget {
  const _RestaurantSettingsTab({required this.restaurantId});
  final String restaurantId;

  @override
  ConsumerState<_RestaurantSettingsTab> createState() =>
      _RestaurantSettingsTabState();
}

class _RestaurantSettingsTabState extends ConsumerState<_RestaurantSettingsTab> {
  final _emailCtrl = TextEditingController();
  String _selectedRole = 'cashier';
  bool _uploadingMedia = false;
  double _mediaProgress = 0;
  String? _mediaError;

  @override
  void dispose() {
    _emailCtrl.dispose();
    super.dispose();
  }

  Future<void> _uploadRestaurantImage({
    required bool isLogo,
    required ImageSource source,
  }) async {
    setState(() {
      _uploadingMedia = true;
      _mediaProgress = 0.1;
      _mediaError = null;
    });
    try {
      final storageId = await ref
          .read(mediaUploadServiceProvider)
          .pickAndUploadImage(
            source: source,
            onProgress: (p) {
              if (mounted) setState(() => _mediaProgress = p);
            },
          );
      if (storageId != null) {
        await ref.read(chopPayRepositoryProvider).updateRestaurantMedia(
              restaurantId: widget.restaurantId,
              logoStorageId: isLogo ? storageId : null,
              coverStorageId: isLogo ? null : storageId,
            );
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text(
                isLogo
                    ? 'Restaurant logo uploaded to Convex Storage!'
                    : 'Restaurant cover image uploaded to Convex Storage!',
              ),
            ),
          );
        }
      }
    } catch (e) {
      if (mounted) setState(() => _mediaError = e.toString());
    } finally {
      if (mounted) setState(() => _uploadingMedia = false);
    }
  }

  Future<void> _removeRestaurantImage({required bool isLogo}) async {
    setState(() {
      _uploadingMedia = true;
      _mediaError = null;
    });
    try {
      await ref.read(chopPayRepositoryProvider).updateRestaurantMedia(
            restaurantId: widget.restaurantId,
            removeLogo: isLogo,
            removeCover: !isLogo,
          );
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              isLogo ? 'Restaurant logo removed.' : 'Cover image removed.',
            ),
          ),
        );
      }
    } catch (e) {
      if (mounted) setState(() => _mediaError = e.toString());
    } finally {
      if (mounted) setState(() => _uploadingMedia = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final repo = ref.watch(chopPayRepositoryProvider);

    return Scaffold(
      appBar: AppBar(title: const Text('Restaurant Settings, Media & Sales')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          // 1. Restaurant Branding Media (Logo & Cover Upload/Replace/Remove) & Operations
          FutureBuilder<Map<String, dynamic>>(
            future: repo.getRestaurantDetails(widget.restaurantId),
            builder: (ctx, snap) {
              if (!snap.hasData) return const SizedBox.shrink();
              final r = RestaurantModel.fromJson(
                Map<String, dynamic>.from(snap.data!['restaurant'] as Map),
              );
              return Column(
                children: [
                  Container(
                    margin: const EdgeInsets.only(bottom: 16),
                    padding: const EdgeInsets.all(16),
                    decoration: BoxDecoration(
                      color: ChopPayColors.white,
                      borderRadius: BorderRadius.circular(16),
                      border: Border.all(color: ChopPayColors.border),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('Restaurant Logo & Cover Photo',
                            style: Theme.of(context).textTheme.titleMedium),
                        const SizedBox(height: 6),
                        Text(
                          'Upload, replace, or remove storefront imagery stored securely in Convex Storage.',
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                        if (_uploadingMedia) ...[
                          const SizedBox(height: 10),
                          LinearProgressIndicator(
                            value: _mediaProgress > 0 ? _mediaProgress : null,
                            color: ChopPayColors.primaryGreen,
                          ),
                        ],
                        if (_mediaError != null) ...[
                          const SizedBox(height: 8),
                          Text(
                            _mediaError!,
                            style: const TextStyle(
                              color: ChopPayColors.error,
                              fontSize: 12.5,
                            ),
                          ),
                        ],
                        const SizedBox(height: 12),
                        // Logo Row
                        Row(
                          children: [
                            CircleAvatar(
                              radius: 28,
                              backgroundColor: ChopPayColors.subtleSuccessGreen,
                              backgroundImage: r.logoUrl != null && r.logoUrl!.isNotEmpty
                                  ? NetworkImage(r.logoUrl!)
                                  : null,
                              child: r.logoUrl == null || r.logoUrl!.isEmpty
                                  ? const Icon(Icons.storefront_rounded,
                                      color: ChopPayColors.secondaryGreen)
                                  : null,
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Wrap(
                                spacing: 8,
                                runSpacing: 6,
                                children: [
                                  OutlinedButton.icon(
                                    style: OutlinedButton.styleFrom(
                                      minimumSize: const Size(110, 36),
                                      padding: const EdgeInsets.symmetric(horizontal: 10),
                                    ),
                                    onPressed: _uploadingMedia
                                        ? null
                                        : () => _uploadRestaurantImage(
                                              isLogo: true,
                                              source: ImageSource.gallery,
                                            ),
                                    icon: const Icon(Icons.upload_outlined, size: 16),
                                    label: Text(r.logoUrl != null
                                        ? 'Replace Logo'
                                        : 'Upload Logo'),
                                  ),
                                  if (r.logoUrl != null && r.logoUrl!.isNotEmpty)
                                    TextButton(
                                      onPressed: _uploadingMedia
                                          ? null
                                          : () => _removeRestaurantImage(isLogo: true),
                                      child: const Text(
                                        'Remove',
                                        style: TextStyle(color: ChopPayColors.error),
                                      ),
                                    ),
                                ],
                              ),
                            ),
                          ],
                        ),
                        const Divider(height: 22),
                        // Cover Image Preview & Actions
                        ClipRRect(
                          borderRadius: BorderRadius.circular(12),
                          child: SizedBox(
                            height: 110,
                            width: double.infinity,
                            child: r.coverImageUrl != null &&
                                    r.coverImageUrl!.isNotEmpty
                                ? Image.network(
                                    r.coverImageUrl!,
                                    fit: BoxFit.cover,
                                    errorBuilder: (_, __, ___) => Container(
                                      color: ChopPayColors.subtleSuccessGreen,
                                      child: const Icon(Icons.image_outlined,
                                          color: ChopPayColors.secondaryGreen),
                                    ),
                                  )
                                : Container(
                                    color: ChopPayColors.subtleSuccessGreen,
                                    alignment: Alignment.center,
                                    child: const Text(
                                      'No cover image uploaded',
                                      style: TextStyle(
                                        color: ChopPayColors.textSecondary,
                                        fontSize: 12.5,
                                      ),
                                    ),
                                  ),
                          ),
                        ),
                        const SizedBox(height: 10),
                        Wrap(
                          spacing: 8,
                          runSpacing: 6,
                          children: [
                            OutlinedButton.icon(
                              style: OutlinedButton.styleFrom(
                                minimumSize: const Size(120, 36),
                                padding: const EdgeInsets.symmetric(horizontal: 10),
                              ),
                              onPressed: _uploadingMedia
                                  ? null
                                  : () => _uploadRestaurantImage(
                                        isLogo: false,
                                        source: ImageSource.gallery,
                                      ),
                              icon: const Icon(Icons.photo_library_outlined, size: 16),
                              label: Text(r.coverImageUrl != null
                                  ? 'Replace Cover'
                                  : 'Upload Cover'),
                            ),
                            OutlinedButton.icon(
                              style: OutlinedButton.styleFrom(
                                minimumSize: const Size(100, 36),
                                padding: const EdgeInsets.symmetric(horizontal: 10),
                              ),
                              onPressed: _uploadingMedia
                                  ? null
                                  : () => _uploadRestaurantImage(
                                        isLogo: false,
                                        source: ImageSource.camera,
                                      ),
                              icon: const Icon(Icons.camera_alt_outlined, size: 16),
                              label: const Text('Camera'),
                            ),
                            if (r.coverImageUrl != null && r.coverImageUrl!.isNotEmpty)
                              TextButton(
                                onPressed: _uploadingMedia
                                    ? null
                                    : () => _removeRestaurantImage(isLogo: false),
                                child: const Text(
                                  'Remove Cover',
                                  style: TextStyle(color: ChopPayColors.error),
                                ),
                              ),
                          ],
                        ),
                      ],
                    ),
                  ),
                  Container(
                    margin: const EdgeInsets.only(bottom: 16),
                    padding: const EdgeInsets.all(16),
                    decoration: BoxDecoration(
                      color: ChopPayColors.white,
                      borderRadius: BorderRadius.circular(16),
                      border: Border.all(color: ChopPayColors.border),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('Restaurant Operations',
                            style: Theme.of(context).textTheme.titleMedium),
                        const SizedBox(height: 6),
                        Text('${r.name} • ${r.operatingHours}',
                            style: Theme.of(context).textTheme.bodySmall),
                        SwitchListTile(
                          contentPadding: EdgeInsets.zero,
                          activeThumbColor: ChopPayColors.primaryGreen,
                          title: const Text('Currently Open for Orders'),
                          value: r.isOpenNow,
                          onChanged: (v) async {
                            await repo.updateRestaurantSettings(
                              restaurantId: widget.restaurantId,
                              isOpenNow: v,
                            );
                            if (mounted) setState(() {});
                          },
                        ),
                        SwitchListTile(
                          contentPadding: EdgeInsets.zero,
                          activeThumbColor: ChopPayColors.primaryGreen,
                          title: const Text('Accept Delivery Orders'),
                          value: r.supportsDelivery,
                          onChanged: (v) async {
                            await repo.updateRestaurantSettings(
                              restaurantId: widget.restaurantId,
                              supportsDelivery: v,
                            );
                            if (mounted) setState(() {});
                          },
                        ),
                        Padding(
                          padding: const EdgeInsets.symmetric(vertical: 8),
                          child: Row(
                            children: [
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    const Text(
                                      'Delivery Charge',
                                      style: TextStyle(
                                        fontSize: 16,
                                        fontWeight: FontWeight.w500,
                                      ),
                                    ),
                                    const SizedBox(height: 2),
                                    Text(
                                      r.deliveryFeeMinor <= 0
                                          ? 'Free Delivery (NLe 0.00)'
                                          : 'NLe ${(r.deliveryFeeMinor / 100).toStringAsFixed(2)} per delivery order',
                                      style: Theme.of(context).textTheme.bodySmall,
                                    ),
                                  ],
                                ),
                              ),
                              const SizedBox(width: 12),
                              OutlinedButton.icon(
                                style: OutlinedButton.styleFrom(
                                  minimumSize: const Size(88, 38),
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 12,
                                    vertical: 8,
                                  ),
                                ),
                            onPressed: () async {
                              final feeCtrl = TextEditingController(
                                text: (r.deliveryFeeMinor / 100).toStringAsFixed(2),
                              );
                              final saved = await showDialog<int>(
                                context: context,
                                builder: (ctx) => AlertDialog(
                                  title: const Text('Set Delivery Charge'),
                                  content: Column(
                                    mainAxisSize: MainAxisSize.min,
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      const Text(
                                        'Enter the delivery fee customers pay when ordering delivery (enter 0 for Free Delivery).',
                                      ),
                                      const SizedBox(height: 12),
                                      TextField(
                                        controller: feeCtrl,
                                        keyboardType: const TextInputType.numberWithOptions(
                                          decimal: true,
                                        ),
                                        decoration: const InputDecoration(
                                          labelText: 'Delivery Fee (NLe)',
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
                                        final parsed = double.tryParse(
                                          feeCtrl.text.trim(),
                                        );
                                        if (parsed == null || parsed < 0) return;
                                        Navigator.pop(ctx, (parsed * 100).round());
                                      },
                                      child: const Text('Save Fee'),
                                    ),
                                  ],
                                ),
                              );
                              if (saved == null) return;
                              await repo.updateRestaurantSettings(
                                restaurantId: widget.restaurantId,
                                deliveryFeeMinor: saved,
                              );
                              if (mounted) {
                                setState(() {});
                                ScaffoldMessenger.of(context).showSnackBar(
                                  SnackBar(
                                    content: Text(
                                      saved <= 0
                                          ? 'Delivery set to Free (NLe 0.00)!'
                                          : 'Delivery charge updated to NLe ${(saved / 100).toStringAsFixed(2)}!',
                                    ),
                                  ),
                                );
                              }
                            },
                            icon: const Icon(Icons.edit_outlined, size: 16),
                            label: const Text('Edit'),
                          ),
                            ],
                          ),
                        ),
                        SwitchListTile(
                          contentPadding: EdgeInsets.zero,
                          activeThumbColor: ChopPayColors.primaryGreen,
                          title: const Text('Accept Dine-In & Table QR Payments'),
                          value: r.supportsDineIn,
                          onChanged: (v) async {
                            await repo.updateRestaurantSettings(
                              restaurantId: widget.restaurantId,
                              supportsDineIn: v,
                            );
                            if (mounted) setState(() {});
                          },
                        ),
                        SwitchListTile(
                          contentPadding: EdgeInsets.zero,
                          activeThumbColor: ChopPayColors.primaryGreen,
                          title: const Text('Allow Partial Table Bill Payments'),
                          value: r.allowsPartialTablePayment,
                          onChanged: (v) async {
                            await repo.updateRestaurantSettings(
                              restaurantId: widget.restaurantId,
                              allowsPartialTablePayment: v,
                            );
                            if (mounted) setState(() {});
                          },
                        ),
                      ],
                    ),
                  ),
                ],
              );
            },
          ),

          // 1b. Restaurant Promo Codes & Discount Generator
          _RestaurantPromotionsCard(restaurantId: widget.restaurantId),

          // 2. ChopPay Escrow Wallet, Held Balance & MoMo Payout Withdrawals
          Container(
            margin: const EdgeInsets.only(bottom: 16),
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: ChopPayColors.subtleSuccessGreen,
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: ChopPayColors.primaryGreen.withValues(alpha: 0.4)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('ChopPay Escrow Wallet & Payouts',
                    style: Theme.of(context).textTheme.titleMedium),
                const SizedBox(height: 8),
                FutureBuilder<Map<String, dynamic>>(
                  future: repo.getMerchantWalletAndEscrows(widget.restaurantId),
                  builder: (ctx, wSnap) {
                    if (wSnap.connectionState == ConnectionState.waiting) {
                      return const LinearProgressIndicator(
                        color: ChopPayColors.primaryGreen,
                      );
                    }
                    if (wSnap.hasError) {
                      return Text(
                        'Escrow wallet restricted: ${wSnap.error}',
                        style: Theme.of(context).textTheme.bodySmall,
                      );
                    }
                    final w = Map<String, dynamic>.from(
                      (wSnap.data?['wallet'] as Map?) ?? const {},
                    );
                    final payoutAcct = Map<String, dynamic>.from(
                      (wSnap.data?['payoutAccount'] as Map?) ?? const {},
                    );
                    final held = (w['heldEscrowMinor'] as num? ?? 0).toInt();
                    final avail = (w['availableBalanceMinor'] as num? ?? 0).toInt();
                    final paidOut = (w['totalPaidOutMinor'] as num? ?? 0).toInt();
                    final currentPhone = payoutAcct['accountNumber']?.toString();
                    final currentProv = payoutAcct['providerId']?.toString();

                    return Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Wrap(
                          spacing: 8,
                          runSpacing: 6,
                          children: [
                            ChopPayStatusBadge(
                              label: 'Held in Escrow: ${AppConstants.formatMoney(held)}',
                              isWarning: true,
                            ),
                            ChopPayStatusBadge(
                              label: 'Available: ${AppConstants.formatMoney(avail)}',
                              isPositive: true,
                            ),
                            ChopPayStatusBadge(
                              label: 'Paid Out: ${AppConstants.formatMoney(paidOut)}',
                              isPositive: false,
                            ),
                          ],
                        ),
                        const SizedBox(height: 10),
                        Text(
                          currentPhone != null
                              ? 'Payout Wallet: ${currentProv == 'm17' ? 'Orange Money (m17)' : currentProv == 'm18' ? 'AfriMoney / Africell (m18)' : 'Q Money (m13)'} • $currentPhone'
                              : 'Set your Orange Money (m17), AfriMoney (m18), or Q Money (m13) number to receive released escrow payouts.',
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                        const SizedBox(height: 10),
                        Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          children: [
                            OutlinedButton.icon(
                              icon: const Icon(Icons.account_balance_wallet_outlined, size: 16),
                              label: Text(currentPhone == null
                                  ? 'Set Payout Wallet'
                                  : 'Edit Payout Wallet'),
                              onPressed: () async {
                                String prov = currentProv ?? 'm17';
                                final phoneCtrl = TextEditingController(
                                  text: currentPhone ?? '',
                                );
                                await showDialog<void>(
                                  context: context,
                                  builder: (pCtx) => StatefulBuilder(
                                    builder: (_, setModal) => AlertDialog(
                                      title: const Text('Merchant Payout Wallet'),
                                      content: Column(
                                        mainAxisSize: MainAxisSize.min,
                                        children: [
                                          DropdownButtonFormField<String>(
                                            initialValue: prov,
                                            decoration: const InputDecoration(
                                              labelText: 'Mobile Money Provider',
                                            ),
                                            items: const [
                                              DropdownMenuItem(
                                                value: 'm17',
                                                child: Text('Orange Money SL (m17)'),
                                              ),
                                              DropdownMenuItem(
                                                value: 'm18',
                                                child: Text('AfriMoney / Africell SL (m18)'),
                                              ),
                                              DropdownMenuItem(
                                                value: 'm13',
                                                child: Text('Q Money SL (m13)'),
                                              ),
                                            ],
                                            onChanged: (v) {
                                              if (v != null) setModal(() => prov = v);
                                            },
                                          ),
                                          const SizedBox(height: 10),
                                          TextField(
                                            controller: phoneCtrl,
                                            keyboardType: TextInputType.phone,
                                            decoration: const InputDecoration(
                                              labelText: 'Sierra Leone Phone (+232) *',
                                              hintText: '+232 76 123 456',
                                            ),
                                          ),
                                        ],
                                      ),
                                      actions: [
                                        TextButton(
                                          onPressed: () => Navigator.pop(pCtx),
                                          child: const Text('Cancel'),
                                        ),
                                        ElevatedButton(
                                          onPressed: () async {
                                            try {
                                              await repo.updateMerchantPayoutAccount(
                                                restaurantId: widget.restaurantId,
                                                payoutProviderId: prov,
                                                payoutAccountNumber: phoneCtrl.text.trim(),
                                              );
                                              if (!pCtx.mounted) return;
                                              Navigator.pop(pCtx);
                                              if (mounted) setState(() {});
                                            } catch (e) {
                                              if (mounted) {
                                                ScaffoldMessenger.of(context).showSnackBar(
                                                  SnackBar(content: Text(e.toString())),
                                                );
                                              }
                                            }
                                          },
                                          child: const Text('Save'),
                                        ),
                                      ],
                                    ),
                                  ),
                                );
                              },
                            ),
                            if (avail >= 500)
                              ElevatedButton.icon(
                                icon: const Icon(Icons.payments_outlined, size: 16),
                                label: Text('Withdraw ${AppConstants.formatMoney(avail)}'),
                                onPressed: () async {
                                  try {
                                    await repo.requestMerchantPayout(
                                      restaurantId: widget.restaurantId,
                                      amountMinor: avail,
                                    );
                                    if (!mounted) return;
                                    ScaffoldMessenger.of(context).showSnackBar(
                                      const SnackBar(
                                        content: Text(
                                          'Withdrawal request submitted to ChopPay Payouts.',
                                        ),
                                      ),
                                    );
                                    setState(() {});
                                  } catch (e) {
                                    if (!mounted) return;
                                    ScaffoldMessenger.of(context).showSnackBar(
                                      SnackBar(content: Text(e.toString())),
                                    );
                                  }
                                },
                              ),
                          ],
                        ),
                      ],
                    );
                  },
                ),
              ],
            ),
          ),

          // 3. Permission-Gated Centralized Transaction Ledger, Reconciliation & Refunds
          Container(
            margin: const EdgeInsets.only(bottom: 16),
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: ChopPayColors.white,
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: ChopPayColors.border),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Financial Ledger & Reconciliation',
                    style: Theme.of(context).textTheme.titleMedium),
                const SizedBox(height: 8),
                FutureBuilder<Map<String, dynamic>>(
                  future: repo.getRestaurantLedger(widget.restaurantId),
                  builder: (ctx, snap) {
                    if (snap.connectionState == ConnectionState.waiting) {
                      return const LinearProgressIndicator(
                        color: ChopPayColors.primaryGreen,
                      );
                    }
                    if (snap.hasError) {
                      return Text(
                        'Financial records restricted or unavailable: ${snap.error}',
                        style: Theme.of(context).textTheme.bodySmall,
                      );
                    }
                    final summary = Map<String, dynamic>.from(
                      (snap.data?['summary'] as Map?) ?? const {},
                    );
                    final txns = (snap.data?['transactions'] as List? ?? [])
                        .map((e) => Map<String, dynamic>.from(e as Map))
                        .toList();

                    return Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Wrap(
                          spacing: 8,
                          runSpacing: 6,
                          children: [
                            ChopPayStatusBadge(
                              label:
                                  'Net Settled: ${AppConstants.formatMoney((summary['netSettledMinor'] as num? ?? 0).toInt())}',
                            ),
                            ChopPayStatusBadge(
                              label:
                                  'Refunded: ${AppConstants.formatMoney((summary['totalRefundedMinor'] as num? ?? 0).toInt())}',
                              isPositive: false,
                            ),
                            ChopPayStatusBadge(
                              label:
                                  'Pending: ${AppConstants.formatMoney((summary['pendingMinor'] as num? ?? 0).toInt())}',
                              isWarning: true,
                            ),
                          ],
                        ),
                        const SizedBox(height: 10),
                        if (txns.isEmpty)
                          Text(
                            'No ledger transactions recorded yet.',
                            style: Theme.of(context).textTheme.bodySmall,
                          )
                        else
                          ...txns.take(8).map((t) {
                            final status = (t['status'] ?? '').toString();
                            final amount =
                                (t['amountPaidMinor'] as num? ??
                                        t['originalAmountMinor'] as num? ??
                                        0)
                                    .toInt();
                            final refunded =
                                (t['refundedAmountMinor'] as num? ?? 0).toInt();
                            final refundable = amount - refunded;
                            final canRefund = (status == 'succeeded' ||
                                    status == 'partially_refunded') &&
                                refundable > 0;
                            return ListTile(
                              dense: true,
                              contentPadding: EdgeInsets.zero,
                              title: Text(
                                '${t['transactionCode']} • ${AppConstants.formatMoney(amount)}',
                                style: Theme.of(context).textTheme.titleSmall,
                              ),
                              subtitle: Text(
                                '${t['paymentMethod']} • ${t['paymentReference']}${t['isSimulated'] == true ? ' [SIM]' : ''}',
                              ),
                              trailing: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  IconButton(
                                    tooltip: 'Add Reconciliation Note',
                                    icon: const Icon(Icons.note_add_outlined, size: 18),
                                    onPressed: () async {
                                      final noteCtrl = TextEditingController();
                                      final ok = await showDialog<bool>(
                                        context: context,
                                        builder: (nCtx) => AlertDialog(
                                          title: const Text('Reconciliation Audit Note'),
                                          content: TextField(
                                            controller: noteCtrl,
                                            maxLines: 2,
                                            decoration: const InputDecoration(
                                              labelText: 'Immutable Audit Note *',
                                            ),
                                          ),
                                          actions: [
                                            TextButton(
                                              onPressed: () =>
                                                  Navigator.pop(nCtx, false),
                                              child: const Text('Cancel'),
                                            ),
                                            ElevatedButton(
                                              onPressed: () =>
                                                  Navigator.pop(nCtx, true),
                                              child: const Text('Save Note'),
                                            ),
                                          ],
                                        ),
                                      );
                                      if (ok == true &&
                                          noteCtrl.text.trim().length >= 4) {
                                        await repo.addReconciliationNote(
                                          transactionId: t['_id'].toString(),
                                          reason: noteCtrl.text.trim(),
                                        );
                                        if (mounted) {
                                          ScaffoldMessenger.of(context).showSnackBar(
                                            const SnackBar(
                                              content: Text(
                                                'Reconciliation note recorded',
                                              ),
                                            ),
                                          );
                                          setState(() {});
                                        }
                                      }
                                    },
                                  ),
                                  if (canRefund)
                                    TextButton(
                                      onPressed: () async {
                                        final reasonCtrl = TextEditingController();
                                        final ok = await showDialog<bool>(
                                          context: context,
                                          builder: (dCtx) => AlertDialog(
                                            title: const Text('Issue Full Refund'),
                                            content: Column(
                                              mainAxisSize: MainAxisSize.min,
                                              children: [
                                                Text(
                                                  'Refund ${AppConstants.formatMoney(refundable)} for ${t['paymentReference']}?',
                                                ),
                                                const SizedBox(height: 10),
                                                TextField(
                                                  controller: reasonCtrl,
                                                  decoration: const InputDecoration(
                                                    labelText: 'Audit Reason *',
                                                  ),
                                                ),
                                              ],
                                            ),
                                            actions: [
                                              TextButton(
                                                onPressed: () =>
                                                    Navigator.pop(dCtx, false),
                                                child: const Text('Cancel'),
                                              ),
                                              ElevatedButton(
                                                onPressed: () =>
                                                    Navigator.pop(dCtx, true),
                                                child: const Text('Confirm Refund'),
                                              ),
                                            ],
                                          ),
                                        );
                                        if (ok == true &&
                                            reasonCtrl.text.trim().length >= 4) {
                                          await repo.issueRefund(
                                            paymentId: t['paymentId'].toString(),
                                            refundAmountMinor: refundable,
                                            reason: reasonCtrl.text.trim(),
                                          );
                                          if (mounted) setState(() {});
                                        }
                                      },
                                      child: const Text('Refund'),
                                    )
                                  else
                                    ChopPayStatusBadge(
                                      label: status.toUpperCase(),
                                      isPositive: status == 'succeeded',
                                      isError: status == 'failed' ||
                                          status == 'cancelled' ||
                                          status == 'expired',
                                    ),
                                ],
                              ),
                            );
                          }),
                      ],
                    );
                  },
                ),
              ],
            ),
          ),

          // 3. Invite Restaurant Staff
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
                Text('Invite Restaurant Staff',
                    style: Theme.of(context).textTheme.titleMedium),
                const SizedBox(height: 6),
                Text(
                  'Assign granular roles (Manager, Cashier, Order Manager, Kitchen). Sensitive financials stay protected unless granted.',
                  style: Theme.of(context).textTheme.bodySmall,
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: _emailCtrl,
                  decoration: const InputDecoration(
                    labelText: 'Employee Google Email',
                    prefixIcon: Icon(Icons.email_outlined),
                  ),
                ),
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  initialValue: _selectedRole,
                  decoration: const InputDecoration(labelText: 'Staff Role'),
                  items: const [
                    DropdownMenuItem(value: 'manager', child: Text('Manager')),
                    DropdownMenuItem(value: 'cashier', child: Text('Cashier')),
                    DropdownMenuItem(
                        value: 'order_manager', child: Text('Order Manager')),
                    DropdownMenuItem(value: 'kitchen', child: Text('Kitchen Staff')),
                  ],
                  onChanged: (v) {
                    if (v != null) setState(() => _selectedRole = v);
                  },
                ),
                const SizedBox(height: 12),
                ElevatedButton(
                  onPressed: () async {
                    if (_emailCtrl.text.trim().isEmpty) return;
                    try {
                      await repo.inviteEmployee(
                        restaurantId: widget.restaurantId,
                        inviteeEmail: _emailCtrl.text.trim(),
                        role: _selectedRole,
                      );
                      _emailCtrl.clear();
                      if (!context.mounted) return;
                      ScaffoldMessenger.of(context).showSnackBar(
                        const SnackBar(content: Text('Staff invitation created')),
                      );
                    } catch (e) {
                      if (!context.mounted) return;
                      ScaffoldMessenger.of(context)
                          .showSnackBar(SnackBar(content: Text(e.toString())));
                    }
                  },
                  child: const Text('Send Staff Invitation'),
                ),
                const Divider(height: 24),
                Text('Active Team & Pending Invites',
                    style: Theme.of(context).textTheme.titleSmall),
                const SizedBox(height: 8),
                FutureBuilder<Map<String, dynamic>>(
                  future: repo.listRestaurantStaff(widget.restaurantId),
                  builder: (ctx, staffSnap) {
                    if (staffSnap.connectionState == ConnectionState.waiting) {
                      return const LinearProgressIndicator(
                        color: ChopPayColors.primaryGreen,
                      );
                    }
                    if (staffSnap.hasError) {
                      return Text(
                        'Staff management restricted: ${staffSnap.error}',
                        style: Theme.of(context).textTheme.bodySmall,
                      );
                    }
                    final staffList = (staffSnap.data?['staff'] as List? ?? [])
                        .map((e) => Map<String, dynamic>.from(e as Map))
                        .toList();
                    final pendingInvites =
                        (staffSnap.data?['pendingInvitations'] as List? ?? [])
                            .map((e) => Map<String, dynamic>.from(e as Map))
                            .toList();
                    if (staffList.isEmpty && pendingInvites.isEmpty) {
                      return Text(
                        'No team members added yet.',
                        style: Theme.of(context).textTheme.bodySmall,
                      );
                    }
                    return Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        ...staffList.map((s) {
                          final perms = Map<String, bool>.from(
                            (s['permissions'] as Map? ?? const {}).map(
                              (k, v) => MapEntry(k.toString(), v == true),
                            ),
                          );
                          return ListTile(
                            dense: true,
                            contentPadding: EdgeInsets.zero,
                            title: Text(
                              '${s['fullName'] ?? 'Staff'} (${s['role']})',
                              style: Theme.of(context).textTheme.titleSmall,
                            ),
                            subtitle: Text(
                              '${s['email'] ?? ''} • Financials: ${perms['canViewFinancials'] == true ? 'Yes' : 'No'}',
                            ),
                            trailing: IconButton(
                              tooltip: 'Toggle Financial Permission',
                              icon: const Icon(Icons.tune_rounded, size: 18),
                              onPressed: () async {
                                final updatedPerms = {
                                  'canManageMenu': perms['canManageMenu'] == true,
                                  'canManageOrders': perms['canManageOrders'] == true,
                                  'canManageTables': perms['canManageTables'] == true,
                                  'canViewFinancials':
                                      !(perms['canViewFinancials'] == true),
                                  'canManageStaff': perms['canManageStaff'] == true,
                                  'canEditRestaurantSettings':
                                      perms['canEditRestaurantSettings'] == true,
                                };
                                await repo.updateStaffPermissions(
                                  restaurantId: widget.restaurantId,
                                  staffId: s['_id'].toString(),
                                  role: (s['role'] ?? 'cashier').toString(),
                                  permissions: updatedPerms,
                                  isActive: s['isActive'] != false,
                                );
                                if (mounted) setState(() {});
                              },
                            ),
                          );
                        }),
                        ...pendingInvites.map(
                          (inv) => ListTile(
                            dense: true,
                            contentPadding: EdgeInsets.zero,
                            title: Text(
                              'Pending: ${inv['inviteeEmail'] ?? ''}',
                              style: Theme.of(context).textTheme.bodySmall,
                            ),
                            subtitle: Text('Role: ${inv['role'] ?? ''}'),
                            trailing: const ChopPayStatusBadge(
                              label: 'INVITED',
                              isWarning: true,
                            ),
                          ),
                        ),
                      ],
                    );
                  },
                ),
              ],
            ),
          ),
          const SizedBox(height: 16),
          OutlinedButton.icon(
            onPressed: () => context.go('/customer'),
            icon: const Icon(Icons.person_outline_rounded),
            label: const Text('Switch to Customer App'),
          ),
          const SizedBox(height: 10),
          OutlinedButton.icon(
            onPressed: () async {
              await ref.read(authControllerProvider.notifier).signOut();
              if (context.mounted) context.go('/welcome');
            },
            icon: const Icon(Icons.logout_rounded, color: ChopPayColors.error),
            label: const Text(
              'Sign Out',
              style: TextStyle(color: ChopPayColors.error),
            ),
          ),
        ],
      ),
    );
  }
}

class _KpiCard extends StatelessWidget {
  const _KpiCard({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: ChopPayColors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: ChopPayColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Text(label, style: Theme.of(context).textTheme.bodySmall),
          const SizedBox(height: 6),
          Text(
            value,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(
              fontSize: 18,
              fontWeight: FontWeight.w800,
              color: ChopPayColors.darkGreen,
            ),
          ),
        ],
      ),
    );
  }
}


class _RestaurantPromotionsCard extends ConsumerStatefulWidget {
  const _RestaurantPromotionsCard({required this.restaurantId});
  final String restaurantId;

  @override
  ConsumerState<_RestaurantPromotionsCard> createState() =>
      _RestaurantPromotionsCardState();
}

class _RestaurantPromotionsCardState
    extends ConsumerState<_RestaurantPromotionsCard> {
  Future<void> _openCreatePromoDialog() async {
    final codeCtrl = TextEditingController();
    final titleCtrl = TextEditingController(text: 'Customer Discount');
    final valueCtrl = TextEditingController(text: '10');
    final minOrderCtrl = TextEditingController(text: '0');
    final daysCtrl = TextEditingController(text: '30');
    String discountType = 'percentage';

    final created = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) => AlertDialog(
          title: const Text('Create Promo Code'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: codeCtrl,
                  textCapitalization: TextCapitalization.characters,
                  decoration: InputDecoration(
                    labelText: 'Promo Code * (e.g. LUNCH15)',
                    suffixIcon: IconButton(
                      tooltip: 'Auto-generate code',
                      icon: const Icon(Icons.auto_awesome_outlined),
                      onPressed: () {
                        final suffix =
                            (DateTime.now().millisecondsSinceEpoch % 9000 + 1000)
                                .toString();
                        codeCtrl.text = 'CHOP$suffix';
                      },
                    ),
                  ),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: titleCtrl,
                  decoration: const InputDecoration(
                    labelText: 'Offer Title (e.g. Weekend 15% Off)',
                  ),
                ),
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  initialValue: discountType,
                  decoration: const InputDecoration(labelText: 'Discount Type'),
                  items: const [
                    DropdownMenuItem(
                      value: 'percentage',
                      child: Text('Percentage Off (%)'),
                    ),
                    DropdownMenuItem(
                      value: 'fixed_minor',
                      child: Text('Fixed Leone Off (NLe)'),
                    ),
                  ],
                  onChanged: (v) {
                    if (v != null) setDialogState(() => discountType = v);
                  },
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: valueCtrl,
                  keyboardType: const TextInputType.numberWithOptions(
                    decimal: true,
                  ),
                  decoration: InputDecoration(
                    labelText: discountType == 'percentage'
                        ? 'Discount Percentage (1 - 80%)'
                        : 'Discount Amount (NLe)',
                  ),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: minOrderCtrl,
                  keyboardType: const TextInputType.numberWithOptions(
                    decimal: true,
                  ),
                  decoration: const InputDecoration(
                    labelText: 'Minimum Order (NLe, 0 = none)',
                  ),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: daysCtrl,
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(
                    labelText: 'Valid For (Days)',
                  ),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('Cancel'),
            ),
            ElevatedButton(
              onPressed: () async {
                final code = codeCtrl.text.trim().toUpperCase();
                final rawVal = double.tryParse(valueCtrl.text.trim()) ?? 0;
                final rawMin = double.tryParse(minOrderCtrl.text.trim()) ?? 0;
                final days = int.tryParse(daysCtrl.text.trim()) ?? 30;
                if (code.length < 3 || rawVal <= 0) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    const SnackBar(
                      content: Text(
                        'Enter a 3+ character promo code and a valid discount.',
                      ),
                    ),
                  );
                  return;
                }
                try {
                  await ref
                      .read(chopPayRepositoryProvider)
                      .createRestaurantPromotion(
                        restaurantId: widget.restaurantId,
                        title: titleCtrl.text.trim(),
                        promoCode: code,
                        discountType: discountType,
                        discountValue: discountType == 'percentage'
                            ? rawVal.round()
                            : (rawVal * 100).round(),
                        minimumOrderMinor: (rawMin * 100).round(),
                        validDays: days,
                      );
                  if (ctx.mounted) Navigator.pop(ctx, true);
                } catch (e) {
                  if (mounted) {
                    ScaffoldMessenger.of(context).showSnackBar(
                      SnackBar(content: Text(e.toString())),
                    );
                  }
                }
              },
              child: const Text('Create Code'),
            ),
          ],
        ),
      ),
    );
    if (created == true && mounted) {
      setState(() {});
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Promo code created and active!')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final repo = ref.read(chopPayRepositoryProvider);
    return Container(
      margin: const EdgeInsets.only(bottom: 16),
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
            children: [
              const Icon(Icons.local_offer_outlined,
                  color: ChopPayColors.primaryGreen),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  'Promo Codes & Discounts',
                  style: Theme.of(context).textTheme.titleMedium,
                ),
              ),
              FilledButton.icon(
                style: FilledButton.styleFrom(
                  minimumSize: const Size(104, 38),
                  padding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 8,
                  ),
                ),
                onPressed: _openCreatePromoDialog,
                icon: const Icon(Icons.add, size: 16),
                label: const Text('New Code'),
              ),
            ],
          ),
          const SizedBox(height: 6),
          Text(
            'Generate discount codes your customers can enter during checkout.',
            style: Theme.of(context).textTheme.bodySmall,
          ),
          const SizedBox(height: 10),
          FutureBuilder<List<Map<String, dynamic>>>(
            future: repo.listRestaurantPromotions(widget.restaurantId),
            builder: (context, snap) {
              if (!snap.hasData) {
                return const Padding(
                  padding: EdgeInsets.symmetric(vertical: 8),
                  child: LinearProgressIndicator(),
                );
              }
              final promos = snap.data!;
              if (promos.isEmpty) {
                return const Text(
                  'No promo codes yet. Tap "New Code" to generate one.',
                  style: TextStyle(color: ChopPayColors.textSecondary),
                );
              }
              return Column(
                children: promos.map((p) {
                  final id = p['_id']?.toString() ?? '';
                  final code = p['promoCode']?.toString() ?? '';
                  final type = p['discountType']?.toString() ?? 'percentage';
                  final val = (p['discountValue'] as num?)?.toInt() ?? 0;
                  final active = p['isActive'] == true;
                  final used = (p['redemptionCount'] as num?)?.toInt() ?? 0;
                  final summary = type == 'percentage'
                      ? '$val% OFF'
                      : 'NLe ${(val / 100).toStringAsFixed(2)} OFF';
                  return SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    activeThumbColor: ChopPayColors.primaryGreen,
                    title: Text(
                      '$code — $summary',
                      style: const TextStyle(fontWeight: FontWeight.w700),
                    ),
                    subtitle: Text(
                      '${p['title'] ?? ''} • Used $used time(s)',
                    ),
                    value: active,
                    onChanged: (next) async {
                      await repo.toggleRestaurantPromotion(
                        restaurantId: widget.restaurantId,
                        promotionId: id,
                        isActive: next,
                      );
                      if (mounted) setState(() {});
                    },
                  );
                }).toList(),
              );
            },
          ),
        ],
      ),
    );
  }
}
