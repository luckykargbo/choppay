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
  int get serviceFeeMinor => (subtotalMinor * 2) ~/ 100; // 2% in integer minor units

  int totalMinor({required String orderType, int discountMinor = 0}) {
    final delivery = orderType == 'delivery' ? deliveryFeeMinor : 0;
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

  /// Adds an item while strictly enforcing single-restaurant cart integrity.
  /// Returns `false` if items from another restaurant are currently in the cart
  /// and `replaceExisting` is false, so the UI can ask the customer explicitly.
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

    if (_repo.isBackendConnected) {
      await _repo.addToCart(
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
        id: _uuid.v4(),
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

  void updateQuantity(String lineItemId, int newQuantity) {
    if (newQuantity <= 0) {
      removeItem(lineItemId);
      return;
    }
    final updated = state.items
        .map(
          (i) => i.id == lineItemId
              ? CartLineItem(
                  id: i.id,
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
  }

  void removeItem(String lineItemId) {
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
  }

  void clear() {
    state = const CartState();
  }
}
