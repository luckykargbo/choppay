import 'package:flutter_test/flutter_test.dart';
import 'package:choppay/data/models/choppay_models.dart';
import 'package:choppay/features/restaurant_dashboard/presentation/staff_table_order_screen.dart';

void main() {
  group('StaffDraftCartController (Staff Table Ordering Workflow)', () {
    const jollof = FoodItemModel(
      id: 'food_jollof',
      restaurantId: 'rest_1',
      categoryName: 'Rice & Local',
      name: 'Freetown Jollof Rice',
      description: 'Smoky Jollof',
      priceMinor: 9500, // NLe 95.00
      isAvailable: true,
      isSoldOut: false,
    );
    const gingerBeer = FoodItemModel(
      id: 'food_ginger',
      restaurantId: 'rest_1',
      categoryName: 'Drinks',
      name: 'Chilled Ginger Beer',
      description: 'Homemade ginger beer',
      priceMinor: 2000, // NLe 20.00
      isAvailable: true,
      isSoldOut: false,
    );

    test('adds meals, increments/decrements quantities, removes items, and totals accurately in minor units', () {
      final ctrl = StaffDraftCartController();
      expect(ctrl.isEmpty, isTrue);

      ctrl.addMeal(jollof);
      ctrl.addMeal(jollof); // quantity -> 2
      ctrl.addMeal(gingerBeer); // quantity -> 1

      expect(ctrl.totalItemCount, 3);
      expect(ctrl.draftTotalMinor, 21000); // 2 * 9500 + 2000 = NLe 210.00

      ctrl.increment(gingerBeer.id); // gingerBeer -> 2
      expect(ctrl.draftTotalMinor, 23000); // NLe 230.00

      ctrl.decrement(jollof.id); // jollof -> 1
      expect(ctrl.draftTotalMinor, 13500); // NLe 135.00

      ctrl.remove(gingerBeer.id);
      expect(ctrl.lines.length, 1);
      expect(ctrl.draftTotalMinor, 9500);

      // Decrementing a 1-qty item removes it cleanly
      ctrl.decrement(jollof.id);
      expect(ctrl.isEmpty, isTrue);
      expect(ctrl.draftTotalMinor, 0);
    });

    test('serializes draft lines to Convex tables:addTableOrder payload format', () {
      final ctrl = StaffDraftCartController();
      ctrl.addMeal(jollof);
      ctrl.increment(jollof.id);
      ctrl.addMeal(gingerBeer);

      expect(ctrl.toMutationItems(), [
        {'foodItemId': 'food_jollof', 'quantity': 2},
        {'foodItemId': 'food_ginger', 'quantity': 1},
      ]);
    });
  });
}
