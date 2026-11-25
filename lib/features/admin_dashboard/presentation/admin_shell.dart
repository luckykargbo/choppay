import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/constants/app_constants.dart';
import '../../../core/theme/choppay_colors.dart';
import '../../../core/widgets/choppay_states.dart';
import '../../../data/models/choppay_models.dart';
import '../../../data/repositories/choppay_repository.dart';

/// Section 8 & Section 15 — Administrator Dashboard Shell
/// Protected BOTH by router role guard AND strict backend `requireAdmin` enforcement.
/// All 5 tabs are live-wired to Convex admin queries & mutations (zero placeholder screens).
class AdminShell extends ConsumerStatefulWidget {
  const AdminShell({super.key});

  @override
  ConsumerState<AdminShell> createState() => _AdminShellState();
}

class _AdminShellState extends ConsumerState<AdminShell> {
  int _index = 0;

  @override
  Widget build(BuildContext context) {
    const tabs = [
      _AdminOverviewTab(),
      _AdminRestaurantsTab(),
      _AdminUsersTab(),
      _AdminTransactionsTab(),
      _AdminGovernanceTab(),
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
            icon: Icon(Icons.analytics_outlined),
            selectedIcon: Icon(Icons.analytics_rounded, color: ChopPayColors.primaryGreen),
            label: 'Overview',
          ),
          NavigationDestination(
            icon: Icon(Icons.storefront_outlined),
            selectedIcon: Icon(Icons.storefront_rounded, color: ChopPayColors.primaryGreen),
            label: 'Restaurants',
          ),
          NavigationDestination(
            icon: Icon(Icons.people_outline_rounded),
            selectedIcon: Icon(Icons.people_rounded, color: ChopPayColors.primaryGreen),
            label: 'Customers',
          ),
          NavigationDestination(
            icon: Icon(Icons.payments_outlined),
            selectedIcon: Icon(Icons.payments_rounded, color: ChopPayColors.primaryGreen),
            label: 'Payments',
          ),
          NavigationDestination(
            icon: Icon(Icons.shield_outlined),
            selectedIcon: Icon(Icons.shield_rounded, color: ChopPayColors.primaryGreen),
            label: 'Audit',
          ),
        ],
      ),
    );
  }
}

class _AdminOverviewTab extends ConsumerStatefulWidget {
  const _AdminOverviewTab();

  @override
  ConsumerState<_AdminOverviewTab> createState() => _AdminOverviewTabState();
}

class _AdminOverviewTabState extends ConsumerState<_AdminOverviewTab> {
  @override
  Widget build(BuildContext context) {
    final repo = ref.watch(chopPayRepositoryProvider);
    return Scaffold(
      appBar: AppBar(
        title: const Text('ChopPay Admin Overview'),
        actions: [
          IconButton(
            tooltip: 'Customer View',
            icon: const Icon(Icons.home_outlined),
            onPressed: () => context.go('/customer'),
          ),
        ],
      ),
      body: FutureBuilder<Map<String, dynamic>>(
        future: repo.getAdminOverview(),
        builder: (ctx, snap) {
          if (snap.connectionState == ConnectionState.waiting) {
            return const ChopPayLoadingView(message: 'Loading platform telemetry...');
          }
          if (snap.hasError || !snap.hasData) {
            return ChopPayErrorState(
              message: snap.error?.toString() ?? 'Administrator privileges required.',
              onRetry: () => setState(() {}),
            );
          }
          final d = snap.data!;
          return RefreshIndicator(
            color: ChopPayColors.primaryGreen,
            onRefresh: () async => setState(() {}),
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                GridView.count(
                  crossAxisCount: 2,
                  shrinkWrap: true,
                  physics: const NeverScrollableScrollPhysics(),
                  mainAxisSpacing: 12,
                  crossAxisSpacing: 12,
                  childAspectRatio: 1.5,
                  children: [
                    _AdminMetric('Customers', '${d['totalCustomers'] ?? 0}'),
                    _AdminMetric('Pending Approvals', '${d['pendingRestaurants'] ?? 0}'),
                    _AdminMetric('Approved Restaurants', '${d['approvedRestaurants'] ?? 0}'),
                    _AdminMetric('Total Orders', '${d['totalOrders'] ?? 0}'),
                    _AdminMetric(
                      'Gross Volume',
                      AppConstants.formatMoney(
                        (d['totalGrossVolumeMinor'] as num? ?? 0).toInt(),
                      ),
                    ),
                    _AdminMetric('Payment Failures', '${d['failedTransactions'] ?? 0}'),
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

class _AdminRestaurantsTab extends ConsumerStatefulWidget {
  const _AdminRestaurantsTab();

  @override
  ConsumerState<_AdminRestaurantsTab> createState() => _AdminRestaurantsTabState();
}

class _AdminRestaurantsTabState extends ConsumerState<_AdminRestaurantsTab> {
  Future<void> _decide(String restaurantId, String decision) async {
    await ref.read(chopPayRepositoryProvider).reviewRestaurantVerification(
          restaurantId: restaurantId,
          decision: decision,
        );
    if (mounted) setState(() {});
  }

  @override
  Widget build(BuildContext context) {
    final repo = ref.watch(chopPayRepositoryProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('Restaurant Verification')),
      body: FutureBuilder<List<RestaurantModel>>(
        future: repo.listAllRestaurantsForAdmin(),
        builder: (ctx, snap) {
          if (snap.connectionState == ConnectionState.waiting) {
            return const ChopPayLoadingView(message: 'Loading restaurants...');
          }
          if (snap.hasError) {
            return ChopPayErrorState(
              message: snap.error.toString(),
              onRetry: () => setState(() {}),
            );
          }
          final list = snap.data ?? [];
          if (list.isEmpty) {
            return const ChopPayEmptyState(
              icon: Icons.storefront_outlined,
              title: 'No restaurant applications',
              subtitle: 'New restaurant registrations will appear here for verification.',
            );
          }
          return ListView.separated(
            padding: const EdgeInsets.all(16),
            itemCount: list.length,
            separatorBuilder: (_, __) => const SizedBox(height: 12),
            itemBuilder: (_, i) {
              final r = list[i];
              return Container(
                padding: const EdgeInsets.all(14),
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
                          child: Text(r.name, style: Theme.of(context).textTheme.titleSmall),
                        ),
                        ChopPayStatusBadge(
                          label: r.verificationStatus.toUpperCase(),
                          isPositive: r.isApproved,
                          isWarning: r.verificationStatus == 'pending',
                          isError: r.verificationStatus == 'rejected' ||
                              r.verificationStatus == 'suspended',
                        ),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Text('${r.cuisineLabel} • ${r.address}, ${r.city}',
                        style: Theme.of(context).textTheme.bodySmall),
                    const SizedBox(height: 10),
                    Wrap(
                      spacing: 8,
                      children: [
                        if (!r.isApproved)
                          ElevatedButton(
                            style: ElevatedButton.styleFrom(minimumSize: const Size(90, 36)),
                            onPressed: () => _decide(r.id, 'approved'),
                            child: const Text('Approve'),
                          ),
                        if (r.verificationStatus == 'pending')
                          OutlinedButton(
                            style: OutlinedButton.styleFrom(minimumSize: const Size(90, 36)),
                            onPressed: () => _decide(r.id, 'rejected'),
                            child: const Text('Reject'),
                          ),
                        if (r.verificationStatus != 'suspended')
                          OutlinedButton(
                            style: OutlinedButton.styleFrom(minimumSize: const Size(90, 36)),
                            onPressed: () => _decide(r.id, 'suspended'),
                            child: const Text('Suspend'),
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

class _AdminUsersTab extends ConsumerStatefulWidget {
  const _AdminUsersTab();

  @override
  ConsumerState<_AdminUsersTab> createState() => _AdminUsersTabState();
}

class _AdminUsersTabState extends ConsumerState<_AdminUsersTab> {
  @override
  Widget build(BuildContext context) {
    final repo = ref.watch(chopPayRepositoryProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('Customers & Accounts')),
      body: FutureBuilder<List<UserProfile>>(
        future: repo.listAllUsersForAdmin(),
        builder: (ctx, snap) {
          if (snap.connectionState == ConnectionState.waiting) {
            return const ChopPayLoadingView(message: 'Loading user directory...');
          }
          if (snap.hasError) {
            return ChopPayErrorState(
              message: snap.error.toString(),
              onRetry: () => setState(() {}),
            );
          }
          final users = snap.data ?? [];
          if (users.isEmpty) {
            return const ChopPayEmptyState(
              icon: Icons.people_outline_rounded,
              title: 'No registered users yet',
              subtitle: 'Users authenticated via Google OAuth appear here.',
            );
          }
          return ListView.separated(
            padding: const EdgeInsets.all(16),
            itemCount: users.length,
            separatorBuilder: (_, __) => const SizedBox(height: 10),
            itemBuilder: (_, i) {
              final u = users[i];
              final isSuspended = u.status == 'suspended';
              return ListTile(
                tileColor: ChopPayColors.white,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(14),
                  side: const BorderSide(color: ChopPayColors.border),
                ),
                title: Text(u.fullName, style: Theme.of(context).textTheme.titleSmall),
                subtitle: Text('${u.email} • ${u.accountType.toWire()}'),
                trailing: u.accountType == AccountType.admin
                    ? const ChopPayStatusBadge(label: 'ADMIN')
                    : TextButton(
                        onPressed: () async {
                          await repo.updateUserStatusByAdmin(
                            profileId: u.id,
                            status: isSuspended ? 'active' : 'suspended',
                          );
                          if (mounted) setState(() {});
                        },
                        child: Text(isSuspended ? 'Restore' : 'Suspend'),
                      ),
              );
            },
          );
        },
      ),
    );
  }
}

class _AdminTransactionsTab extends ConsumerStatefulWidget {
  const _AdminTransactionsTab();

  @override
  ConsumerState<_AdminTransactionsTab> createState() => _AdminTransactionsTabState();
}

class _AdminTransactionsTabState extends ConsumerState<_AdminTransactionsTab> {
  String _filter = 'all';

  @override
  Widget build(BuildContext context) {
    final repo = ref.watch(chopPayRepositoryProvider);
    return Scaffold(
      appBar: AppBar(
        title: const Text('Transactions & Failures'),
        actions: [
          PopupMenuButton<String>(
            icon: const Icon(Icons.filter_list_rounded),
            onSelected: (v) => setState(() => _filter = v),
            itemBuilder: (_) => const [
              PopupMenuItem(value: 'all', child: Text('All Payments')),
              PopupMenuItem(value: 'succeeded', child: Text('Succeeded')),
              PopupMenuItem(value: 'failed', child: Text('Failed')),
              PopupMenuItem(value: 'pending', child: Text('Pending')),
            ],
          ),
        ],
      ),
      body: FutureBuilder<List<PaymentRecordModel>>(
        future: repo.listAllTransactionsForAdmin(statusFilter: _filter),
        builder: (ctx, snap) {
          if (snap.connectionState == ConnectionState.waiting) {
            return const ChopPayLoadingView(message: 'Loading transactions...');
          }
          if (snap.hasError) {
            return ChopPayErrorState(
              message: snap.error.toString(),
              onRetry: () => setState(() {}),
            );
          }
          final txns = snap.data ?? [];
          if (txns.isEmpty) {
            return const ChopPayEmptyState(
              icon: Icons.payments_outlined,
              title: 'No matching transactions',
              subtitle: 'Verified Monime and Development Simulator records appear here.',
            );
          }
          return ListView.separated(
            padding: const EdgeInsets.all(16),
            itemCount: txns.length,
            separatorBuilder: (_, __) => const SizedBox(height: 10),
            itemBuilder: (_, i) {
              final p = txns[i];
              return ListTile(
                tileColor: ChopPayColors.white,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(14),
                  side: const BorderSide(color: ChopPayColors.border),
                ),
                title: Text(
                  '${p.transactionReference} • ${AppConstants.formatMoney(p.amountMinor)}',
                  style: Theme.of(context).textTheme.titleSmall,
                ),
                subtitle: Text(
                  '${p.paymentMethodLabel}${p.failureReason != null ? ' — ${p.failureReason}' : ''}',
                ),
                trailing: ChopPayStatusBadge(
                  label: p.status.toUpperCase(),
                  isPositive: p.status == 'succeeded',
                  isWarning: p.status == 'pending' || p.status == 'processing',
                  isError: p.status == 'failed' || p.status == 'cancelled',
                ),
              );
            },
          );
        },
      ),
    );
  }
}

class _AdminGovernanceTab extends ConsumerStatefulWidget {
  const _AdminGovernanceTab();

  @override
  ConsumerState<_AdminGovernanceTab> createState() => _AdminGovernanceTabState();
}

class _AdminGovernanceTabState extends ConsumerState<_AdminGovernanceTab> {
  Future<void> _addCategory() async {
    final nameCtrl = TextEditingController();
    await showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Add System Category'),
        content: TextField(
          controller: nameCtrl,
          decoration: const InputDecoration(labelText: 'Category Name'),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
          ElevatedButton(
            onPressed: () async {
              if (nameCtrl.text.trim().isEmpty) return;
              await ref.read(chopPayRepositoryProvider).upsertSystemCategory(
                    name: nameCtrl.text.trim(),
                    iconName: 'restaurant',
                    sortOrder: 10,
                  );
              if (!ctx.mounted) return;
              Navigator.pop(ctx);
              if (mounted) setState(() {});
            },
            child: const Text('Save'),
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
        title: const Text('Governance & Audit Logs'),
        actions: [
          IconButton(
            tooltip: 'Add Category',
            icon: const Icon(Icons.add_circle_outline_rounded),
            onPressed: _addCategory,
          ),
        ],
      ),
      body: FutureBuilder<List<Map<String, dynamic>>>(
        future: repo.listAuditLogs(),
        builder: (ctx, snap) {
          if (snap.connectionState == ConnectionState.waiting) {
            return const ChopPayLoadingView(message: 'Loading audit logs...');
          }
          if (snap.hasError) {
            return ChopPayErrorState(
              message: snap.error.toString(),
              onRetry: () => setState(() {}),
            );
          }
          final logs = snap.data ?? [];
          if (logs.isEmpty) {
            return const ChopPayEmptyState(
              icon: Icons.shield_outlined,
              title: 'No audit events recorded yet',
              subtitle: 'Security, verification, and payment audit entries appear here.',
            );
          }
          return ListView.separated(
            padding: const EdgeInsets.all(16),
            itemCount: logs.length,
            separatorBuilder: (_, __) => const SizedBox(height: 8),
            itemBuilder: (_, i) {
              final log = logs[i];
              return ListTile(
                tileColor: ChopPayColors.white,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(12),
                  side: const BorderSide(color: ChopPayColors.border),
                ),
                title: Text(
                  (log['action'] ?? '').toString(),
                  style: Theme.of(context).textTheme.titleSmall,
                ),
                subtitle: Text(
                  '${log['entityType'] ?? ''} • ${log['entityId'] ?? ''}',
                ),
              );
            },
          );
        },
      ),
    );
  }
}

class _AdminMetric extends StatelessWidget {
  const _AdminMetric(this.label, this.value);
  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: ChopPayColors.white,
        borderRadius: BorderRadius.circular(14),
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
