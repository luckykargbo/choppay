import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/constants/app_constants.dart';
import '../../../core/theme/choppay_colors.dart';
import '../../../core/widgets/choppay_states.dart';
import '../../../data/models/choppay_models.dart';
import '../../../data/repositories/choppay_repository.dart';

/// Section 8 — Complete Administrator Governance, Financial Ledger, Orders, Refunds,
/// Suspicious Transaction Monitoring, SMTP Outbox & Audit Log Dashboard.
/// Protected BOTH by router role guard AND strict backend `requireAdmin` enforcement.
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
      _AdminOrdersAndRefundsTab(),
      _AdminLedgerAndRiskTab(),
      _AdminUsersAndGovernanceTab(),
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
            label: 'Venues',
          ),
          NavigationDestination(
            icon: Icon(Icons.receipt_long_outlined),
            selectedIcon: Icon(Icons.receipt_long_rounded, color: ChopPayColors.primaryGreen),
            label: 'Orders',
          ),
          NavigationDestination(
            icon: Icon(Icons.payments_outlined),
            selectedIcon: Icon(Icons.payments_rounded, color: ChopPayColors.primaryGreen),
            label: 'Ledger',
          ),
          NavigationDestination(
            icon: Icon(Icons.shield_outlined),
            selectedIcon: Icon(Icons.shield_rounded, color: ChopPayColors.primaryGreen),
            label: 'Admin',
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
                  childAspectRatio: 1.45,
                  children: [
                    _AdminMetric('Customers', '${d['totalCustomers'] ?? 0}'),
                    _AdminMetric('Pending Approvals', '${d['pendingRestaurants'] ?? 0}'),
                    _AdminMetric('Approved Venues', '${d['approvedRestaurants'] ?? 0}'),
                    _AdminMetric('Total Orders', '${d['totalOrders'] ?? 0}'),
                    _AdminMetric(
                      'Gross Settled',
                      AppConstants.formatMoney(
                        (d['totalGrossVolumeMinor'] as num? ?? 0).toInt(),
                      ),
                    ),
                    _AdminMetric(
                      'Net Volume',
                      AppConstants.formatMoney(
                        (d['netSettledVolumeMinor'] as num? ?? 0).toInt(),
                      ),
                    ),
                    _AdminMetric(
                      'Refunded (${d['totalRefunds'] ?? 0})',
                      AppConstants.formatMoney(
                        (d['totalRefundedMinor'] as num? ?? 0).toInt(),
                      ),
                    ),
                    _AdminMetric('Payment Failures', '${d['failedTransactions'] ?? 0}'),
                    _AdminMetric('Risk Alerts', '${d['suspiciousAlertCount'] ?? 0}'),
                    _AdminMetric(
                      'Emails (Sent/Fail)',
                      '${d['emailSentCount'] ?? 0} / ${d['emailFailedCount'] ?? 0}',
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
              subtitle: 'New restaurant registrations appear here for approval.',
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

class _AdminOrdersAndRefundsTab extends ConsumerStatefulWidget {
  const _AdminOrdersAndRefundsTab();

  @override
  ConsumerState<_AdminOrdersAndRefundsTab> createState() =>
      _AdminOrdersAndRefundsTabState();
}

class _AdminOrdersAndRefundsTabState
    extends ConsumerState<_AdminOrdersAndRefundsTab> {
  int _section = 0; // 0 = All Orders, 1 = Refunds

  @override
  Widget build(BuildContext context) {
    final repo = ref.watch(chopPayRepositoryProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('Orders & Refunds')),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 4),
            child: SegmentedButton<int>(
              segments: const [
                ButtonSegment(value: 0, label: Text('All Orders')),
                ButtonSegment(value: 1, label: Text('Refunds')),
              ],
              selected: {_section},
              onSelectionChanged: (s) => setState(() => _section = s.first),
            ),
          ),
          Expanded(
            child: _section == 0
                ? FutureBuilder<List<Map<String, dynamic>>>(
                    future: repo.listAllOrdersForAdmin(),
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
                          icon: Icons.receipt_long_outlined,
                          title: 'No orders yet',
                          subtitle: 'Customer orders across all restaurants appear here.',
                        );
                      }
                      return ListView.separated(
                        padding: const EdgeInsets.all(16),
                        itemCount: orders.length,
                        separatorBuilder: (_, __) => const SizedBox(height: 10),
                        itemBuilder: (_, i) {
                          final o = orders[i];
                          final total = (o['totalAmountMinor'] as num? ?? 0).toInt();
                          final st = (o['status'] ?? '').toString();
                          return ListTile(
                            tileColor: ChopPayColors.white,
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(14),
                              side: const BorderSide(color: ChopPayColors.border),
                            ),
                            title: Text(
                              '${o['orderReference'] ?? ''} • ${AppConstants.formatMoney(total)}',
                              style: Theme.of(context).textTheme.titleSmall,
                            ),
                            subtitle: Text(
                              '${o['restaurantName'] ?? ''} • ${o['customerName'] ?? ''} • ${o['orderType'] ?? ''}',
                            ),
                            trailing: ChopPayStatusBadge(
                              label: st.toUpperCase(),
                              isPositive: st == 'completed' || st == 'confirmed',
                              isWarning: st == 'pending' || st == 'preparing',
                              isError: st == 'cancelled' || st == 'rejected',
                            ),
                          );
                        },
                      );
                    },
                  )
                : FutureBuilder<List<Map<String, dynamic>>>(
                    future: repo.listAllRefundsForAdmin(),
                    builder: (ctx, snap) {
                      if (snap.connectionState == ConnectionState.waiting) {
                        return const ChopPayLoadingView(message: 'Loading refunds...');
                      }
                      if (snap.hasError) {
                        return ChopPayErrorState(
                          message: snap.error.toString(),
                          onRetry: () => setState(() {}),
                        );
                      }
                      final refunds = snap.data ?? [];
                      if (refunds.isEmpty) {
                        return const ChopPayEmptyState(
                          icon: Icons.currency_exchange_rounded,
                          title: 'No refunds recorded',
                          subtitle: 'All partial and full refunds appear here for review.',
                        );
                      }
                      return ListView.separated(
                        padding: const EdgeInsets.all(16),
                        itemCount: refunds.length,
                        separatorBuilder: (_, __) => const SizedBox(height: 10),
                        itemBuilder: (_, i) {
                          final r = refunds[i];
                          final amt = (r['amountMinor'] as num? ?? 0).toInt();
                          final st = (r['status'] ?? 'pending').toString();
                          return ListTile(
                            tileColor: ChopPayColors.white,
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(14),
                              side: const BorderSide(color: ChopPayColors.border),
                            ),
                            title: Text(
                              '${r['transactionReference'] ?? ''} • ${AppConstants.formatMoney(amt)}',
                              style: Theme.of(context).textTheme.titleSmall,
                            ),
                            subtitle: Text(
                              '${r['restaurantName'] ?? ''} — ${r['reason'] ?? ''}',
                            ),
                            trailing: ChopPayStatusBadge(
                              label: st.toUpperCase(),
                              isPositive: st == 'succeeded',
                              isWarning: st == 'pending',
                              isError: st == 'failed',
                            ),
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

class _AdminLedgerAndRiskTab extends ConsumerStatefulWidget {
  const _AdminLedgerAndRiskTab();

  @override
  ConsumerState<_AdminLedgerAndRiskTab> createState() =>
      _AdminLedgerAndRiskTabState();
}

class _AdminLedgerAndRiskTabState
    extends ConsumerState<_AdminLedgerAndRiskTab> {
  String _filter = 'all';

  @override
  Widget build(BuildContext context) {
    final repo = ref.watch(chopPayRepositoryProvider);
    return Scaffold(
      appBar: AppBar(
        title: const Text('Ledger & Risk Monitor'),
        actions: [
          PopupMenuButton<String>(
            icon: const Icon(Icons.filter_list_rounded),
            onSelected: (v) => setState(() => _filter = v),
            itemBuilder: (_) => const [
              PopupMenuItem(value: 'all', child: Text('All Transactions')),
              PopupMenuItem(value: 'succeeded', child: Text('Succeeded')),
              PopupMenuItem(value: 'partially_paid', child: Text('Partially Paid')),
              PopupMenuItem(value: 'partially_refunded', child: Text('Partially Refunded')),
              PopupMenuItem(value: 'refunded', child: Text('Refunded')),
              PopupMenuItem(value: 'failed', child: Text('Failed')),
              PopupMenuItem(value: 'expired', child: Text('Expired')),
            ],
          ),
        ],
      ),
      body: FutureBuilder<List<dynamic>>(
        future: Future.wait([
          repo.getAdminTransactionsLedger(statusFilter: _filter),
          repo.detectSuspiciousTransactionsForAdmin(),
          repo.getAdminEscrowVault(),
        ]),
        builder: (ctx, snap) {
          if (snap.connectionState == ConnectionState.waiting) {
            return const ChopPayLoadingView(message: 'Loading financial ledger & escrow vault...');
          }
          if (snap.hasError) {
            return ChopPayErrorState(
              message: snap.error.toString(),
              onRetry: () => setState(() {}),
            );
          }
          final ledger = Map<String, dynamic>.from(snap.data![0] as Map);
          final summary = Map<String, dynamic>.from(ledger['summary'] as Map? ?? {});
          final txns = (ledger['transactions'] as List? ?? [])
              .map((e) => Map<String, dynamic>.from(e as Map))
              .toList();
          final alerts = (snap.data![1] as List<Map<String, dynamic>>);
          final vault = Map<String, dynamic>.from(snap.data![2] as Map);
          final vaultSummary =
              Map<String, dynamic>.from(vault['summary'] as Map? ?? {});
          final escrows = (vault['escrows'] as List? ?? [])
              .map((e) => Map<String, dynamic>.from(e as Map))
              .toList();

          return RefreshIndicator(
            color: ChopPayColors.primaryGreen,
            onRefresh: () async => setState(() {}),
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                // ChopPay Escrow Vault Card (Admin Holds All Escrow Funds Until Delivery Code Release)
                Container(
                  padding: const EdgeInsets.all(14),
                  margin: const EdgeInsets.only(bottom: 14),
                  decoration: BoxDecoration(
                    color: ChopPayColors.darkGreen,
                    borderRadius: BorderRadius.circular(14),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text(
                        'ChopPay Escrow Vault (Held Funds)',
                        style: TextStyle(
                          color: ChopPayColors.white,
                          fontWeight: FontWeight.w800,
                          fontSize: 15,
                        ),
                      ),
                      const SizedBox(height: 8),
                      Wrap(
                        spacing: 16,
                        runSpacing: 6,
                        children: [
                          Text(
                            'Locked in Vault: ${AppConstants.formatMoney((vaultSummary['totalVaultLockedMinor'] as num? ?? 0).toInt())}',
                            style: const TextStyle(
                              color: ChopPayColors.white,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          Text(
                            'Released: ${AppConstants.formatMoney((vaultSummary['totalReleasedMinor'] as num? ?? 0).toInt())}',
                            style: const TextStyle(color: ChopPayColors.white),
                          ),
                          Text(
                            'Platform Fees: ${AppConstants.formatMoney((vaultSummary['totalPlatformFeesMinor'] as num? ?? 0).toInt())}',
                            style: const TextStyle(color: ChopPayColors.white),
                          ),
                          Text(
                            'Active Disputes: ${vaultSummary['disputedCount'] ?? 0}',
                            style: const TextStyle(
                              color: Colors.amberAccent,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),

                if (escrows.isNotEmpty) ...[
                  Text('Active & Recent Escrow Holds (${escrows.length})',
                      style: Theme.of(context).textTheme.titleSmall),
                  const SizedBox(height: 8),
                  ...escrows.take(10).map((e) {
                    final st = (e['status'] ?? '').toString();
                    final gross = (e['grossAmountMinor'] as num? ?? 0).toInt();
                    final canResolve = st == 'held' ||
                        st == 'delivery_proof_submitted' ||
                        st == 'disputed';
                    return Container(
                      margin: const EdgeInsets.only(bottom: 8),
                      child: ListTile(
                        tileColor: ChopPayColors.white,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(14),
                          side: const BorderSide(color: ChopPayColors.border),
                        ),
                        title: Text(
                          '${e['escrowCode']} • ${AppConstants.formatMoney(gross)}',
                          style: Theme.of(context).textTheme.titleSmall,
                        ),
                        subtitle: Text(
                          '${e['restaurantName']} • ${e['orderReference']} (${st.replaceAll('_', ' ')})',
                        ),
                        trailing: canResolve
                            ? TextButton(
                                onPressed: () async {
                                  String decision = 'release_to_merchant';
                                  final notesCtrl = TextEditingController();
                                  final ok = await showDialog<bool>(
                                    context: context,
                                    builder: (rCtx) => StatefulBuilder(
                                      builder: (_, setModal) => AlertDialog(
                                        title: Text('Resolve ${e['escrowCode']}'),
                                        content: Column(
                                          mainAxisSize: MainAxisSize.min,
                                          children: [
                                            DropdownButtonFormField<String>(
                                              initialValue: decision,
                                              decoration: const InputDecoration(
                                                labelText: 'Admin Decision',
                                              ),
                                              items: const [
                                                DropdownMenuItem(
                                                  value: 'release_to_merchant',
                                                  child: Text('Release 100% to Vendor'),
                                                ),
                                                DropdownMenuItem(
                                                  value: 'partial_split',
                                                  child: Text('80% Vendor / 20% Customer'),
                                                ),
                                                DropdownMenuItem(
                                                  value: 'refund_customer',
                                                  child: Text('Refund 100% to Customer'),
                                                ),
                                              ],
                                              onChanged: (v) {
                                                if (v != null) {
                                                  setModal(() => decision = v);
                                                }
                                              },
                                            ),
                                            const SizedBox(height: 10),
                                            TextField(
                                              controller: notesCtrl,
                                              decoration: const InputDecoration(
                                                labelText: 'Admin Resolution Notes *',
                                              ),
                                            ),
                                          ],
                                        ),
                                        actions: [
                                          TextButton(
                                            onPressed: () =>
                                                Navigator.pop(rCtx, false),
                                            child: const Text('Cancel'),
                                          ),
                                          ElevatedButton(
                                            onPressed: () =>
                                                Navigator.pop(rCtx, true),
                                            child: const Text('Apply Decision'),
                                          ),
                                        ],
                                      ),
                                    ),
                                  );
                                  if (ok == true &&
                                      notesCtrl.text.trim().length >= 4) {
                                    await repo.resolveEscrowDisputeByAdmin(
                                      escrowId: e['_id'].toString(),
                                      decision: decision,
                                      notes: notesCtrl.text.trim(),
                                    );
                                    if (mounted) setState(() {});
                                  }
                                },
                                child: const Text('Resolve'),
                              )
                            : ChopPayStatusBadge(
                                label: st.toUpperCase(),
                                isPositive: st == 'released',
                                isError: st == 'refunded',
                              ),
                      ),
                    );
                  }),
                  const SizedBox(height: 14),
                ],

                // Financial Ledger Summary Card
                Container(
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: ChopPayColors.subtleSuccessGreen,
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(color: ChopPayColors.border),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Platform Financial Ledger',
                          style: Theme.of(context).textTheme.titleSmall),
                      const SizedBox(height: 8),
                      Wrap(
                        spacing: 16,
                        runSpacing: 6,
                        children: [
                          Text(
                            'Net Settled: ${AppConstants.formatMoney((summary['totalNetSettledMinor'] as num? ?? 0).toInt())}',
                            style: const TextStyle(fontWeight: FontWeight.w700),
                          ),
                          Text(
                            'Live: ${AppConstants.formatMoney((summary['totalLiveMinor'] as num? ?? 0).toInt())}',
                          ),
                          Text(
                            'Sim: ${AppConstants.formatMoney((summary['totalSimulatedMinor'] as num? ?? 0).toInt())}',
                          ),
                          Text(
                            'Refunded: ${AppConstants.formatMoney((summary['totalRefundedMinor'] as num? ?? 0).toInt())}',
                          ),
                        ],
                      ),
                    ],
                  ),
                ),

                if (alerts.isNotEmpty) ...[
                  const SizedBox(height: 16),
                  Text('Suspicious / Duplicate Activity Alerts (${alerts.length})',
                      style: Theme.of(context).textTheme.titleSmall),
                  const SizedBox(height: 8),
                  ...alerts.map(
                    (a) => Container(
                      margin: const EdgeInsets.only(bottom: 8),
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: ChopPayColors.errorSurface,
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            '${a['code']} • ${a['transactionReference']}',
                            style: const TextStyle(
                              fontWeight: FontWeight.w700,
                              color: ChopPayColors.error,
                            ),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            (a['description'] ?? '').toString(),
                            style: Theme.of(context).textTheme.bodySmall,
                          ),
                        ],
                      ),
                    ),
                  ),
                ],

                const SizedBox(height: 16),
                Text('Transaction Records (${txns.length})',
                    style: Theme.of(context).textTheme.titleSmall),
                const SizedBox(height: 8),
                if (txns.isEmpty)
                  const ChopPayEmptyState(
                    icon: Icons.payments_outlined,
                    title: 'No matching transactions',
                    subtitle: 'Verified Monime and simulator ledger entries appear here.',
                  )
                else
                  ...txns.map((t) {
                    final st = (t['status'] ?? '').toString();
                    final orig = (t['originalAmountMinor'] as num? ?? 0).toInt();
                    return Container(
                      margin: const EdgeInsets.only(bottom: 10),
                      child: ListTile(
                        tileColor: ChopPayColors.white,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(14),
                          side: const BorderSide(color: ChopPayColors.border),
                        ),
                        title: Text(
                          '${t['paymentReference'] ?? ''} • ${AppConstants.formatMoney(orig)}',
                          style: Theme.of(context).textTheme.titleSmall,
                        ),
                        subtitle: Text(
                          '${t['paymentMethod'] ?? ''} • ${t['isSimulated'] == true ? 'SIM' : 'LIVE'} • Webhook: ${t['webhookVerified'] == true ? 'Verified' : 'Pending'}',
                        ),
                        trailing: ChopPayStatusBadge(
                          label: st.toUpperCase(),
                          isPositive: st == 'succeeded',
                          isWarning: st == 'pending' ||
                              st == 'processing' ||
                              st == 'partially_paid' ||
                              st == 'partially_refunded',
                          isError: st == 'failed' || st == 'cancelled' || st == 'expired',
                        ),
                      ),
                    );
                  }),
              ],
            ),
          );
        },
      ),
    );
  }
}

class _AdminUsersAndGovernanceTab extends ConsumerStatefulWidget {
  const _AdminUsersAndGovernanceTab();

  @override
  ConsumerState<_AdminUsersAndGovernanceTab> createState() =>
      _AdminUsersAndGovernanceTabState();
}

class _AdminUsersAndGovernanceTabState
    extends ConsumerState<_AdminUsersAndGovernanceTab> {
  int _section = 0; // 0 = Users, 1 = Emails, 2 = Audit Logs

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
        title: const Text('Users, Emails & Audit'),
        actions: [
          IconButton(
            tooltip: 'Add Category',
            icon: const Icon(Icons.add_circle_outline_rounded),
            onPressed: _addCategory,
          ),
        ],
      ),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 4),
            child: SegmentedButton<int>(
              segments: const [
                ButtonSegment(value: 0, label: Text('Users')),
                ButtonSegment(value: 1, label: Text('SMTP')),
                ButtonSegment(value: 2, label: Text('Audit')),
              ],
              selected: {_section},
              onSelectionChanged: (s) => setState(() => _section = s.first),
            ),
          ),
          Expanded(
            child: _section == 0
                ? FutureBuilder<List<UserProfile>>(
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
                            title: Text(u.fullName,
                                style: Theme.of(context).textTheme.titleSmall),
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
                  )
                : _section == 1
                    ? FutureBuilder<List<dynamic>>(
                        future: Future.wait([
                          repo.getSmtpConfigStatusForAdmin(),
                          repo.listRecentEmailDeliveriesForAdmin(),
                        ]),
                        builder: (ctx, snap) {
                          if (snap.connectionState == ConnectionState.waiting) {
                            return const ChopPayLoadingView(
                                message: 'Checking SMTP delivery queue...');
                          }
                          if (snap.hasError) {
                            return ChopPayErrorState(
                              message: snap.error.toString(),
                              onRetry: () => setState(() {}),
                            );
                          }
                          final smtp =
                              Map<String, dynamic>.from(snap.data![0] as Map);
                          final emails =
                              snap.data![1] as List<Map<String, dynamic>>;
                          return ListView(
                            padding: const EdgeInsets.all(16),
                            children: [
                              Container(
                                padding: const EdgeInsets.all(14),
                                decoration: BoxDecoration(
                                  color: smtp['configured'] == true
                                      ? ChopPayColors.subtleSuccessGreen
                                      : ChopPayColors.errorSurface,
                                  borderRadius: BorderRadius.circular(14),
                                ),
                                child: Text(
                                  smtp['configured'] == true
                                      ? 'SMTP Configured & Active (Server mail credentials verified)'
                                      : 'SMTP Not Configured — Configure server mail credentials in Convex Dashboard Settings.',
                                  style: const TextStyle(fontWeight: FontWeight.w600),
                                ),
                              ),
                              const SizedBox(height: 14),
                              if (emails.isEmpty)
                                const ChopPayEmptyState(
                                  icon: Icons.mail_outline_rounded,
                                  title: 'No email outbox records yet',
                                  subtitle: 'Transactional emails appear here with real delivery states.',
                                )
                              else
                                ...emails.map((e) {
                                  final st = (e['status'] ?? '').toString();
                                  return Container(
                                    margin: const EdgeInsets.only(bottom: 8),
                                    child: ListTile(
                                      tileColor: ChopPayColors.white,
                                      shape: RoundedRectangleBorder(
                                        borderRadius: BorderRadius.circular(12),
                                        side: const BorderSide(
                                            color: ChopPayColors.border),
                                      ),
                                      title: Text(
                                        (e['subject'] ?? '').toString(),
                                        style:
                                            Theme.of(context).textTheme.titleSmall,
                                      ),
                                      subtitle: Text(
                                        '${e['toEmail'] ?? ''} • ${e['templateType'] ?? ''} • Attempts: ${e['attempts'] ?? 0}',
                                      ),
                                      trailing: ChopPayStatusBadge(
                                        label: st.toUpperCase(),
                                        isPositive: st == 'sent',
                                        isWarning: st == 'queued' ||
                                            st == 'skipped_unconfigured',
                                        isError: st == 'failed',
                                      ),
                                    ),
                                  );
                                }),
                            ],
                          );
                        },
                      )
                    : FutureBuilder<List<Map<String, dynamic>>>(
                        future: repo.listAuditLogs(),
                        builder: (ctx, snap) {
                          if (snap.connectionState == ConnectionState.waiting) {
                            return const ChopPayLoadingView(
                                message: 'Loading audit logs...');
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
                              subtitle:
                                  'Security, verification, and payment audit entries appear here.',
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
          ),
        ],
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
          Text(label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: Theme.of(context).textTheme.bodySmall),
          const SizedBox(height: 6),
          Text(
            value,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(
              fontSize: 17,
              fontWeight: FontWeight.w800,
              color: ChopPayColors.darkGreen,
            ),
          ),
        ],
      ),
    );
  }
}
