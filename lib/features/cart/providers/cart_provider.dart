import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:uuid/uuid.dart';
import '../../../data/models/choppay_models.dart';
import '../../../data/repositories/choppay_repository.dart';

class CartState {
  const CartState({
    this.restaurantId,
    this.restaurantName,
    this.deliveryFeeMinor = 2500,
    this.items = const [],
  });

  final String? restaurantId;
  final String? restaurantName;
  final int deliveryFeeMinor;
  final List<CartLineItem> items;

  bool get isEmpty => items.isEmpty;
  int get totalItemCount => items.fold(0, (sum, i) => sum + i.quantity);
  int get subtotalMinor => items.fold(0, (sum, i) => sum + i.lineTotalMinor);
  int get serviceFeeMinor => ((subtotalMinor * 15) + 500) ~/ 1000; // 1.5% rounded in exact integer minor units

  int get maxLeadTimeHours => items.fold<int>(
        0,
        (maxVal, line) => (line.foodItem.leadTimeHours ?? 0) > maxVal
            ? (line.foodItem.leadTimeHours ?? 0)
            : maxVal,
      );

  bool get requiresPreOrder =>
      maxLeadTimeHours >= 24 || items.any((i) => i.foodItem.isPreOrderOnly);

  int totalMinor({
    required String orderType,
    bool preOrderHasDelivery = false,
    int discountMinor = 0,
  }) {
    final delivery =
        (orderType == 'delivery' || (orderType == 'pre_order' && preOrderHasDelivery))
            ? deliveryFeeMinor
            : 0;
    final raw = subtotalMinor + delivery + serviceFeeMinor - discountMinor;
    return raw < 0 ? 0 : raw;
  }
}

final cartProvider = StateNotifierProvider<CartNotifier, CartState>((ref) {
  return CartNotifier(ref.watch(chopPayRepositoryProvider));
});

class CartNotifier extends StateNotifier<CartState> {
  CartNotifier(this._repo) : super(const CartState());

  final ChopPayRepository _repo;
  final _uuid = const Uuid();

  /// Adds an item while strictly enforcing single-restaurant cart integrity
  /// and persisting the authoritative Convex server `cartItemId`.
  Future<bool> addItem({
    required String restaurantId,
    required String restaurantName,
    required int deliveryFeeMinor,
    required FoodItemModel foodItem,
    int quantity = 1,
    List<FoodAddonModel> selectedAddons = const [],
    String? specialInstructions,
    bool replaceExisting = false,
  }) async {
    if (state.restaurantId != null &&
        state.restaurantId != restaurantId &&
        state.items.isNotEmpty) {
      if (!replaceExisting) {
        return false;
      }
      state = const CartState();
    }

    String? serverCartItemId;
    if (_repo.isBackendConnected) {
      serverCartItemId = await _repo.addToCart(
        restaurantId: restaurantId,
        foodItemId: foodItem.id,
        quantity: quantity,
        selectedAddons: selectedAddons
            .map((a) => {'addonId': a.id, 'quantity': 1})
            .toList(),
        specialInstructions: specialInstructions,
        replaceExisting: replaceExisting,
      );
    }

    final updated = List<CartLineItem>.from(state.items);
    updated.add(
      CartLineItem(
        id: serverCartItemId ?? _uuid.v4(),
        serverCartItemId: serverCartItemId,
        foodItem: foodItem,
        quantity: quantity,
        selectedAddons: selectedAddons,
        specialInstructions: specialInstructions,
      ),
    );

    state = CartState(
      restaurantId: restaurantId,
      restaurantName: restaurantName,
      deliveryFeeMinor: deliveryFeeMinor,
      items: updated,
    );
    return true;
  }

  /// Syncs quantity edits with Convex Cloud `cart:updateCartItemQuantity` so checkout
  /// always matches the exact customer cart.
  Future<void> updateQuantity(String lineItemId, int newQuantity) async {
    if (newQuantity <= 0) {
      await removeItem(lineItemId);
      return;
    }

    CartLineItem? target;
    for (final item in state.items) {
      if (item.id == lineItemId) {
        target = item;
        break;
      }
    }

    final updated = state.items
        .map(
          (i) => i.id == lineItemId
              ? CartLineItem(
                  id: i.id,
                  serverCartItemId: i.serverCartItemId,
                  foodItem: i.foodItem,
                  quantity: newQuantity,
                  selectedAddons: i.selectedAddons,
                  specialInstructions: i.specialInstructions,
                )
              : i,
        )
        .toList();
    state = CartState(
      restaurantId: state.restaurantId,
      restaurantName: state.restaurantName,
      deliveryFeeMinor: state.deliveryFeeMinor,
      items: updated,
    );

    if (_repo.isBackendConnected && target?.serverCartItemId != null) {
      try {
        await _repo.updateServerCartItemQuantity(
          cartItemId: target!.serverCartItemId!,
          quantity: newQuantity,
        );
      } catch (_) {}
    }
  }

  Future<void> removeItem(String lineItemId) async {
    CartLineItem? target;
    for (final item in state.items) {
      if (item.id == lineItemId) {
        target = item;
        break;
      }
    }

    final updated = state.items.where((i) => i.id != lineItemId).toList();
    if (updated.isEmpty) {
      state = const CartState();
    } else {
      state = CartState(
        restaurantId: state.restaurantId,
        restaurantName: state.restaurantName,
        deliveryFeeMinor: state.deliveryFeeMinor,
        items: updated,
      );
    }

    if (_repo.isBackendConnected && target?.serverCartItemId != null) {
      try {
        await _repo.updateServerCartItemQuantity(
          cartItemId: target!.serverCartItemId!,
          quantity: 0,
        );
      } catch (_) {}
    }
  }

  Future<void> clear({bool syncServer = true}) async {
    state = const CartState();
    if (syncServer && _repo.isBackendConnected) {
      try {
        await _repo.clearServerCart();
      } catch (_) {}
    }
  }
}
