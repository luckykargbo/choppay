import 'package:flutter_test/flutter_test.dart';
import 'package:choppay/core/constants/app_constants.dart';
import 'package:choppay/core/services/convex_client_service.dart';
import 'package:choppay/data/models/choppay_models.dart';
import 'package:choppay/data/repositories/choppay_repository.dart';
import 'package:choppay/features/cart/providers/cart_provider.dart';
import 'package:choppay/features/payments/presentation/payment_screen.dart';

void main() {
  group('AppConstants.formatMoney (Integer Minor Currency Units)', () {
    test('formats zero and standard Sierra Leone New Leone amounts accurately', () {
      expect(AppConstants.formatMoney(0), 'NLe 0.00');
      expect(AppConstants.formatMoney(9500), 'NLe 95.00');
      expect(AppConstants.formatMoney(125050), 'NLe 1,250.50');
      expect(AppConstants.formatMoney(10000000), 'NLe 100,000.00');
      expect(AppConstants.formatMoney(-500), '-NLe 5.00');
    });
  });

  group('CartNotifier single-restaurant & financial integrity', () {
    late CartNotifier cart;
    final sampleMealA = const FoodItemModel(
      id: 'food_1',
      restaurantId: 'rest_a',
      categoryName: 'Rice & Local',
      name: 'Freetown Jollof Rice',
      description: 'Smoky party Jollof',
      priceMinor: 10000, // NLe 100.00
      isAvailable: true,
      isSoldOut: false,
    );
    final sampleMealB = const FoodItemModel(
      id: 'food_2',
      restaurantId: 'rest_b',
      categoryName: 'Pizza',
      name: 'Margherita Pizza',
      description: 'Wood-fired pizza',
      priceMinor: 12000,
      isAvailable: true,
      isSoldOut: false,
    );

    setUp(() {
      final repo = ChopPayRepository(ConvexClientService(deploymentUrl: ''));
      cart = CartNotifier(repo);
    });

    test('computes subtotal, 1.5% ChopPay platform fee, and delivery vs dine-in totals in integers', () async {
      final added = await cart.addItem(
        restaurantId: 'rest_a',
        restaurantName: 'Mama Salone Kitchen',
        deliveryFeeMinor: 2500,
        foodItem: sampleMealA,
        quantity: 2,
      );
      expect(added, isTrue);
      expect(cart.state.subtotalMinor, 20000); // NLe 200.00
      expect(cart.state.serviceFeeMinor, 300); // 1.5% = NLe 3.00
      expect(cart.state.totalMinor(orderType: 'delivery'), 22800); // + NLe 25.00
      expect(cart.state.totalMinor(orderType: 'dine_in'), 20300); // no delivery charge
    });

    test('never silently combines different restaurants in one cart', () async {
      await cart.addItem(
        restaurantId: 'rest_a',
        restaurantName: 'Mama Salone Kitchen',
        deliveryFeeMinor: 2500,
        foodItem: sampleMealA,
      );
      final addedSecond = await cart.addItem(
        restaurantId: 'rest_b',
        restaurantName: 'Lumley Beach Grill',
        deliveryFeeMinor: 3000,
        foodItem: sampleMealB,
        replaceExisting: false,
      );
      expect(addedSecond, isFalse);
      expect(cart.state.restaurantId, 'rest_a');

      final replaced = await cart.addItem(
        restaurantId: 'rest_b',
        restaurantName: 'Lumley Beach Grill',
        deliveryFeeMinor: 3000,
        foodItem: sampleMealB,
        replaceExisting: true,
      );
      expect(replaced, isTrue);
      expect(cart.state.restaurantId, 'rest_b');
      expect(cart.state.items.length, 1);
    });
  });

  group('AccountType wire serialization', () {
    test('maps every role accurately and defaults unknown values to customer', () {
      expect(AccountType.fromWire('customer'), AccountType.customer);
      expect(AccountType.fromWire('restaurant_owner'), AccountType.restaurantOwner);
      expect(AccountType.fromWire('business'), AccountType.business);
      expect(AccountType.fromWire('staff'), AccountType.staff);
      expect(AccountType.fromWire('admin'), AccountType.admin);
      expect(AccountType.fromWire('unknown_role'), AccountType.customer);
    });
  });

  group('Sierra Leone Orange Money & Q Money phone validation', () {
    test('accepts valid +232, 232, 0-prefixed, and 8-digit SL mobile numbers', () {
      expect(PaymentScreen.validateSierraLeonePhone('+232 76 123 456'), isNull);
      expect(PaymentScreen.validateSierraLeonePhone('076123456'), isNull);
      expect(PaymentScreen.validateSierraLeonePhone('23231987654'), isNull);
      expect(PaymentScreen.validateSierraLeonePhone('78112233'), isNull);
    });

    test('rejects invalid or short phone numbers', () {
      expect(PaymentScreen.validateSierraLeonePhone('12345'), isNotNull);
      expect(PaymentScreen.validateSierraLeonePhone(''), isNotNull);
      expect(PaymentScreen.validateSierraLeonePhone('+14155552671'), isNotNull);
    });
  });
}
