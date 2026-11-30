enum AccountType {
  customer,
  restaurantOwner,
  business,
  staff,
  admin;

  static AccountType fromWire(String value) {
    switch (value) {
      case 'restaurant_owner':
        return AccountType.restaurantOwner;
      case 'business':
        return AccountType.business;
      case 'staff':
        return AccountType.staff;
      case 'admin':
        return AccountType.admin;
      default:
        return AccountType.customer;
    }
  }

  String toWire() {
    switch (this) {
      case AccountType.customer:
        return 'customer';
      case AccountType.restaurantOwner:
        return 'restaurant_owner';
      case AccountType.business:
        return 'business';
      case AccountType.staff:
        return 'staff';
      case AccountType.admin:
        return 'admin';
    }
  }
}

class UserProfile {
  const UserProfile({
    required this.id,
    required this.email,
    required this.fullName,
    required this.accountType,
    required this.onboardingCompleted,
    this.avatarUrl,
    this.phoneNumber,
    this.defaultCity = 'Freetown',
    this.defaultDistrict = 'Western Area Urban',
    this.status = 'active',
  });

  final String id;
  final String email;
  final String fullName;
  final AccountType accountType;
  final bool onboardingCompleted;
  final String? avatarUrl;
  final String? phoneNumber;
  final String defaultCity;
  final String defaultDistrict;
  final String status;

  factory UserProfile.fromJson(Map<String, dynamic> json) {
    return UserProfile(
      id: (json['_id'] ?? json['id'] ?? '').toString(),
      email: (json['email'] ?? '').toString(),
      fullName: (json['fullName'] ?? '').toString(),
      accountType: AccountType.fromWire((json['accountType'] ?? 'customer').toString()),
      onboardingCompleted: json['onboardingCompleted'] == true,
      avatarUrl: json['avatarUrl']?.toString(),
      phoneNumber: json['phoneNumber']?.toString(),
      defaultCity: (json['defaultCity'] ?? 'Freetown').toString(),
      defaultDistrict: (json['defaultDistrict'] ?? 'Western Area Urban').toString(),
      status: (json['status'] ?? 'active').toString(),
    );
  }
}

class RestaurantModel {
  const RestaurantModel({
    required this.id,
    required this.name,
    required this.description,
    required this.cuisineLabel,
    required this.address,
    required this.city,
    required this.district,
    required this.operatingHours,
    required this.isOpenNow,
    required this.supportsDelivery,
    required this.supportsDineIn,
    required this.supportsPreOrder,
    required this.allowsPartialTablePayment,
    required this.deliveryFeeMinor,
    required this.minimumOrderMinor,
    required this.estimatedDeliveryMinutes,
    required this.averageRating,
    required this.reviewCount,
    required this.verificationStatus,
    this.logoUrl,
    this.coverImageUrl,
    this.phone,
    this.isDemoSeed = false,
  });

  final String id;
  final String name;
  final String description;
  final String cuisineLabel;
  final String address;
  final String city;
  final String district;
  final String operatingHours;
  final bool isOpenNow;
  final bool supportsDelivery;
  final bool supportsDineIn;
  final bool supportsPreOrder;
  final bool allowsPartialTablePayment;
  final int deliveryFeeMinor;
  final int minimumOrderMinor;
  final int estimatedDeliveryMinutes;
  final double averageRating;
  final int reviewCount;
  final String verificationStatus;
  final String? logoUrl;
  final String? coverImageUrl;
  final String? phone;
  final bool isDemoSeed;

  bool get isApproved => verificationStatus == 'approved';

  factory RestaurantModel.fromJson(Map<String, dynamic> json) {
    return RestaurantModel(
      id: (json['_id'] ?? json['id'] ?? '').toString(),
      name: (json['name'] ?? '').toString(),
      description: (json['description'] ?? '').toString(),
      cuisineLabel: (json['cuisineLabel'] ?? 'Local Cuisine').toString(),
      address: (json['address'] ?? '').toString(),
      city: (json['city'] ?? 'Freetown').toString(),
      district: (json['district'] ?? 'Western Area Urban').toString(),
      operatingHours: (json['operatingHours'] ?? '08:00 - 22:00').toString(),
      isOpenNow: json['isOpenNow'] != false,
      supportsDelivery: json['supportsDelivery'] != false,
      supportsDineIn: json['supportsDineIn'] != false,
      supportsPreOrder: json['supportsPreOrder'] != false,
      allowsPartialTablePayment: json['allowsPartialTablePayment'] != false,
      deliveryFeeMinor: (json['deliveryFeeMinor'] as num?)?.toInt() ?? 2500,
      minimumOrderMinor: (json['minimumOrderMinor'] as num?)?.toInt() ?? 0,
      estimatedDeliveryMinutes: (json['estimatedDeliveryMinutes'] as num?)?.toInt() ?? 30,
      averageRating: (json['averageRating'] as num?)?.toDouble() ?? 0.0,
      reviewCount: (json['reviewCount'] as num?)?.toInt() ?? 0,
      verificationStatus: (json['verificationStatus'] ?? 'pending').toString(),
      logoUrl: json['logoUrl']?.toString(),
      coverImageUrl: json['coverImageUrl']?.toString(),
      phone: json['phone']?.toString(),
      isDemoSeed: json['isDemoSeed'] == true,
    );
  }
}

class FoodAddonModel {
  const FoodAddonModel({
    required this.id,
    required this.name,
    required this.priceMinor,
    this.isAvailable = true,
    this.maxQuantity = 3,
  });

  final String id;
  final String name;
  final int priceMinor;
  final bool isAvailable;
  final int maxQuantity;

  factory FoodAddonModel.fromJson(Map<String, dynamic> json) {
    return FoodAddonModel(
      id: (json['_id'] ?? json['id'] ?? '').toString(),
      name: (json['name'] ?? '').toString(),
      priceMinor: (json['priceMinor'] as num?)?.toInt() ?? 0,
      isAvailable: json['isAvailable'] != false,
      maxQuantity: (json['maxQuantity'] as num?)?.toInt() ?? 3,
    );
  }
}

class FoodItemModel {
  const FoodItemModel({
    required this.id,
    required this.restaurantId,
    required this.categoryName,
    required this.name,
    required this.description,
    required this.priceMinor,
    required this.isAvailable,
    required this.isSoldOut,
    this.imageUrl,
    this.restaurantName,
    this.restaurantCity,
    this.dietaryTags = const [],
    this.addons = const [],
    this.leadTimeHours,
    this.isPreOrderOnly = false,
  });

  final String id;
  final String restaurantId;
  final String categoryName;
  final String name;
  final String description;
  final int priceMinor;
  final bool isAvailable;
  final bool isSoldOut;
  final String? imageUrl;
  final String? restaurantName;
  final String? restaurantCity;
  final List<String> dietaryTags;
  final List<FoodAddonModel> addons;
  final int? leadTimeHours;
  final bool isPreOrderOnly;

  bool get canOrder => isAvailable && !isSoldOut;

  factory FoodItemModel.fromJson(Map<String, dynamic> json) {
    return FoodItemModel(
      id: (json['_id'] ?? json['id'] ?? '').toString(),
      restaurantId: (json['restaurantId'] ?? '').toString(),
      categoryName: (json['categoryName'] ?? 'Main').toString(),
      name: (json['name'] ?? '').toString(),
      description: (json['description'] ?? '').toString(),
      priceMinor: (json['priceMinor'] as num?)?.toInt() ?? 0,
      isAvailable: json['isAvailable'] != false,
      isSoldOut: json['isSoldOut'] == true,
      imageUrl: json['imageUrl']?.toString(),
      restaurantName: json['restaurantName']?.toString(),
      restaurantCity: json['restaurantCity']?.toString(),
      dietaryTags: (json['dietaryTags'] as List?)?.map((e) => e.toString()).toList() ?? const [],
      addons: (json['addons'] as List?)
              ?.map((e) => FoodAddonModel.fromJson(Map<String, dynamic>.from(e as Map)))
              .toList() ??
          const [],
      leadTimeHours: (json['leadTimeHours'] as num?)?.toInt(),
      isPreOrderOnly: json['isPreOrderOnly'] == true,
    );
  }
}

class CartLineItem {
  const CartLineItem({
    required this.id,
    required this.foodItem,
    required this.quantity,
    this.serverCartItemId,
    this.selectedAddons = const [],
    this.specialInstructions,
  });

  final String id;
  final FoodItemModel foodItem;
  final int quantity;
  final String? serverCartItemId;
  final List<FoodAddonModel> selectedAddons;
  final String? specialInstructions;

  int get unitTotalMinor =>
      foodItem.priceMinor +
      selectedAddons.fold<int>(0, (sum, a) => sum + a.priceMinor);

  int get lineTotalMinor => unitTotalMinor * quantity;
}

class OrderModel {
  const OrderModel({
    required this.id,
    required this.orderReference,
    required this.restaurantId,
    required this.restaurantName,
    required this.orderType,
    required this.status,
    required this.paymentStatus,
    required this.subtotalMinor,
    required this.deliveryFeeMinor,
    required this.serviceFeeMinor,
    required this.discountMinor,
    required this.totalAmountMinor,
    required this.createdAt,
    this.deliveryAddress,
    this.deliveryLatitude,
    this.deliveryLongitude,
    this.contactPhone,
    this.scheduledFor,
    this.customerName,
    this.deliveryConfirmationCode,
    this.escrowStatus,
    this.items = const [],
  });

  final String id;
  final String orderReference;
  final String restaurantId;
  final String restaurantName;
  final String orderType; // delivery | pre_order | dine_in
  final String status;
  final String paymentStatus;
  final int subtotalMinor;
  final int deliveryFeeMinor;
  final int serviceFeeMinor;
  final int discountMinor;
  final int totalAmountMinor;
  final int createdAt;
  final String? deliveryAddress;
  final double? deliveryLatitude;
  final double? deliveryLongitude;
  final String? contactPhone;
  final int? scheduledFor;
  final String? customerName;
  final String? deliveryConfirmationCode;
  final String? escrowStatus;
  final List<Map<String, dynamic>> items;

  String? get googleMapsPinUrl {
    if (deliveryLatitude == null || deliveryLongitude == null) return null;
    return 'https://www.google.com/maps/search/?api=1&query=${deliveryLatitude!.toStringAsFixed(6)},${deliveryLongitude!.toStringAsFixed(6)}';
  }

  factory OrderModel.fromJson(Map<String, dynamic> json) {
    return OrderModel(
      id: (json['_id'] ?? json['id'] ?? '').toString(),
      orderReference: (json['orderReference'] ?? '').toString(),
      restaurantId: (json['restaurantId'] ?? '').toString(),
      restaurantName: (json['restaurantName'] ?? 'Restaurant').toString(),
      orderType: (json['orderType'] ?? 'delivery').toString(),
      status: (json['status'] ?? 'pending').toString(),
      paymentStatus: (json['paymentStatus'] ?? 'unpaid').toString(),
      subtotalMinor: (json['subtotalMinor'] as num?)?.toInt() ?? 0,
      deliveryFeeMinor: (json['deliveryFeeMinor'] as num?)?.toInt() ?? 0,
      serviceFeeMinor: (json['serviceFeeMinor'] as num?)?.toInt() ?? 0,
      discountMinor: (json['discountMinor'] as num?)?.toInt() ?? 0,
      totalAmountMinor: (json['totalAmountMinor'] as num?)?.toInt() ?? 0,
      createdAt: (json['createdAt'] as num?)?.toInt() ?? 0,
      deliveryAddress: json['deliveryAddress']?.toString(),
      deliveryLatitude: (json['deliveryLatitude'] as num?)?.toDouble(),
      deliveryLongitude: (json['deliveryLongitude'] as num?)?.toDouble(),
      contactPhone: json['contactPhone']?.toString(),
      scheduledFor: (json['scheduledFor'] as num?)?.toInt(),
      customerName: json['customerName']?.toString(),
      deliveryConfirmationCode: json['deliveryConfirmationCode']?.toString(),
      escrowStatus: json['escrowStatus']?.toString(),
      items: (json['items'] as List?)
              ?.map((e) => Map<String, dynamic>.from(e as Map))
              .toList() ??
          const [],
    );
  }
}

class RestaurantTableModel {
  const RestaurantTableModel({
    required this.id,
    required this.restaurantId,
    required this.tableNumber,
    required this.qrToken,
    required this.capacity,
    this.label,
    this.activeSession,
  });

  final String id;
  final String restaurantId;
  final String tableNumber;
  final String qrToken;
  final int capacity;
  final String? label;
  final TableSessionModel? activeSession;

  factory RestaurantTableModel.fromJson(Map<String, dynamic> json) {
    return RestaurantTableModel(
      id: (json['_id'] ?? json['id'] ?? '').toString(),
      restaurantId: (json['restaurantId'] ?? '').toString(),
      tableNumber: (json['tableNumber'] ?? '').toString(),
      qrToken: (json['qrToken'] ?? '').toString(),
      capacity: (json['capacity'] as num?)?.toInt() ?? 4,
      label: json['label']?.toString(),
      activeSession: json['activeSession'] is Map
          ? TableSessionModel.fromJson(
              Map<String, dynamic>.from(json['activeSession'] as Map),
            )
          : null,
    );
  }
}

class TableSessionModel {
  const TableSessionModel({
    required this.id,
    required this.restaurantId,
    required this.tableId,
    required this.sessionCode,
    required this.status,
    this.subtotalAmountMinor = 0,
    this.serviceFeeMinor = 0,
    required this.totalAmountMinor,
    required this.paidAmountMinor,
    required this.outstandingAmountMinor,
    required this.allowsPartialPayment,
    this.items = const [],
  });

  final String id;
  final String restaurantId;
  final String tableId;
  final String sessionCode;
  final String status;
  final int subtotalAmountMinor;
  final int serviceFeeMinor;
  final int totalAmountMinor;
  final int paidAmountMinor;
  final int outstandingAmountMinor;
  final bool allowsPartialPayment;
  final List<Map<String, dynamic>> items;

  factory TableSessionModel.fromJson(
    Map<String, dynamic> json, {
    List<Map<String, dynamic>> items = const [],
  }) {
    final total = (json['totalAmountMinor'] as num?)?.toInt() ?? 0;
    final fee = (json['serviceFeeMinor'] as num?)?.toInt() ?? 0;
    return TableSessionModel(
      id: (json['_id'] ?? json['id'] ?? '').toString(),
      restaurantId: (json['restaurantId'] ?? '').toString(),
      tableId: (json['tableId'] ?? '').toString(),
      sessionCode: (json['sessionCode'] ?? '').toString(),
      status: (json['status'] ?? 'open').toString(),
      subtotalAmountMinor:
          (json['subtotalAmountMinor'] as num?)?.toInt() ?? (total - fee),
      serviceFeeMinor: fee,
      totalAmountMinor: total,
      paidAmountMinor: (json['paidAmountMinor'] as num?)?.toInt() ?? 0,
      outstandingAmountMinor: (json['outstandingAmountMinor'] as num?)?.toInt() ?? 0,
      allowsPartialPayment: json['allowsPartialPayment'] != false,
      items: items,
    );
  }
}

class PaymentRecordModel {
  const PaymentRecordModel({
    required this.id,
    required this.transactionReference,
    required this.provider,
    required this.isSimulated,
    required this.paymentMethodLabel,
    required this.amountMinor,
    required this.status,
    required this.createdAt,
    this.checkoutUrl,
    this.failureReason,
  });

  final String id;
  final String transactionReference;
  final String provider;
  final bool isSimulated;
  final String paymentMethodLabel;
  final int amountMinor;
  final String status;
  final int createdAt;
  final String? checkoutUrl;
  final String? failureReason;

  factory PaymentRecordModel.fromJson(Map<String, dynamic> json) {
    return PaymentRecordModel(
      id: (json['_id'] ?? json['id'] ?? '').toString(),
      transactionReference: (json['transactionReference'] ?? '').toString(),
      provider: (json['provider'] ?? 'dev_simulator').toString(),
      isSimulated: json['isSimulated'] != false,
      paymentMethodLabel: (json['paymentMethodLabel'] ?? '').toString(),
      amountMinor: (json['amountMinor'] as num?)?.toInt() ?? 0,
      status: (json['status'] ?? 'pending').toString(),
      createdAt: (json['createdAt'] as num?)?.toInt() ?? 0,
      checkoutUrl: json['providerCheckoutUrl']?.toString(),
      failureReason: json['failureReason']?.toString(),
    );
  }
}

class AiAssistantMessage {
  const AiAssistantMessage({
    required this.id,
    required this.isUser,
    required this.text,
    this.meals = const [],
    this.alternatives = const [],
    this.restaurants = const [],
    this.usedFallback = false,
  });

  final String id;
  final bool isUser;
  final String text;
  final List<FoodItemModel> meals;
  final List<FoodItemModel> alternatives;
  final List<RestaurantModel> restaurants;
  final bool usedFallback;
}
