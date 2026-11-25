import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:qr_flutter/qr_flutter.dart';
import '../../../core/constants/app_constants.dart';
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
      appBar: AppBar(title: const Text('Incoming & Active Orders')),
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
                      '${o.orderType.replaceAll('_', ' ').toUpperCase()} • ${AppConstants.formatMoney(o.totalAmountMinor)} (${o.paymentStatus})',
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                    const SizedBox(height: 10),
                    Wrap(
                      spacing: 8,
                      runSpacing: 6,
                      children: [
                        if (o.status == 'pending') ...[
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
                            o.status == 'ready_for_collection')
                          ElevatedButton(
                            style: ElevatedButton.styleFrom(minimumSize: const Size(110, 36)),
                            onPressed: () => _transition(o.id, 'completed'),
                            child: const Text('Complete'),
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

class _RestaurantMenuTab extends ConsumerStatefulWidget {
  const _RestaurantMenuTab({required this.restaurantId});
  final String restaurantId;

  @override
  ConsumerState<_RestaurantMenuTab> createState() => _RestaurantMenuTabState();
}

class _RestaurantMenuTabState extends ConsumerState<_RestaurantMenuTab> {
  Future<void> _openAddMealDialog() async {
    final nameCtrl = TextEditingController();
    final descCtrl = TextEditingController();
    final priceCtrl = TextEditingController();
    String category = 'Rice & Local';

    await showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Add Menu Meal'),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: nameCtrl,
                decoration: const InputDecoration(labelText: 'Meal Name *'),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: descCtrl,
                decoration: const InputDecoration(labelText: 'Description *'),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: priceCtrl,
                keyboardType: const TextInputType.numberWithOptions(decimal: true),
                decoration: const InputDecoration(
                  labelText: 'Price (NLe) *',
                  prefixText: 'NLe ',
                ),
              ),
            ],
          ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
          ElevatedButton(
            onPressed: () async {
              final priceVal = double.tryParse(priceCtrl.text.trim());
              if (nameCtrl.text.trim().isEmpty || priceVal == null || priceVal <= 0) {
                return;
              }
              await ref.read(chopPayRepositoryProvider).upsertFoodItem(
                    restaurantId: widget.restaurantId,
                    categoryName: category,
                    name: nameCtrl.text.trim(),
                    description: descCtrl.text.trim(),
                    priceMinor: (priceVal * 100).round(),
                    isAvailable: true,
                    isSoldOut: false,
                  );
              if (!ctx.mounted) return;
              Navigator.pop(ctx);
              if (mounted) setState(() {});
            },
            child: const Text('Save Meal'),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final repo = ref.watch(chopPayRepositoryProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('Menu Management')),
      floatingActionButton: FloatingActionButton.extended(
        backgroundColor: ChopPayColors.primaryGreen,
        foregroundColor: ChopPayColors.white,
        onPressed: _openAddMealDialog,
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
              onAction: _openAddMealDialog,
            );
          }

          return ListView.separated(
            padding: const EdgeInsets.all(16),
            itemCount: meals.length,
            separatorBuilder: (_, __) => const SizedBox(height: 10),
            itemBuilder: (_, i) {
              final m = meals[i];
              return ListTile(
                tileColor: ChopPayColors.white,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(14),
                  side: const BorderSide(color: ChopPayColors.border),
                ),
                title: Text(m.name, style: Theme.of(context).textTheme.titleSmall),
                subtitle: Text(
                  '${m.categoryName} • ${AppConstants.formatMoney(m.priceMinor)}',
                ),
                trailing: Switch(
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
                      isAvailable: available,
                      isSoldOut: !available,
                    );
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

  @override
  Widget build(BuildContext context) {
    final repo = ref.watch(chopPayRepositoryProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('Tables & QR Codes')),
      floatingActionButton: FloatingActionButton.extended(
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
              return ListTile(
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
                subtitle: Text(
                  t.activeSession == null
                      ? 'No active session'
                      : 'Outstanding: ${AppConstants.formatMoney(bill)} (${t.activeSession!.status})',
                ),
                trailing: IconButton(
                  icon: const Icon(Icons.qr_code_rounded,
                      color: ChopPayColors.primaryGreen),
                  onPressed: () => _showQrDialog(t),
                ),
              );
            },
          );
        },
      ),
    );
  }
}

class _RestaurantSettingsTab extends ConsumerWidget {
  const _RestaurantSettingsTab({required this.restaurantId});
  final String restaurantId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final emailCtrl = TextEditingController();
    String selectedRole = 'cashier';

    return Scaffold(
      appBar: AppBar(title: const Text('Restaurant Staff & Settings')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: ChopPayColors.white,
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: ChopPayColors.border),
            ),
            child: StatefulBuilder(
              builder: (ctx, setLocal) => Column(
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
                    controller: emailCtrl,
                    decoration: const InputDecoration(
                      labelText: 'Employee Google Email',
                      prefixIcon: Icon(Icons.email_outlined),
                    ),
                  ),
                  const SizedBox(height: 10),
                  DropdownButtonFormField<String>(
                    initialValue: selectedRole,
                    decoration: const InputDecoration(labelText: 'Staff Role'),
                    items: const [
                      DropdownMenuItem(value: 'manager', child: Text('Manager')),
                      DropdownMenuItem(value: 'cashier', child: Text('Cashier')),
                      DropdownMenuItem(
                          value: 'order_manager', child: Text('Order Manager')),
                      DropdownMenuItem(value: 'kitchen', child: Text('Kitchen Staff')),
                    ],
                    onChanged: (v) {
                      if (v != null) setLocal(() => selectedRole = v);
                    },
                  ),
                  const SizedBox(height: 12),
                  ElevatedButton(
                    onPressed: () async {
                      if (emailCtrl.text.trim().isEmpty) return;
                      try {
                        await ref.read(chopPayRepositoryProvider).inviteEmployee(
                              restaurantId: restaurantId,
                              inviteeEmail: emailCtrl.text.trim(),
                              role: selectedRole,
                            );
                        emailCtrl.clear();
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
                ],
              ),
            ),
          ),
          const SizedBox(height: 16),
          OutlinedButton.icon(
            onPressed: () => context.go('/customer'),
            icon: const Icon(Icons.person_outline_rounded),
            label: const Text('Switch to Customer App'),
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
