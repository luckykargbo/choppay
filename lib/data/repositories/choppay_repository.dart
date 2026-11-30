import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:uuid/uuid.dart';
import '../../core/services/convex_client_service.dart';
import '../../core/services/google_auth_service.dart';
import '../models/choppay_models.dart';

final googleAuthServiceProvider = Provider<GoogleAuthService>((ref) {
  return GoogleAuthService();
});

final convexClientProvider = Provider<ConvexClientService>((ref) {
  final googleAuth = ref.watch(googleAuthServiceProvider);
  return ConvexClientService(
    onRefreshAuthToken: () => googleAuth.refreshIdTokenSilently(),
  );
});

final chopPayRepositoryProvider = Provider<ChopPayRepository>((ref) {
  return ChopPayRepository(ref.watch(convexClientProvider));
});

/// Unified repository talking directly to the Convex backend when configured.
/// Never hardcodes fake production data: when CONVEX_DEPLOYMENT_URL is unset,
/// returns clearly-labelled empty/sandbox responses so developers know backend config is needed.
class ChopPayRepository {
  ChopPayRepository(this._convex);

  final ConvexClientService _convex;
  final _uuid = const Uuid();

  bool get isBackendConnected => _convex.isConfigured;

  void setAuthToken(String? token) => _convex.setAuthToken(token);

  // ================= AUTH & PROFILES =================

  Future<UserProfile> syncGoogleProfile({
    String? fullName,
    String? avatarUrl,
  }) async {
    final res = await _convex.mutation('profiles:syncGoogleProfile', {
      if (fullName != null) 'fullName': fullName,
      if (avatarUrl != null) 'avatarUrl': avatarUrl,
    });
    return UserProfile.fromJson(Map<String, dynamic>.from(res as Map));
  }

  Future<Map<String, dynamic>?> getCurrentProfileBundle() async {
    final res = await _convex.query('profiles:getCurrentProfile');
    if (res == null) return null;
    return Map<String, dynamic>.from(res as Map);
  }

  Future<UserProfile> completeCustomerOnboarding({
    required String fullName,
    String? phoneNumber,
    required String defaultCity,
    required String defaultDistrict,
    required bool acceptedTerms,
  }) async {
    final res = await _convex.mutation('profiles:completeCustomerOnboarding', {
      'fullName': fullName,
      if (phoneNumber != null && phoneNumber.isNotEmpty) 'phoneNumber': phoneNumber,
      'defaultCity': defaultCity,
      'defaultDistrict': defaultDistrict,
      'acceptedTerms': acceptedTerms,
    });
    return UserProfile.fromJson(Map<String, dynamic>.from(res as Map));
  }

  Future<Map<String, dynamic>> completeRestaurantOnboarding({
    required String accountKind, // restaurant_owner | business
    required String ownerFullName,
    required String phoneNumber,
    required bool acceptedTerms,
    String? legalBusinessName,
    String? tradingName,
    String? registrationNumber,
    String? businessAddress,
    required String restaurantName,
    required String restaurantDescription,
    required String cuisineLabel,
    required String restaurantAddress,
    required String city,
    required String district,
    required String operatingHours,
    required bool supportsDelivery,
    required bool supportsDineIn,
    required bool supportsPreOrder,
    String? verificationDocumentStorageId,
    String? registrationPaymentReference,
  }) async {
    final res = await _convex.mutation('profiles:completeRestaurantOnboarding', {
      'accountKind': accountKind,
      'ownerFullName': ownerFullName,
      'phoneNumber': phoneNumber,
      'acceptedTerms': acceptedTerms,
      if (legalBusinessName != null && legalBusinessName.isNotEmpty)
        'legalBusinessName': legalBusinessName,
      if (tradingName != null && tradingName.isNotEmpty) 'tradingName': tradingName,
      if (registrationNumber != null && registrationNumber.isNotEmpty)
        'registrationNumber': registrationNumber,
      if (businessAddress != null && businessAddress.isNotEmpty)
        'businessAddress': businessAddress,
      'restaurantName': restaurantName,
      'restaurantDescription': restaurantDescription,
      'cuisineLabel': cuisineLabel,
      'restaurantAddress': restaurantAddress,
      'city': city,
      'district': district,
      'operatingHours': operatingHours,
      'supportsDelivery': supportsDelivery,
      'supportsDineIn': supportsDineIn,
      'supportsPreOrder': supportsPreOrder,
      if (verificationDocumentStorageId != null &&
          verificationDocumentStorageId.isNotEmpty)
        'verificationDocumentStorageId': verificationDocumentStorageId,
      if (registrationPaymentReference != null &&
          registrationPaymentReference.isNotEmpty)
        'registrationPaymentReference': registrationPaymentReference,
    });
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> getBusinessRegistrationFee() async {
    final res = await _convex.query('payments:getBusinessRegistrationFee', {});
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> initiateBusinessRegistrationPayment({
    required String businessName,
    required String paymentChannel,
    String? customerPhoneNumber,
    required String idempotencyKey,
  }) async {
    final res = await _convex.action('payments:initiateBusinessRegistrationPayment', {
      'businessName': businessName,
      'paymentChannel': paymentChannel,
      if (customerPhoneNumber != null && customerPhoneNumber.isNotEmpty)
        'customerPhoneNumber': customerPhoneNumber,
      'idempotencyKey': idempotencyKey,
    });
    return Map<String, dynamic>.from(res as Map);
  }

  // ================= DISCOVERY & MENUS =================

  Future<Map<String, dynamic>> getCustomerHomeData({String? city}) async {
    final res = await _convex.query('restaurants:getCustomerHomeData', {
      if (city != null) 'city': city,
    });
    return Map<String, dynamic>.from(res as Map);
  }

  Future<List<RestaurantModel>> discoverRestaurants({
    String? searchQuery,
    String? city,
    String? cuisine,
    bool? supportsDelivery,
    bool? supportsDineIn,
    bool? supportsPreOrder,
    bool? openOnly,
    String? sortBy,
  }) async {
    final res = await _convex.query('restaurants:discoverRestaurants', {
      if (searchQuery != null && searchQuery.isNotEmpty) 'searchQuery': searchQuery,
      if (city != null && city != 'All') 'city': city,
      if (cuisine != null && cuisine != 'All') 'cuisine': cuisine,
      if (supportsDelivery == true) 'supportsDelivery': true,
      if (supportsDineIn == true) 'supportsDineIn': true,
      if (supportsPreOrder == true) 'supportsPreOrder': true,
      if (openOnly == true) 'openOnly': true,
      if (sortBy != null) 'sortBy': sortBy,
    });
    return (res as List)
        .map((e) => RestaurantModel.fromJson(Map<String, dynamic>.from(e as Map)))
        .toList();
  }

  Future<Map<String, dynamic>> getRestaurantDetails(String restaurantId) async {
    final res = await _convex.query('restaurants:getRestaurantDetails', {
      'restaurantId': restaurantId,
    });
    return Map<String, dynamic>.from(res as Map);
  }

  Future<bool> toggleFavourite(String restaurantId) async {
    final res = await _convex.mutation('restaurants:toggleFavourite', {
      'restaurantId': restaurantId,
    });
    return (res as Map)['isFavourite'] == true;
  }

  Future<List<RestaurantModel>> listFavourites() async {
    final res = await _convex.query('restaurants:listFavourites');
    return (res as List)
        .map((e) => RestaurantModel.fromJson(Map<String, dynamic>.from(e as Map)))
        .toList();
  }

  Future<UserProfile> updateProfile({
    String? fullName,
    String? phoneNumber,
    String? defaultCity,
    String? defaultDistrict,
    String? avatarStorageId,
    bool removeAvatar = false,
  }) async {
    final res = await _convex.mutation('profiles:updateProfile', {
      if (fullName != null && fullName.isNotEmpty) 'fullName': fullName,
      if (phoneNumber != null) 'phoneNumber': phoneNumber,
      if (defaultCity != null && defaultCity.isNotEmpty) 'defaultCity': defaultCity,
      if (defaultDistrict != null && defaultDistrict.isNotEmpty)
        'defaultDistrict': defaultDistrict,
      if (avatarStorageId != null && avatarStorageId.isNotEmpty)
        'avatarStorageId': avatarStorageId,
      if (removeAvatar) 'removeAvatar': true,
    });
    return UserProfile.fromJson(Map<String, dynamic>.from(res as Map));
  }

  Future<List<Map<String, dynamic>>> listAddresses() async {
    final res = await _convex.query('profiles:listAddresses');
    return (res as List)
        .map((e) => Map<String, dynamic>.from(e as Map))
        .toList();
  }

  Future<void> saveAddress({
    required String label,
    required String addressLine,
    String? landmark,
    required String city,
    required String district,
    String? phoneNumber,
    bool isDefault = true,
  }) async {
    await _convex.mutation('profiles:saveAddress', {
      'label': label,
      'addressLine': addressLine,
      if (landmark != null && landmark.isNotEmpty) 'landmark': landmark,
      'city': city,
      'district': district,
      if (phoneNumber != null && phoneNumber.isNotEmpty) 'phoneNumber': phoneNumber,
      'isDefault': isDefault,
    });
  }

  Future<void> deleteAddress(String addressId) async {
    await _convex.mutation('profiles:deleteAddress', {'addressId': addressId});
  }

  Future<List<Map<String, dynamic>>> listNotifications() async {
    final res = await _convex.query('profiles:listNotifications');
    return (res as List)
        .map((e) => Map<String, dynamic>.from(e as Map))
        .toList();
  }

  Future<void> markNotificationRead(String notificationId) async {
    await _convex.mutation(
      'profiles:markNotificationRead',
      {'notificationId': notificationId},
    );
  }

  Future<void> openTableSession(String tableId) async {
    await _convex.mutation('tables:openTableSession', {'tableId': tableId});
  }

  Future<void> closeTableSession(
    String tableSessionId, {
    String? forceCloseWithBalanceNote,
  }) async {
    await _convex.mutation('tables:closeTableSession', {
      'tableSessionId': tableSessionId,
      if (forceCloseWithBalanceNote != null &&
          forceCloseWithBalanceNote.isNotEmpty)
        'forceCloseWithBalanceNote': forceCloseWithBalanceNote,
    });
  }

  Future<List<PaymentRecordModel>> listRestaurantTransactions(
    String restaurantId,
  ) async {
    final res = await _convex.query('payments:listRestaurantTransactions', {
      'restaurantId': restaurantId,
    });
    return (res as List)
        .map((e) => PaymentRecordModel.fromJson(Map<String, dynamic>.from(e as Map)))
        .toList();
  }

  Future<void> updateRestaurantSettings({
    required String restaurantId,
    bool? isOpenNow,
    bool? supportsDelivery,
    bool? supportsDineIn,
    bool? supportsPreOrder,
    bool? allowsPartialTablePayment,
    int? deliveryFeeMinor,
    String? operatingHours,
  }) async {
    await _convex.mutation('restaurants:updateRestaurantSettings', {
      'restaurantId': restaurantId,
      if (isOpenNow != null) 'isOpenNow': isOpenNow,
      if (supportsDelivery != null) 'supportsDelivery': supportsDelivery,
      if (supportsDineIn != null) 'supportsDineIn': supportsDineIn,
      if (supportsPreOrder != null) 'supportsPreOrder': supportsPreOrder,
      if (allowsPartialTablePayment != null)
        'allowsPartialTablePayment': allowsPartialTablePayment,
      if (deliveryFeeMinor != null) 'deliveryFeeMinor': deliveryFeeMinor,
      if (operatingHours != null) 'operatingHours': operatingHours,
    });
  }

  Future<List<Map<String, dynamic>>> listRestaurantPromotions(
    String restaurantId,
  ) async {
    final res = await _convex.query('restaurants:listRestaurantPromotions', {
      'restaurantId': restaurantId,
    });
    return (res as List<dynamic>)
        .map((e) => Map<String, dynamic>.from(e as Map))
        .toList();
  }

  Future<Map<String, dynamic>> createRestaurantPromotion({
    required String restaurantId,
    required String title,
    String? description,
    required String promoCode,
    required String discountType, // 'percentage' | 'fixed_minor'
    required int discountValue,
    required int minimumOrderMinor,
    required int validDays,
    int? maxRedemptions,
  }) async {
    final res = await _convex.mutation('restaurants:createRestaurantPromotion', {
      'restaurantId': restaurantId,
      'title': title,
      if (description != null && description.trim().isNotEmpty)
        'description': description.trim(),
      'promoCode': promoCode,
      'discountType': discountType,
      'discountValue': discountValue,
      'minimumOrderMinor': minimumOrderMinor,
      'validDays': validDays,
      if (maxRedemptions != null && maxRedemptions > 0)
        'maxRedemptions': maxRedemptions,
    });
    return Map<String, dynamic>.from(res as Map);
  }

  Future<void> toggleRestaurantPromotion({
    required String restaurantId,
    required String promotionId,
    required bool isActive,
  }) async {
    await _convex.mutation('restaurants:toggleRestaurantPromotion', {
      'restaurantId': restaurantId,
      'promotionId': promotionId,
      'isActive': isActive,
    });
  }

  // ================= AI FOOD ASSISTANT =================

  Future<Map<String, dynamic>> askFoodAssistant({
    required String prompt,
    String? conversationId,
  }) async {
    final res = await _convex.action('aiAssistant:askFoodAssistant', {
      'prompt': prompt,
      if (conversationId != null) 'conversationId': conversationId,
    });
    return Map<String, dynamic>.from(res as Map);
  }

  Future<List<Map<String, dynamic>>> getAiConversationMessages(
    String conversationId,
  ) async {
    final res = await _convex.query('aiAssistant:getConversationMessages', {
      'conversationId': conversationId,
    });
    return (res as List)
        .map((e) => Map<String, dynamic>.from(e as Map))
        .toList();
  }

  Future<void> clearAiConversations() async {
    await _convex.mutation('aiAssistant:clearConversations');
  }

  // ================= CART & ORDERS =================

  Future<Map<String, dynamic>?> getServerCart() async {
    final res = await _convex.query('cart:getCart');
    if (res == null) return null;
    return Map<String, dynamic>.from(res as Map);
  }

  Future<void> updateServerCartItemQuantity({
    required String cartItemId,
    required int quantity,
  }) async {
    await _convex.mutation('cart:updateCartItemQuantity', {
      'cartItemId': cartItemId,
      'quantity': quantity,
    });
  }

  Future<void> clearServerCart() async {
    await _convex.mutation('cart:clearCart');
  }

  Future<String?> addToCart({
    required String restaurantId,
    required String foodItemId,
    required int quantity,
    List<Map<String, dynamic>> selectedAddons = const [],
    String? specialInstructions,
    bool replaceExisting = false,
  }) async {
    final res = await _convex.mutation('cart:addToCart', {
      'restaurantId': restaurantId,
      'foodItemId': foodItemId,
      'quantity': quantity,
      'selectedAddons': selectedAddons,
      if (specialInstructions != null && specialInstructions.isNotEmpty)
        'specialInstructions': specialInstructions,
      'replaceExistingRestaurantCart': replaceExisting,
    });
    if (res is Map) return res['cartItemId']?.toString();
    return null;
  }

  Future<OrderModel> createOrderFromCart({
    required String orderType,
    String? deliveryAddress,
    String? deliveryCity,
    double? deliveryLatitude,
    double? deliveryLongitude,
    String? deliveryInstructions,
    String? contactPhone,
    int? scheduledFor,
    String? tableId,
    String? tableSessionId,
    String? promoCode,
  }) async {
    final res = await _convex.mutation('orders:createOrderFromCart', {
      'orderType': orderType,
      if (deliveryAddress != null) 'deliveryAddress': deliveryAddress,
      if (deliveryCity != null) 'deliveryCity': deliveryCity,
      if (deliveryLatitude != null) 'deliveryLatitude': deliveryLatitude,
      if (deliveryLongitude != null) 'deliveryLongitude': deliveryLongitude,
      if (deliveryInstructions != null) 'deliveryInstructions': deliveryInstructions,
      if (contactPhone != null) 'contactPhone': contactPhone,
      if (scheduledFor != null) 'scheduledFor': scheduledFor,
      if (tableId != null) 'tableId': tableId,
      if (tableSessionId != null) 'tableSessionId': tableSessionId,
      if (promoCode != null && promoCode.isNotEmpty) 'promoCode': promoCode,
    });
    return OrderModel.fromJson(Map<String, dynamic>.from(res as Map));
  }

  Future<List<OrderModel>> listCustomerOrders() async {
    final res = await _convex.query('orders:listCustomerOrders');
    return (res as List)
        .map((e) => OrderModel.fromJson(Map<String, dynamic>.from(e as Map)))
        .toList();
  }

  Future<Map<String, dynamic>> getOrderDetails(String orderId) async {
    final res = await _convex.query('orders:getOrderDetails', {'orderId': orderId});
    return Map<String, dynamic>.from(res as Map);
  }

  Future<void> submitReview({
    required String orderId,
    required int rating,
    String? comment,
  }) async {
    await _convex.mutation('orders:submitReview', {
      'orderId': orderId,
      'rating': rating,
      if (comment != null && comment.isNotEmpty) 'comment': comment,
    });
  }

  // ================= QR & TABLE SESSIONS =================

  Future<Map<String, dynamic>> validateTableQr(String qrToken) async {
    final res = await _convex.query('tables:validateTableQr', {'qrToken': qrToken});
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> addTableOrder({
    required String tableId,
    required String placedByRole,
    required List<Map<String, dynamic>> items,
    String? notes,
  }) async {
    final res = await _convex.mutation('tables:addTableOrder', {
      'tableId': tableId,
      'placedByRole': placedByRole,
      'items': items,
      if (notes != null && notes.isNotEmpty) 'notes': notes,
    });
    return Map<String, dynamic>.from(res as Map);
  }

  // ================= PAYMENTS (MONIME + DEV SIMULATOR) =================

  Future<Map<String, dynamic>> getPaymentProviderConfig() async {
    final res = await _convex.query('payments:getPaymentProviderConfig');
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> initiatePayment({
    String? orderId,
    String? tableSessionId,
    int? requestedPartialAmountMinor,
    String? paymentChannel, // orange_money | q_money | monime_checkout
    String? customerPhoneNumber,
    required String paymentMethodLabel,
    String? idempotencyKey,
  }) async {
    final res = await _convex.action('payments:initiatePayment', {
      if (orderId != null) 'orderId': orderId,
      if (tableSessionId != null) 'tableSessionId': tableSessionId,
      if (requestedPartialAmountMinor != null)
        'requestedPartialAmountMinor': requestedPartialAmountMinor,
      if (paymentChannel != null && paymentChannel.isNotEmpty)
        'paymentChannel': paymentChannel,
      if (customerPhoneNumber != null && customerPhoneNumber.isNotEmpty)
        'customerPhoneNumber': customerPhoneNumber,
      'idempotencyKey': idempotencyKey ?? _uuid.v4(),
      'paymentMethodLabel': paymentMethodLabel,
    });
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> verifyMonimePaymentStatus(
    String transactionReference,
  ) async {
    final res = await _convex.action('payments:verifyMonimePaymentStatus', {
      'transactionReference': transactionReference,
    });
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> issueRefund({
    required String paymentId,
    required int refundAmountMinor,
    required String reason,
  }) async {
    final res = await _convex.mutation('payments:issueRefund', {
      'paymentId': paymentId,
      'refundAmountMinor': refundAmountMinor,
      'reason': reason,
    });
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> getRestaurantLedger(String restaurantId) async {
    final res = await _convex.query('transactions:getRestaurantLedger', {
      'restaurantId': restaurantId,
    });
    return Map<String, dynamic>.from(res as Map);
  }

  Future<String> addReconciliationNote({
    required String transactionId,
    required String reason,
  }) async {
    final res = await _convex.mutation('transactions:addReconciliationNote', {
      'transactionId': transactionId,
      'reason': reason,
    });
    return res.toString();
  }

  Future<String> ensureRestaurantQrToken(String restaurantId) async {
    final res = await _convex.mutation('tables:ensureRestaurantQrToken', {
      'restaurantId': restaurantId,
    });
    return (res as Map)['restaurantQrToken'].toString();
  }

  Future<Map<String, dynamic>> completeSimulatedPayment({
    required String transactionReference,
    required String simulatedOutcome, // succeeded | failed | cancelled | pending
  }) async {
    final res = await _convex.mutation('payments:completeSimulatedPayment', {
      'transactionReference': transactionReference,
      'simulatedOutcome': simulatedOutcome,
    });
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> listCustomerPaymentsAndReceipts() async {
    final res = await _convex.query('payments:listCustomerPaymentsAndReceipts');
    return Map<String, dynamic>.from(res as Map);
  }

  // ================= RESTAURANT MANAGEMENT =================

  Future<Map<String, dynamic>> getRestaurantDashboardMetrics(String restaurantId) async {
    final res = await _convex.query('staff:getRestaurantDashboardMetrics', {
      'restaurantId': restaurantId,
    });
    return Map<String, dynamic>.from(res as Map);
  }

  Future<List<OrderModel>> listRestaurantOrders(String restaurantId, {String? status}) async {
    final res = await _convex.query('orders:listRestaurantOrders', {
      'restaurantId': restaurantId,
      if (status != null) 'status': status,
    });
    return (res as List)
        .map((e) => OrderModel.fromJson(Map<String, dynamic>.from(e as Map)))
        .toList();
  }

  Future<void> updateOrderStatus({
    required String orderId,
    required String nextStatus,
    String? reason,
  }) async {
    await _convex.mutation('orders:updateOrderStatus', {
      'orderId': orderId,
      'nextStatus': nextStatus,
      if (reason != null && reason.isNotEmpty) 'reason': reason,
    });
  }

  Future<void> createFoodCategory({
    required String restaurantId,
    required String name,
    String? description,
  }) async {
    await _convex.mutation('restaurants:createFoodCategory', {
      'restaurantId': restaurantId,
      'name': name,
      if (description != null && description.isNotEmpty)
        'description': description,
    });
  }

  Future<String> generateUploadUrl() async {
    final res = await _convex.mutation('restaurants:generateUploadUrl');
    return res.toString();
  }

  Future<RestaurantModel> updateRestaurantMedia({
    required String restaurantId,
    String? logoStorageId,
    String? coverStorageId,
    bool removeLogo = false,
    bool removeCover = false,
  }) async {
    final res = await _convex.mutation('restaurants:updateRestaurantMedia', {
      'restaurantId': restaurantId,
      if (logoStorageId != null) 'logoStorageId': logoStorageId,
      if (coverStorageId != null) 'coverStorageId': coverStorageId,
      if (removeLogo) 'removeLogo': true,
      if (removeCover) 'removeCover': true,
    });
    return RestaurantModel.fromJson(Map<String, dynamic>.from(res as Map));
  }

  Future<Map<String, dynamic>> getTableSessionDetailsForStaff({
    required String restaurantId,
    required String tableId,
  }) async {
    final res = await _convex.query('tables:getTableSessionDetailsForStaff', {
      'restaurantId': restaurantId,
      'tableId': tableId,
    });
    return Map<String, dynamic>.from(res as Map);
  }

  Future<void> upsertFoodItem({
    required String restaurantId,
    String? foodItemId,
    required String categoryName,
    required String name,
    required String description,
    required int priceMinor,
    String? imageUrl,
    String? imageStorageId,
    bool removeImage = false,
    required bool isAvailable,
    required bool isSoldOut,
    int? leadTimeHours,
    bool? isPreOrderOnly,
  }) async {
    await _convex.mutation('restaurants:upsertFoodItem', {
      'restaurantId': restaurantId,
      if (foodItemId != null) 'foodItemId': foodItemId,
      'categoryName': categoryName,
      'name': name,
      'description': description,
      'priceMinor': priceMinor,
      if (imageUrl != null && imageUrl.isNotEmpty) 'imageUrl': imageUrl,
      if (imageStorageId != null && imageStorageId.isNotEmpty)
        'imageStorageId': imageStorageId,
      if (removeImage) 'removeImage': true,
      'isAvailable': isAvailable,
      'isSoldOut': isSoldOut,
      if (leadTimeHours != null) 'leadTimeHours': leadTimeHours,
      if (isPreOrderOnly != null) 'isPreOrderOnly': isPreOrderOnly,
    });
  }

  Future<List<RestaurantTableModel>> listRestaurantTables(String restaurantId) async {
    final res = await _convex.query('tables:listRestaurantTables', {
      'restaurantId': restaurantId,
    });
    return (res as List)
        .map((e) => RestaurantTableModel.fromJson(Map<String, dynamic>.from(e as Map)))
        .toList();
  }

  Future<RestaurantTableModel> createTable({
    required String restaurantId,
    required String tableNumber,
    String? label,
    required int capacity,
  }) async {
    final res = await _convex.mutation('tables:createTable', {
      'restaurantId': restaurantId,
      'tableNumber': tableNumber,
      if (label != null && label.isNotEmpty) 'label': label,
      'capacity': capacity,
    });
    return RestaurantTableModel.fromJson(Map<String, dynamic>.from(res as Map));
  }

  Future<void> archiveFoodItem({
    required String restaurantId,
    required String foodItemId,
  }) async {
    await _convex.mutation('restaurants:archiveFoodItem', {
      'restaurantId': restaurantId,
      'foodItemId': foodItemId,
    });
  }

  Future<String> upsertFoodAddon({
    required String restaurantId,
    required String foodItemId,
    String? addonId,
    required String name,
    required int priceMinor,
    bool isAvailable = true,
    bool isRequired = false,
    int maxQuantity = 5,
  }) async {
    final res = await _convex.mutation('restaurants:upsertFoodAddon', {
      'restaurantId': restaurantId,
      'foodItemId': foodItemId,
      if (addonId != null) 'addonId': addonId,
      'name': name,
      'priceMinor': priceMinor,
      'isAvailable': isAvailable,
      'isRequired': isRequired,
      'maxQuantity': maxQuantity,
    });
    return res.toString();
  }

  Future<void> inviteEmployee({
    required String restaurantId,
    required String inviteeEmail,
    required String role,
  }) async {
    await _convex.mutation('staff:inviteEmployee', {
      'restaurantId': restaurantId,
      'inviteeEmail': inviteeEmail,
      'role': role,
    });
  }

  Future<Map<String, dynamic>> listRestaurantStaff(String restaurantId) async {
    final res = await _convex.query('staff:listRestaurantStaff', {
      'restaurantId': restaurantId,
    });
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> acceptEmployeeInvitation(String inviteToken) async {
    final res = await _convex.mutation('staff:acceptEmployeeInvitation', {
      'inviteToken': inviteToken,
    });
    return Map<String, dynamic>.from(res as Map);
  }

  Future<void> updateStaffPermissions({
    required String restaurantId,
    required String staffId,
    required String role,
    required Map<String, bool> permissions,
    required bool isActive,
  }) async {
    await _convex.mutation('staff:updateStaffPermissions', {
      'restaurantId': restaurantId,
      'staffId': staffId,
      'role': role,
      'permissions': permissions,
      'isActive': isActive,
    });
  }

  // ================= ADMIN =================

  Future<Map<String, dynamic>> getAdminOverview() async {
    final res = await _convex.query('admin:getAdminOverview');
    return Map<String, dynamic>.from(res as Map);
  }

  Future<List<RestaurantModel>> listAllRestaurantsForAdmin({String? statusFilter}) async {
    final res = await _convex.query('admin:listAllRestaurantsForAdmin', {
      if (statusFilter != null) 'statusFilter': statusFilter,
    });
    return (res as List)
        .map((e) => RestaurantModel.fromJson(Map<String, dynamic>.from(e as Map)))
        .toList();
  }

  Future<void> reviewRestaurantVerification({
    required String restaurantId,
    required String decision,
    String? notes,
  }) async {
    await _convex.mutation('admin:reviewRestaurantVerification', {
      'restaurantId': restaurantId,
      'decision': decision,
      if (notes != null && notes.isNotEmpty) 'notes': notes,
    });
  }

  Future<List<UserProfile>> listAllUsersForAdmin() async {
    final res = await _convex.query('admin:listAllUsersForAdmin');
    return (res as List)
        .map((e) => UserProfile.fromJson(Map<String, dynamic>.from(e as Map)))
        .toList();
  }

  Future<void> updateUserStatusByAdmin({
    required String profileId,
    required String status,
    String? reason,
  }) async {
    await _convex.mutation('admin:updateUserStatusByAdmin', {
      'profileId': profileId,
      'status': status,
      if (reason != null && reason.isNotEmpty) 'reason': reason,
    });
  }

  Future<List<PaymentRecordModel>> listAllTransactionsForAdmin({
    String? statusFilter,
  }) async {
    final res = await _convex.query('admin:listAllTransactionsForAdmin', {
      if (statusFilter != null && statusFilter != 'all')
        'statusFilter': statusFilter,
    });
    return (res as List)
        .map((e) => PaymentRecordModel.fromJson(Map<String, dynamic>.from(e as Map)))
        .toList();
  }

  Future<Map<String, dynamic>> getAdminTransactionsLedger({
    String? statusFilter,
  }) async {
    final res = await _convex.query('transactions:getAdminTransactionsLedger', {
      if (statusFilter != null && statusFilter != 'all')
        'statusFilter': statusFilter,
    });
    return Map<String, dynamic>.from(res as Map);
  }

  Future<List<Map<String, dynamic>>> listAllOrdersForAdmin({
    String? statusFilter,
  }) async {
    final res = await _convex.query('admin:listAllOrdersForAdmin', {
      if (statusFilter != null && statusFilter != 'all')
        'statusFilter': statusFilter,
    });
    return (res as List)
        .map((e) => Map<String, dynamic>.from(e as Map))
        .toList();
  }

  Future<List<Map<String, dynamic>>> listAllRefundsForAdmin() async {
    final res = await _convex.query('admin:listAllRefundsForAdmin');
    return (res as List)
        .map((e) => Map<String, dynamic>.from(e as Map))
        .toList();
  }

  Future<List<Map<String, dynamic>>> detectSuspiciousTransactionsForAdmin() async {
    final res = await _convex.query('admin:detectSuspiciousTransactionsForAdmin');
    return (res as List)
        .map((e) => Map<String, dynamic>.from(e as Map))
        .toList();
  }

  Future<List<Map<String, dynamic>>> listRecentEmailDeliveriesForAdmin() async {
    final res = await _convex.query('emailOutbox:listRecentEmailDeliveriesForAdmin');
    return (res as List)
        .map((e) => Map<String, dynamic>.from(e as Map))
        .toList();
  }

  Future<Map<String, dynamic>> getSmtpConfigStatusForAdmin() async {
    final res = await _convex.query('emailOutbox:getSmtpConfigStatusForAdmin');
    return Map<String, dynamic>.from(res as Map);
  }

  Future<List<Map<String, dynamic>>> listAuditLogs() async {
    final res = await _convex.query('admin:listAuditLogs');
    return (res as List)
        .map((e) => Map<String, dynamic>.from(e as Map))
        .toList();
  }

  Future<void> upsertSystemCategory({
    required String name,
    required String iconName,
    required int sortOrder,
  }) async {
    await _convex.mutation('admin:upsertSystemCategory', {
      'name': name,
      'iconName': iconName,
      'sortOrder': sortOrder,
    });
  }

  // ================= ESCROW VAULT, 6-DIGIT DELIVERY CODE & MERCHANT WALLETS =================

  Future<Map<String, dynamic>> confirmDeliveryWithCode({
    required String orderId,
    required String confirmationCode,
  }) async {
    final res = await _convex.mutation('escrow:confirmDeliveryWithCode', {
      'orderId': orderId,
      'confirmationCode': confirmationCode,
    });
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> raiseEscrowDispute({
    required String orderId,
    required String reason,
  }) async {
    final res = await _convex.mutation('escrow:raiseEscrowDispute', {
      'orderId': orderId,
      'reason': reason,
    });
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> cancelOrderWithEscrowPolicy({
    required String orderId,
    required String reason,
    bool acceptLateCancelSplit = false,
  }) async {
    final res = await _convex.mutation('escrow:cancelOrderWithEscrowPolicy', {
      'orderId': orderId,
      'reason': reason,
      if (acceptLateCancelSplit) 'acceptLateCancelSplit': true,
    });
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> submitDeliveryProofByVendor({
    required String orderId,
    required String notes,
    String? proofStorageId,
  }) async {
    final res = await _convex.mutation('escrow:submitDeliveryProofByVendor', {
      'orderId': orderId,
      'notes': notes,
      if (proofStorageId != null && proofStorageId.isNotEmpty)
        'proofStorageId': proofStorageId,
    });
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> resolveEscrowDisputeByAdmin({
    required String escrowId,
    required String decision, // release_to_merchant | refund_customer | partial_split
    int? merchantShareMinor,
    required String notes,
  }) async {
    final res = await _convex.mutation('escrow:resolveEscrowDisputeByAdmin', {
      'escrowId': escrowId,
      'decision': decision,
      if (merchantShareMinor != null) 'merchantShareMinor': merchantShareMinor,
      'notes': notes,
    });
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> getMerchantWalletAndEscrows(
    String restaurantId,
  ) async {
    final res = await _convex.query('escrow:getMerchantWalletAndEscrows', {
      'restaurantId': restaurantId,
    });
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> updateMerchantPayoutAccount({
    required String restaurantId,
    required String payoutProviderId, // m17 | m13
    required String payoutAccountNumber,
  }) async {
    final res = await _convex.mutation('escrow:updateMerchantPayoutAccount', {
      'restaurantId': restaurantId,
      'payoutProviderId': payoutProviderId,
      'payoutAccountNumber': payoutAccountNumber,
    });
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> requestMerchantPayout({
    required String restaurantId,
    required int amountMinor,
  }) async {
    final res = await _convex.mutation('escrow:requestMerchantPayout', {
      'restaurantId': restaurantId,
      'amountMinor': amountMinor,
    });
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> getAdminEscrowVault() async {
    final res = await _convex.query('escrow:getAdminEscrowVault');
    return Map<String, dynamic>.from(res as Map);
  }
}
