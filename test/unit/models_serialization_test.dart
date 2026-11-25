import 'package:flutter_test/flutter_test.dart';
import 'package:choppay/core/constants/app_constants.dart';
import 'package:choppay/data/models/choppay_models.dart';

void main() {
  group('Sierra Leone domain constants', () {
    test('maps major Sierra Leonean cities to their districts', () {
      expect(AppConstants.cityToDistrict['Freetown'], 'Western Area Urban');
      expect(AppConstants.cityToDistrict['Bo'], 'Bo District');
      expect(AppConstants.cityToDistrict['Kenema'], 'Kenema District');
      expect(AppConstants.cityToDistrict['Makeni'], 'Bombali District');
    });

    test('formats every order lifecycle status clearly', () {
      expect(AppConstants.orderStatusLabel('pending'), 'Pending');
      expect(AppConstants.orderStatusLabel('confirmed'), 'Confirmed');
      expect(AppConstants.orderStatusLabel('preparing'), 'Preparing');
      expect(
        AppConstants.orderStatusLabel('ready_for_collection'),
        'Ready for Collection',
      );
      expect(
        AppConstants.orderStatusLabel('out_for_delivery'),
        'Out for Delivery',
      );
      expect(AppConstants.orderStatusLabel('completed'), 'Completed');
      expect(AppConstants.orderStatusLabel('cancelled'), 'Cancelled');
      expect(AppConstants.orderStatusLabel('rejected'), 'Rejected');
    });
  });

  group('Convex JSON model deserialization', () {
    test('parses RestaurantModel and verification status cleanly', () {
      final model = RestaurantModel.fromJson({
        '_id': 'rest_123',
        'name': 'Mama Salone Kitchen',
        'description': 'Authentic Freetown dishes',
        'cuisineLabel': 'Local & Sierra Leonean',
        'address': '42 Wilkinson Road',
        'city': 'Freetown',
        'district': 'Western Area Urban',
        'operatingHours': '08:00 - 22:00',
        'isOpenNow': true,
        'supportsDelivery': true,
        'supportsDineIn': true,
        'supportsPreOrder': true,
        'allowsPartialTablePayment': true,
        'deliveryFeeMinor': 2500,
        'minimumOrderMinor': 2000,
        'estimatedDeliveryMinutes': 25,
        'averageRating': 4.8,
        'reviewCount': 42,
        'verificationStatus': 'approved',
      });

      expect(model.id, 'rest_123');
      expect(model.isApproved, isTrue);
      expect(model.deliveryFeeMinor, 2500);
      expect(model.averageRating, 4.8);
    });

    test('parses TableSessionModel outstanding balance and partial payment flag', () {
      final session = TableSessionModel.fromJson({
        '_id': 'sess_01',
        'restaurantId': 'rest_123',
        'tableId': 'tbl_01',
        'sessionCode': 'TBL-20261124-AB12',
        'status': 'partially_paid',
        'totalAmountMinor': 15000,
        'paidAmountMinor': 5000,
        'outstandingAmountMinor': 10000,
        'allowsPartialPayment': true,
      });

      expect(session.outstandingAmountMinor, 10000);
      expect(session.allowsPartialPayment, isTrue);
      expect(session.status, 'partially_paid');
    });

    test('parses PaymentRecordModel distinguishing Monime vs Dev Simulator', () {
      final simPayment = PaymentRecordModel.fromJson({
        '_id': 'pay_01',
        'transactionReference': 'PAY-20261124-99AA',
        'provider': 'dev_simulator',
        'isSimulated': true,
        'paymentMethodLabel': '[SIMULATION] Orange Money SL',
        'amountMinor': 9500,
        'status': 'succeeded',
        'createdAt': 1795526233220,
      });

      expect(simPayment.isSimulated, isTrue);
      expect(simPayment.provider, 'dev_simulator');
      expect(simPayment.amountMinor, 9500);

      final livePayment = PaymentRecordModel.fromJson({
        '_id': 'pay_02',
        'transactionReference': 'PAY-20261124-77BB',
        'provider': 'monime',
        'isSimulated': false,
        'paymentMethodLabel': 'Monime Hosted Checkout',
        'amountMinor': 25000,
        'status': 'processing',
        'providerCheckoutUrl': 'https://checkout.monime.io/cs_123',
        'createdAt': 1795526233220,
      });

      expect(livePayment.isSimulated, isFalse);
      expect(livePayment.provider, 'monime');
      expect(livePayment.checkoutUrl, 'https://checkout.monime.io/cs_123');
    });
  });
}
