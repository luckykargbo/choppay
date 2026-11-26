import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:qr_flutter/qr_flutter.dart';
import '../../../core/constants/app_constants.dart';
import '../../../core/theme/choppay_colors.dart';
import '../../../core/widgets/choppay_buttons.dart';
import '../../../core/widgets/choppay_states.dart';
import '../../../data/models/choppay_models.dart';
import '../../../data/repositories/choppay_repository.dart';

/// Pure draft line model for staff table ordering (also directly unit-testable).
class StaffDraftOrderLine {
  const StaffDraftOrderLine({
    required this.foodItem,
    required this.quantity,
  });

  final FoodItemModel foodItem;
  final int quantity;

  int get lineTotalMinor => foodItem.priceMinor * quantity;

  StaffDraftOrderLine copyWith({int? quantity}) => StaffDraftOrderLine(
        foodItem: foodItem,
        quantity: quantity ?? this.quantity,
      );
}

/// Pure immutable state helper for managing staff draft table orders before confirmation.
class StaffDraftCartController {
  StaffDraftCartController([List<StaffDraftOrderLine>? initial])
      : _lines = List<StaffDraftOrderLine>.from(initial ?? const []);

  final List<StaffDraftOrderLine> _lines;

  List<StaffDraftOrderLine> get lines => List.unmodifiable(_lines);
  bool get isEmpty => _lines.isEmpty;
  int get totalItemCount => _lines.fold(0, (sum, l) => sum + l.quantity);
  int get draftTotalMinor => _lines.fold(0, (sum, l) => sum + l.lineTotalMinor);

  void addMeal(FoodItemModel item) {
    final idx = _lines.indexWhere((l) => l.foodItem.id == item.id);
    if (idx >= 0) {
      _lines[idx] = _lines[idx].copyWith(quantity: _lines[idx].quantity + 1);
    } else {
      _lines.add(StaffDraftOrderLine(foodItem: item, quantity: 1));
    }
  }

  void increment(String foodItemId) {
    final idx = _lines.indexWhere((l) => l.foodItem.id == foodItemId);
    if (idx >= 0) {
      _lines[idx] = _lines[idx].copyWith(quantity: _lines[idx].quantity + 1);
    }
  }

  void decrement(String foodItemId) {
    final idx = _lines.indexWhere((l) => l.foodItem.id == foodItemId);
    if (idx < 0) return;
    if (_lines[idx].quantity <= 1) {
      _lines.removeAt(idx);
    } else {
      _lines[idx] = _lines[idx].copyWith(quantity: _lines[idx].quantity - 1);
    }
  }

  void remove(String foodItemId) {
    _lines.removeWhere((l) => l.foodItem.id == foodItemId);
  }

  void clear() => _lines.clear();

  List<Map<String, dynamic>> toMutationItems() {
    return _lines
        .map((l) => {
              'foodItemId': l.foodItem.id,
              'quantity': l.quantity,
            })
        .toList();
  }
}

/// Phase 12 — Complete Restaurant Staff Table Ordering Screen
/// Allows authorized staff to:
/// - View the selected table & active session
/// - View current ordered items & live outstanding bill
/// - Browse & filter the restaurant menu
/// - Add meals, increase/decrease quantities, remove items before confirmation
/// - Submit additional orders to Convex (`tables:addTableOrder`) and view updated bill
class StaffTableOrderScreen extends ConsumerStatefulWidget {
  const StaffTableOrderScreen({
    super.key,
    required this.restaurantId,
    required this.tableId,
    this.tableNumber,
  });

  final String restaurantId;
  final String tableId;
  final String? tableNumber;

  @override
  ConsumerState<StaffTableOrderScreen> createState() =>
      _StaffTableOrderScreenState();
}

class _StaffTableOrderScreenState extends ConsumerState<StaffTableOrderScreen> {
  final _draft = StaffDraftCartController();
  final _searchCtrl = TextEditingController();
  final _notesCtrl = TextEditingController();
  bool _submitting = false;

  @override
  void dispose() {
    _searchCtrl.dispose();
    _notesCtrl.dispose();
    super.dispose();
  }

  Future<void> _submitDraftOrder() async {
    if (_draft.isEmpty || _submitting) return;
    setState(() => _submitting = true);
    try {
      await ref.read(chopPayRepositoryProvider).addTableOrder(
            tableId: widget.tableId,
            placedByRole: 'staff',
            items: _draft.toMutationItems(),
            notes: _notesCtrl.text.trim(),
          );
      _draft.clear();
      _notesCtrl.clear();
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Order added to table and outstanding bill updated!'),
        ),
      );
      setState(() {});
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Could not submit table order: $e')),
      );
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  void _showQrModal(RestaurantTableModel table) {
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
            const SizedBox(height: 8),
            Text(
              'Customer scans this QR to pay the updated table bill.',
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
      appBar: AppBar(
        title: Text('Table ${widget.tableNumber ?? ''} Orders'),
        actions: [
          IconButton(
            tooltip: 'Refresh bill',
            icon: const Icon(Icons.refresh_rounded),
            onPressed: () => setState(() {}),
          ),
        ],
      ),
      body: FutureBuilder<Map<String, dynamic>>(
        future: repo.getTableSessionDetailsForStaff(
          restaurantId: widget.restaurantId,
          tableId: widget.tableId,
        ),
        builder: (ctx, snap) {
          if (snap.connectionState == ConnectionState.waiting) {
            return const ChopPayLoadingView(message: 'Loading table & menu...');
          }
          if (snap.hasError || !snap.hasData) {
            return ChopPayErrorState(
              message: snap.error?.toString() ?? 'Could not load table details.',
              onRetry: () => setState(() {}),
            );
          }

          final data = snap.data!;
          final table = RestaurantTableModel.fromJson(
            Map<String, dynamic>.from(data['table'] as Map),
          );
          final sessionItems = (data['sessionItems'] as List? ?? [])
              .map((e) => Map<String, dynamic>.from(e as Map))
              .toList();
          final activeSession = data['activeSession'] is Map
              ? TableSessionModel.fromJson(
                  Map<String, dynamic>.from(data['activeSession'] as Map),
                  items: sessionItems,
                )
              : null;
          final allMenu = (data['menuItems'] as List? ?? [])
              .map((e) => FoodItemModel.fromJson(Map<String, dynamic>.from(e as Map)))
              .toList();

          final query = _searchCtrl.text.trim().toLowerCase();
          final filteredMenu = query.isEmpty
              ? allMenu
              : allMenu
                  .where((m) =>
                      m.name.toLowerCase().contains(query) ||
                      m.categoryName.toLowerCase().contains(query))
                  .toList();

          return RefreshIndicator(
            color: ChopPayColors.primaryGreen,
            onRefresh: () async => setState(() {}),
            child: ListView(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 120),
              children: [
                // 1. Live Table Session & Current Bill Summary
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
                      Row(
                        children: [
                          Expanded(
                            child: Text(
                              'Table ${table.tableNumber} • Current Bill',
                              style: Theme.of(context).textTheme.titleMedium,
                            ),
                          ),
                          IconButton(
                            tooltip: 'Show Customer QR',
                            icon: const Icon(
                              Icons.qr_code_rounded,
                              color: ChopPayColors.primaryGreen,
                            ),
                            onPressed: () => _showQrModal(table),
                          ),
                        ],
                      ),
                      const SizedBox(height: 6),
                      Row(
                        children: [
                          ChopPayStatusBadge(
                            label: activeSession == null
                                ? 'NO ACTIVE SESSION'
                                : activeSession.status
                                    .replaceAll('_', ' ')
                                    .toUpperCase(),
                            isPositive: activeSession?.status == 'paid',
                            isWarning: activeSession != null &&
                                activeSession.outstandingAmountMinor > 0,
                          ),
                          const Spacer(),
                          Text(
                            'Due: ${AppConstants.formatMoney(activeSession?.outstandingAmountMinor ?? 0)}',
                            style: const TextStyle(
                              fontWeight: FontWeight.w800,
                              fontSize: 16,
                              color: ChopPayColors.darkGreen,
                            ),
                          ),
                        ],
                      ),
                      if (sessionItems.isNotEmpty) ...[
                        const Divider(height: 20),
                        ...sessionItems.map(
                          (item) => Padding(
                            padding: const EdgeInsets.only(bottom: 5),
                            child: Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Expanded(
                                  child: Text(
                                    '${item['quantity']}x ${item['itemNameSnapshot']}',
                                    style: const TextStyle(fontSize: 13.5),
                                  ),
                                ),
                                Text(
                                  AppConstants.formatMoney(
                                    (item['lineTotalMinor'] as num).toInt(),
                                  ),
                                  style: const TextStyle(fontWeight: FontWeight.w600),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ] else ...[
                        const SizedBox(height: 8),
                        Text(
                          'No confirmed items on this table yet. Select meals from the menu below to open or add to the table bill.',
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                      ],
                    ],
                  ),
                ),

                // 2. Draft Order Cart (Editable before confirmation)
                if (!_draft.isEmpty) ...[
                  const SizedBox(height: 16),
                  Container(
                    padding: const EdgeInsets.all(16),
                    decoration: BoxDecoration(
                      color: ChopPayColors.subtleSuccessGreen,
                      borderRadius: BorderRadius.circular(16),
                      border: Border.all(
                        color: ChopPayColors.primaryGreen.withValues(alpha: 0.4),
                      ),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Text(
                              'New Items to Add (${_draft.totalItemCount})',
                              style: Theme.of(context).textTheme.titleSmall?.copyWith(
                                    color: ChopPayColors.darkGreen,
                                  ),
                            ),
                            TextButton(
                              onPressed: () => setState(_draft.clear),
                              child: const Text('Clear Draft'),
                            ),
                          ],
                        ),
                        ..._draft.lines.map(
                          (line) => Padding(
                            padding: const EdgeInsets.only(bottom: 6),
                            child: Row(
                              children: [
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        line.foodItem.name,
                                        style: const TextStyle(
                                          fontWeight: FontWeight.w600,
                                          fontSize: 13.5,
                                        ),
                                      ),
                                      Text(
                                        AppConstants.formatMoney(line.lineTotalMinor),
                                        style: const TextStyle(
                                          fontSize: 12,
                                          color: ChopPayColors.darkGreen,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                                IconButton(
                                  tooltip: 'Decrease quantity',
                                  onPressed: () => setState(
                                    () => _draft.decrement(line.foodItem.id),
                                  ),
                                  icon: const Icon(Icons.remove_circle_outline, size: 22),
                                ),
                                Text(
                                  '${line.quantity}',
                                  style: const TextStyle(fontWeight: FontWeight.w700),
                                ),
                                IconButton(
                                  tooltip: 'Increase quantity',
                                  onPressed: () => setState(
                                    () => _draft.increment(line.foodItem.id),
                                  ),
                                  icon: const Icon(
                                    Icons.add_circle_outline,
                                    size: 22,
                                    color: ChopPayColors.primaryGreen,
                                  ),
                                ),
                                IconButton(
                                  tooltip: 'Remove item',
                                  onPressed: () => setState(
                                    () => _draft.remove(line.foodItem.id),
                                  ),
                                  icon: const Icon(
                                    Icons.delete_outline_rounded,
                                    size: 20,
                                    color: ChopPayColors.error,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                        const SizedBox(height: 8),
                        TextField(
                          controller: _notesCtrl,
                          decoration: const InputDecoration(
                            labelText: 'Kitchen / Table Notes (Optional)',
                            hintText: 'e.g. Serve drinks first, extra pepper',
                          ),
                        ),
                      ],
                    ),
                  ),
                ],

                // 3. Browse Restaurant Menu
                const SizedBox(height: 18),
                Text('Browse Menu & Add Meals',
                    style: Theme.of(context).textTheme.titleMedium),
                const SizedBox(height: 10),
                TextField(
                  controller: _searchCtrl,
                  onChanged: (_) => setState(() {}),
                  decoration: const InputDecoration(
                    hintText: 'Filter meals by name or category...',
                    prefixIcon: Icon(Icons.search_rounded),
                  ),
                ),
                const SizedBox(height: 12),
                if (filteredMenu.isEmpty)
                  const ChopPayEmptyState(
                    icon: Icons.restaurant_menu_rounded,
                    title: 'No available meals',
                    subtitle: 'Add meals in the Menu tab or clear your search filter.',
                  )
                else
                  ...filteredMenu.map(
                    (meal) => Container(
                      margin: const EdgeInsets.only(bottom: 8),
                      decoration: BoxDecoration(
                        color: ChopPayColors.white,
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(color: ChopPayColors.border),
                      ),
                      child: ListTile(
                        title: Text(meal.name,
                            style: Theme.of(context).textTheme.titleSmall),
                        subtitle: Text(
                          '${meal.categoryName} • ${AppConstants.formatMoney(meal.priceMinor)}',
                        ),
                        trailing: ElevatedButton.icon(
                          style: ElevatedButton.styleFrom(
                            minimumSize: const Size(82, 36),
                            padding: const EdgeInsets.symmetric(horizontal: 10),
                          ),
                          onPressed: () => setState(() => _draft.addMeal(meal)),
                          icon: const Icon(Icons.add, size: 16),
                          label: const Text('Add'),
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          );
        },
      ),
      bottomNavigationBar: _draft.isEmpty
          ? null
          : SafeArea(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: ChopPayPrimaryButton(
                  label:
                      'Submit Table Order • ${AppConstants.formatMoney(_draft.draftTotalMinor)}',
                  icon: Icons.check_circle_outline_rounded,
                  isLoading: _submitting,
                  onPressed: _submitDraftOrder,
                ),
              ),
            ),
    );
  }
}
