import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

/**
 * ChopPay Complete Relational Schema (34 Core Tables)
 *
 * Monetary values are ALWAYS stored as integer minor currency units (e.g., 10000 = NLe 100.00,
 * ISO currency code "SLE") to avoid floating-point arithmetic errors in financial calculations.
 * All timestamps are stored as UTC epoch milliseconds.
 */
export default defineSchema({
  // 1. User profiles linked to verified Google OAuth OIDC subject
  profiles: defineTable({
    authSubject: v.string(),
    email: v.string(),
    fullName: v.string(),
    avatarUrl: v.optional(v.string()),
    phoneNumber: v.optional(v.string()),
    accountType: v.union(
      v.literal("customer"),
      v.literal("restaurant_owner"),
      v.literal("business"),
      v.literal("staff"),
      v.literal("admin")
    ),
    onboardingCompleted: v.boolean(),
    termsAcceptedAt: v.optional(v.number()),
    privacyAcceptedAt: v.optional(v.number()),
    defaultCity: v.optional(v.string()),
    defaultDistrict: v.optional(v.string()),
    notificationPreferences: v.optional(
      v.object({
        orderUpdates: v.boolean(),
        paymentAlerts: v.boolean(),
        restaurantOffers: v.boolean(),
      })
    ),
    status: v.union(
      v.literal("active"),
      v.literal("suspended"),
      v.literal("deleted")
    ),
    isDemoSeed: v.optional(v.boolean()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_auth_subject", ["authSubject"])
    .index("by_email", ["email"])
    .index("by_account_type", ["accountType"])
    .index("by_status", ["status"]),

  // 2. Account types reference catalog
  account_types: defineTable({
    code: v.string(), // customer | restaurant_owner | business | staff | admin
    displayName: v.string(),
    description: v.string(),
    isPubliclySelectable: v.boolean(),
    createdAt: v.number(),
  }).index("by_code", ["code"]),

  // 3. Registered companies / businesses
  businesses: defineTable({
    ownerProfileId: v.id("profiles"),
    legalBusinessName: v.string(),
    tradingName: v.string(),
    registrationNumber: v.optional(v.string()),
    taxIdentificationNumber: v.optional(v.string()),
    representativeName: v.string(),
    representativePhone: v.optional(v.string()),
    representativeEmail: v.string(),
    businessAddress: v.string(),
    city: v.string(),
    district: v.string(),
    verificationStatus: v.union(
      v.literal("pending"),
      v.literal("approved"),
      v.literal("rejected"),
      v.literal("suspended")
    ),
    verificationNotes: v.optional(v.string()),
    verificationDocumentStorageId: v.optional(v.id("_storage")),
    verificationDocumentUrl: v.optional(v.string()),
    registrationPaymentReference: v.optional(v.string()),
    verifiedByProfileId: v.optional(v.id("profiles")),
    verifiedAt: v.optional(v.number()),
    isDemoSeed: v.optional(v.boolean()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_owner", ["ownerProfileId"])
    .index("by_verification_status", ["verificationStatus"]),

  // 4. Restaurants
  restaurants: defineTable({
    ownerProfileId: v.id("profiles"),
    businessId: v.optional(v.id("businesses")),
    name: v.string(),
    slug: v.string(),
    description: v.string(),
    cuisineCategoryId: v.optional(v.id("restaurant_categories")),
    cuisineLabel: v.string(),
    logoUrl: v.optional(v.string()),
    logoStorageId: v.optional(v.id("_storage")),
    coverImageUrl: v.optional(v.string()),
    coverStorageId: v.optional(v.id("_storage")),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
    address: v.string(),
    city: v.string(),
    district: v.string(),
    latitude: v.optional(v.number()),
    longitude: v.optional(v.number()),
    operatingHours: v.string(), // JSON or structured schedule e.g. "Mon-Sun 08:00-22:00"
    isOpenNow: v.boolean(),
    supportsDelivery: v.boolean(),
    supportsDineIn: v.boolean(),
    supportsPreOrder: v.boolean(),
    allowsPartialTablePayment: v.boolean(),
    deliveryFeeMinor: v.number(),
    minimumOrderMinor: v.number(),
    estimatedDeliveryMinutes: v.number(),
    currencyCode: v.string(), // "SLE" (display NLe)
    averageRating: v.number(),
    reviewCount: v.number(),
    verificationStatus: v.union(
      v.literal("pending"),
      v.literal("approved"),
      v.literal("rejected"),
      v.literal("suspended")
    ),
    verificationNotes: v.optional(v.string()),
    verificationDocumentStorageId: v.optional(v.id("_storage")),
    verificationDocumentUrl: v.optional(v.string()),
    registrationPaymentReference: v.optional(v.string()),
    verifiedByProfileId: v.optional(v.id("profiles")),
    verifiedAt: v.optional(v.number()),
    restaurantQrToken: v.optional(v.string()), // Restaurant-level QR token (lets dine-in customers pick a table)
    vendorType: v.optional(
      v.union(
        v.literal("restaurant"),
        v.literal("home_chef"),
        v.literal("caterer"),
        v.literal("food_company")
      )
    ),
    payoutProviderId: v.optional(
      v.union(v.literal("m17"), v.literal("m18"), v.literal("m13"))
    ), // Orange Money m17, AfriMoney (Africell) m18, or Q Money m13
    payoutAccountNumber: v.optional(v.string()), // Validated Sierra Leone +232 wallet for escrow payouts
    isDemoSeed: v.optional(v.boolean()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_owner", ["ownerProfileId"])
    .index("by_slug", ["slug"])
    .index("by_qr_token", ["restaurantQrToken"])
    .index("by_city", ["city"])
    .index("by_verification_status", ["verificationStatus"])
    .index("by_city_and_status", ["city", "verificationStatus"])
    .searchIndex("search_restaurants", {
      searchField: "name",
      filterFields: ["verificationStatus", "city", "supportsDelivery", "supportsDineIn", "supportsPreOrder"],
    }),

  // 5. Restaurant locations (multi-branch support)
  restaurant_locations: defineTable({
    restaurantId: v.id("restaurants"),
    branchName: v.string(),
    addressLine: v.string(),
    landmark: v.optional(v.string()),
    city: v.string(),
    district: v.string(),
    latitude: v.optional(v.number()),
    longitude: v.optional(v.number()),
    phone: v.optional(v.string()),
    isPrimary: v.boolean(),
    isActive: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_restaurant", ["restaurantId"])
    .index("by_city", ["city"]),

  // 6. Restaurant staff & RBAC permissions
  restaurant_staff: defineTable({
    restaurantId: v.id("restaurants"),
    profileId: v.id("profiles"),
    role: v.union(
      v.literal("owner"),
      v.literal("manager"),
      v.literal("cashier"),
      v.literal("order_manager"),
      v.literal("kitchen")
    ),
    permissions: v.object({
      canManageMenu: v.boolean(),
      canManageOrders: v.boolean(),
      canManageTables: v.boolean(),
      canViewFinancials: v.boolean(),
      canManageStaff: v.boolean(),
      canEditRestaurantSettings: v.boolean(),
    }),
    isActive: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_restaurant", ["restaurantId"])
    .index("by_profile", ["profileId"])
    .index("by_restaurant_and_profile", ["restaurantId", "profileId"]),

  // 7. System restaurant categories
  restaurant_categories: defineTable({
    name: v.string(),
    slug: v.string(),
    iconName: v.string(),
    sortOrder: v.number(),
    isActive: v.boolean(),
    createdAt: v.number(),
  })
    .index("by_slug", ["slug"])
    .index("by_sort", ["sortOrder"]),

  // 8. Per-restaurant food categories
  food_categories: defineTable({
    restaurantId: v.id("restaurants"),
    name: v.string(),
    description: v.optional(v.string()),
    sortOrder: v.number(),
    isActive: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_restaurant", ["restaurantId"]),

  // 9. Food items (menu meals)
  food_items: defineTable({
    restaurantId: v.id("restaurants"),
    foodCategoryId: v.optional(v.id("food_categories")),
    categoryName: v.string(),
    name: v.string(),
    description: v.string(),
    priceMinor: v.number(), // Integer minor units (10000 = NLe 100.00)
    currencyCode: v.string(), // "SLE"
    imageUrl: v.optional(v.string()),
    imageStorageId: v.optional(v.id("_storage")),
    dietaryTags: v.array(v.string()), // e.g., ["halal", "spicy", "vegetarian"]
    isAvailable: v.boolean(),
    isSoldOut: v.boolean(),
    isArchived: v.boolean(),
    preparationMinutes: v.optional(v.number()),
    leadTimeHours: v.optional(v.number()), // e.g. 48 or 72 for 2-3 day pre-order / custom dishes
    isPreOrderOnly: v.optional(v.boolean()),
    orderCount: v.number(),
    isDemoSeed: v.optional(v.boolean()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_restaurant", ["restaurantId"])
    .index("by_restaurant_and_available", ["restaurantId", "isAvailable", "isArchived"])
    .index("by_price", ["priceMinor"])
    .searchIndex("search_food_items", {
      searchField: "name",
      filterFields: ["restaurantId", "isAvailable", "isSoldOut", "isArchived"],
    }),

  // 10. Food item add-ons & customisations
  food_addons: defineTable({
    foodItemId: v.id("food_items"),
    restaurantId: v.id("restaurants"),
    name: v.string(),
    priceMinor: v.number(),
    isAvailable: v.boolean(),
    isRequired: v.boolean(),
    maxQuantity: v.number(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_food_item", ["foodItemId"])
    .index("by_restaurant", ["restaurantId"]),

  // 11. Physical restaurant tables with secure non-guessable QR tokens
  restaurant_tables: defineTable({
    restaurantId: v.id("restaurants"),
    tableNumber: v.string(),
    label: v.optional(v.string()),
    capacity: v.number(),
    qrToken: v.string(), // Cryptographically random opaque token (never contains secrets/credentials)
    isActive: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_restaurant", ["restaurantId"])
    .index("by_qr_token", ["qrToken"]),

  // 12. Active / historical dine-in table sessions
  table_sessions: defineTable({
    restaurantId: v.id("restaurants"),
    tableId: v.id("restaurant_tables"),
    openedByProfileId: v.optional(v.id("profiles")),
    closedByProfileId: v.optional(v.id("profiles")),
    sessionCode: v.string(),
    status: v.union(
      v.literal("open"),
      v.literal("partially_paid"),
      v.literal("paid"),
      v.literal("closed"),
      v.literal("cancelled")
    ),
    currencyCode: v.string(),
    subtotalAmountMinor: v.optional(v.number()),
    serviceFeeMinor: v.optional(v.number()), // 1.5% ChopPay platform service fee
    totalAmountMinor: v.number(),
    paidAmountMinor: v.number(),
    outstandingAmountMinor: v.number(),
    allowsPartialPayment: v.boolean(),
    version: v.number(), // Optimistic concurrency version counter
    openedAt: v.number(),
    closedAt: v.optional(v.number()),
    updatedAt: v.number(),
  })
    .index("by_table", ["tableId"])
    .index("by_restaurant", ["restaurantId"])
    .index("by_table_and_status", ["tableId", "status"])
    .index("by_restaurant_and_status", ["restaurantId", "status"]),

  // 13. Table orders linked to a table session (customer or staff initiated)
  table_orders: defineTable({
    tableSessionId: v.id("table_sessions"),
    restaurantId: v.id("restaurants"),
    tableId: v.id("restaurant_tables"),
    placedByProfileId: v.id("profiles"),
    placedByRole: v.union(v.literal("customer"), v.literal("staff")),
    status: v.union(
      v.literal("pending"),
      v.literal("confirmed"),
      v.literal("preparing"),
      v.literal("served"),
      v.literal("cancelled")
    ),
    subtotalMinor: v.number(),
    notes: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_session", ["tableSessionId"])
    .index("by_restaurant", ["restaurantId"]),

  // 14. Price-snapshotted items belonging to a table order
  table_order_items: defineTable({
    tableOrderId: v.id("table_orders"),
    tableSessionId: v.id("table_sessions"),
    foodItemId: v.id("food_items"),
    itemNameSnapshot: v.string(),
    unitPriceMinorSnapshot: v.number(),
    quantity: v.number(),
    addonsSnapshot: v.array(
      v.object({
        addonId: v.optional(v.id("food_addons")),
        name: v.string(),
        priceMinor: v.number(),
        quantity: v.number(),
      })
    ),
    lineTotalMinor: v.number(),
    specialInstructions: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_table_order", ["tableOrderId"])
    .index("by_session", ["tableSessionId"]),

  // 15. Customer active shopping cart (single restaurant enforced)
  carts: defineTable({
    customerProfileId: v.id("profiles"),
    restaurantId: v.id("restaurants"),
    updatedAt: v.number(),
    createdAt: v.number(),
  })
    .index("by_customer", ["customerProfileId"])
    .index("by_customer_and_restaurant", ["customerProfileId", "restaurantId"]),

  // 16. Shopping cart line items
  cart_items: defineTable({
    cartId: v.id("carts"),
    foodItemId: v.id("food_items"),
    quantity: v.number(),
    selectedAddons: v.array(
      v.object({
        addonId: v.id("food_addons"),
        name: v.string(),
        priceMinor: v.number(),
        quantity: v.number(),
      })
    ),
    specialInstructions: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_cart", ["cartId"]),

  // 17. Customer saved delivery addresses (Sierra Leone)
  customer_addresses: defineTable({
    customerProfileId: v.id("profiles"),
    label: v.string(), // e.g., "Home", "Office", "Fourah Bay College"
    addressLine: v.string(),
    landmark: v.optional(v.string()),
    city: v.string(),
    district: v.string(),
    phoneNumber: v.optional(v.string()),
    latitude: v.optional(v.number()),
    longitude: v.optional(v.number()),
    isDefault: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_customer", ["customerProfileId"]),

  // 18. Orders (Delivery, Pre-order, Dine-in)
  orders: defineTable({
    orderReference: v.string(), // e.g. CP-2026-000142
    customerProfileId: v.id("profiles"),
    restaurantId: v.id("restaurants"),
    orderType: v.union(
      v.literal("delivery"),
      v.literal("pre_order"),
      v.literal("dine_in")
    ),
    status: v.union(
      v.literal("pending"),
      v.literal("confirmed"),
      v.literal("preparing"),
      v.literal("ready_for_collection"),
      v.literal("out_for_delivery"),
      v.literal("completed"),
      v.literal("cancelled"),
      v.literal("rejected")
    ),
    paymentStatus: v.union(
      v.literal("unpaid"),
      v.literal("pending"),
      v.literal("partially_paid"),
      v.literal("paid"),
      v.literal("failed"),
      v.literal("refunded")
    ),
    currencyCode: v.string(),
    subtotalMinor: v.number(),
    deliveryFeeMinor: v.number(),
    serviceFeeMinor: v.number(),
    discountMinor: v.number(),
    totalAmountMinor: v.number(),
    deliveryAddress: v.optional(v.string()),
    deliveryCity: v.optional(v.string()),
    deliveryLatitude: v.optional(v.number()),
    deliveryLongitude: v.optional(v.number()),
    deliveryInstructions: v.optional(v.string()),
    contactPhone: v.optional(v.string()),
    scheduledFor: v.optional(v.number()), // Epoch ms for pre-orders
    tableId: v.optional(v.id("restaurant_tables")),
    tableSessionId: v.optional(v.id("table_sessions")),
    promotionId: v.optional(v.id("promotions")),
    rejectionReason: v.optional(v.string()),
    cancellationReason: v.optional(v.string()),
    estimatedReadyAt: v.optional(v.number()),
    // ChopPay Escrow & 6-Digit Secret Delivery Confirmation Code
    deliveryConfirmationCode: v.optional(v.string()), // Shown ONLY to customer & admin; entered by vendor on delivery
    escrowStatus: v.optional(
      v.union(
        v.literal("unpaid"),
        v.literal("held"),
        v.literal("delivery_proof_submitted"),
        v.literal("released"),
        v.literal("disputed"),
        v.literal("refunded")
      )
    ),
    deliveryConfirmedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_reference", ["orderReference"])
    .index("by_customer", ["customerProfileId"])
    .index("by_restaurant", ["restaurantId"])
    .index("by_restaurant_and_status", ["restaurantId", "status"])
    .index("by_status", ["status"])
    .index("by_table_session", ["tableSessionId"]),

  // 19. Order items (immutable price snapshot at purchase time)
  order_items: defineTable({
    orderId: v.id("orders"),
    foodItemId: v.id("food_items"),
    itemNameSnapshot: v.string(),
    unitPriceMinorSnapshot: v.number(),
    quantity: v.number(),
    addonsSnapshot: v.array(
      v.object({
        addonId: v.optional(v.id("food_addons")),
        name: v.string(),
        priceMinor: v.number(),
        quantity: v.number(),
      })
    ),
    lineTotalMinor: v.number(),
    specialInstructions: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_order", ["orderId"]),

  // 20. Order status transition history
  order_status_history: defineTable({
    orderId: v.id("orders"),
    fromStatus: v.optional(v.string()),
    toStatus: v.string(),
    changedByProfileId: v.id("profiles"),
    note: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_order", ["orderId"]),

  // 21. Payments (backend-authoritative amounts & strict idempotency)
  payments: defineTable({
    transactionReference: v.string(),
    idempotencyKey: v.string(),
    customerProfileId: v.id("profiles"),
    restaurantId: v.optional(v.id("restaurants")),
    orderId: v.optional(v.id("orders")),
    tableSessionId: v.optional(v.id("table_sessions")),
    provider: v.union(v.literal("monime"), v.literal("dev_simulator")),
    paymentChannel: v.optional(
      v.union(
        v.literal("orange_money"),
        v.literal("afrimoney"),
        v.literal("q_money"),
        v.literal("monime_checkout"),
        v.literal("dev_simulator")
      )
    ),
    monimeProviderId: v.optional(v.string()), // "m17" (Orange Money), "m18" (AfriMoney), "m13" (QMoney)
    customerPhoneNumber: v.optional(v.string()), // Validated Sierra Leone +232 mobile money number
    isSimulated: v.boolean(),
    paymentMethodLabel: v.string(),
    providerSessionId: v.optional(v.string()),
    providerCheckoutUrl: v.optional(v.string()),
    providerPaymentCode: v.optional(v.string()),
    providerUssdCode: v.optional(v.string()),
    amountMinor: v.number(),
    refundedAmountMinor: v.optional(v.number()),
    currencyCode: v.string(), // "SLE"
    status: v.union(
      v.literal("pending"),
      v.literal("processing"),
      v.literal("succeeded"),
      v.literal("failed"),
      v.literal("cancelled"),
      v.literal("expired"),
      v.literal("refunded"),
      v.literal("partially_refunded")
    ),
    expiresAt: v.optional(v.number()),
    failureReason: v.optional(v.string()),
    verifiedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_reference", ["transactionReference"])
    .index("by_idempotency_key", ["idempotencyKey"])
    .index("by_customer", ["customerProfileId"])
    .index("by_restaurant", ["restaurantId"])
    .index("by_order", ["orderId"])
    .index("by_table_session", ["tableSessionId"])
    .index("by_provider_session", ["providerSessionId"])
    .index("by_status", ["status"]),

  // 22. Payment webhook & callback event log (deduplicated)
  payment_events: defineTable({
    paymentId: v.optional(v.id("payments")),
    provider: v.string(),
    providerEventId: v.string(),
    eventType: v.string(),
    signatureVerified: v.boolean(),
    payloadJson: v.string(),
    processed: v.boolean(),
    processingError: v.optional(v.string()),
    receivedAt: v.number(),
  })
    .index("by_provider_event_id", ["providerEventId"])
    .index("by_payment", ["paymentId"]),

  // 23. Refunds
  refunds: defineTable({
    paymentId: v.id("payments"),
    orderId: v.optional(v.id("orders")),
    requestedByProfileId: v.id("profiles"),
    amountMinor: v.number(),
    currencyCode: v.string(),
    reason: v.string(),
    status: v.union(
      v.literal("pending"),
      v.literal("succeeded"),
      v.literal("failed")
    ),
    providerRefundId: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_payment", ["paymentId"])
    .index("by_status", ["status"]),

  // 24. Immutable digital receipts generated only after backend payment verification
  receipts: defineTable({
    receiptNumber: v.string(),
    paymentId: v.id("payments"),
    customerProfileId: v.id("profiles"),
    restaurantId: v.optional(v.id("restaurants")),
    orderId: v.optional(v.id("orders")),
    tableSessionId: v.optional(v.id("table_sessions")),
    restaurantNameSnapshot: v.string(),
    customerNameSnapshot: v.string(),
    amountPaidMinor: v.number(),
    currencyCode: v.string(),
    isSimulated: v.boolean(),
    itemsSummaryJson: v.string(),
    issuedAt: v.number(),
  })
    .index("by_receipt_number", ["receiptNumber"])
    .index("by_payment", ["paymentId"])
    .index("by_customer", ["customerProfileId"])
    .index("by_restaurant", ["restaurantId"]),

  // 25. Verified-buyer reviews
  reviews: defineTable({
    customerProfileId: v.id("profiles"),
    restaurantId: v.id("restaurants"),
    orderId: v.id("orders"),
    rating: v.number(), // 1..5
    comment: v.optional(v.string()),
    isFlagged: v.boolean(),
    isHidden: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_restaurant", ["restaurantId"])
    .index("by_customer", ["customerProfileId"])
    .index("by_order", ["orderId"]),

  // 26. Customer favourite restaurants
  favourites: defineTable({
    customerProfileId: v.id("profiles"),
    restaurantId: v.id("restaurants"),
    createdAt: v.number(),
  })
    .index("by_customer", ["customerProfileId"])
    .index("by_customer_and_restaurant", ["customerProfileId", "restaurantId"]),

  // 27. Notifications
  notifications: defineTable({
    profileId: v.id("profiles"),
    type: v.union(
      v.literal("order"),
      v.literal("payment"),
      v.literal("table"),
      v.literal("promotion"),
      v.literal("verification"),
      v.literal("system")
    ),
    title: v.string(),
    body: v.string(),
    relatedId: v.optional(v.string()),
    isRead: v.boolean(),
    createdAt: v.number(),
  })
    .index("by_profile", ["profileId"])
    .index("by_profile_and_read", ["profileId", "isRead"]),

  // 28. Controlled restaurant promotions (never intrusive third-party ads)
  promotions: defineTable({
    restaurantId: v.id("restaurants"),
    title: v.string(),
    description: v.string(),
    promoCode: v.optional(v.string()),
    discountType: v.union(v.literal("percentage"), v.literal("fixed_minor")),
    discountValue: v.number(), // e.g., 15 for 15% or 2500 for NLe 25.00
    minimumOrderMinor: v.number(),
    maxRedemptions: v.optional(v.number()),
    redemptionCount: v.number(),
    startsAt: v.number(),
    endsAt: v.number(),
    isActive: v.boolean(),
    createdByProfileId: v.id("profiles"),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_restaurant", ["restaurantId"])
    .index("by_promo_code", ["promoCode"])
    .index("by_active", ["isActive"]),

  // 29. Promotion redemptions
  promotion_redemptions: defineTable({
    promotionId: v.id("promotions"),
    customerProfileId: v.id("profiles"),
    orderId: v.id("orders"),
    discountAppliedMinor: v.number(),
    redeemedAt: v.number(),
  })
    .index("by_promotion", ["promotionId"])
    .index("by_customer_and_promotion", ["customerProfileId", "promotionId"]),

  // 30. AI Food Assistant conversations
  ai_conversations: defineTable({
    customerProfileId: v.id("profiles"),
    title: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_customer", ["customerProfileId"]),

  // 31. AI Food Assistant messages (grounded strictly in real database queries)
  ai_messages: defineTable({
    conversationId: v.id("ai_conversations"),
    customerProfileId: v.id("profiles"),
    sender: v.union(v.literal("user"), v.literal("assistant")),
    text: v.string(),
    extractedFiltersJson: v.optional(v.string()),
    matchedFoodItemIds: v.optional(v.array(v.id("food_items"))),
    matchedRestaurantIds: v.optional(v.array(v.id("restaurants"))),
    usedFallbackParser: v.optional(v.boolean()),
    createdAt: v.number(),
  }).index("by_conversation", ["conversationId"]),

  // 32. Business verification documents
  business_documents: defineTable({
    businessId: v.id("businesses"),
    uploadedByProfileId: v.id("profiles"),
    documentType: v.string(), // e.g. "business_registration", "tax_clearance", "owner_id"
    fileName: v.string(),
    storageId: v.id("_storage"),
    reviewStatus: v.union(
      v.literal("pending"),
      v.literal("approved"),
      v.literal("rejected")
    ),
    reviewNotes: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_business", ["businessId"]),

  // 33. Restaurant employee invitations
  employee_invitations: defineTable({
    restaurantId: v.id("restaurants"),
    invitedByProfileId: v.id("profiles"),
    inviteeEmail: v.string(),
    role: v.union(
      v.literal("manager"),
      v.literal("cashier"),
      v.literal("order_manager"),
      v.literal("kitchen")
    ),
    permissions: v.object({
      canManageMenu: v.boolean(),
      canManageOrders: v.boolean(),
      canManageTables: v.boolean(),
      canViewFinancials: v.boolean(),
      canManageStaff: v.boolean(),
      canEditRestaurantSettings: v.boolean(),
    }),
    inviteToken: v.string(),
    status: v.union(
      v.literal("pending"),
      v.literal("accepted"),
      v.literal("revoked"),
      v.literal("expired")
    ),
    expiresAt: v.number(),
    createdAt: v.number(),
  })
    .index("by_restaurant", ["restaurantId"])
    .index("by_email", ["inviteeEmail"])
    .index("by_token", ["inviteToken"]),

  // 34. Security, verification & administrative audit logs
  audit_logs: defineTable({
    actorProfileId: v.optional(v.id("profiles")),
    action: v.string(),
    entityType: v.string(),
    entityId: v.optional(v.string()),
    metadataJson: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_entity", ["entityType", "entityId"])
    .index("by_actor", ["actorProfileId"])
    .index("by_created_at", ["createdAt"]),

  // 35. Centralized Auditable Financial Transactions Ledger (Integer Minor Units)
  transactions: defineTable({
    transactionCode: v.string(), // Unique TXN-... identifier
    paymentId: v.id("payments"),
    paymentReference: v.string(),
    restaurantId: v.optional(v.id("restaurants")),
    customerProfileId: v.optional(v.id("profiles")),
    orderId: v.optional(v.id("orders")),
    tableSessionId: v.optional(v.id("table_sessions")),
    provider: v.string(), // "monime" | "dev_simulator"
    paymentMethod: v.string(), // "orange_money" | "q_money" | "monime_checkout" | "dev_simulator"
    currencyCode: v.string(), // "SLE"
    originalAmountMinor: v.number(),
    amountPaidMinor: v.number(),
    outstandingAmountMinor: v.number(),
    refundedAmountMinor: v.number(),
    status: v.union(
      v.literal("pending"),
      v.literal("processing"),
      v.literal("succeeded"),
      v.literal("failed"),
      v.literal("cancelled"),
      v.literal("expired"),
      v.literal("partially_paid"),
      v.literal("refunded"),
      v.literal("partially_refunded")
    ),
    providerReference: v.optional(v.string()),
    webhookVerified: v.boolean(),
    webhookEventId: v.optional(v.string()),
    isSimulated: v.boolean(),
    createdAt: v.number(),
    completedAt: v.optional(v.number()),
    updatedAt: v.number(),
  })
    .index("by_transaction_code", ["transactionCode"])
    .index("by_payment", ["paymentId"])
    .index("by_payment_reference", ["paymentReference"])
    .index("by_restaurant", ["restaurantId"])
    .index("by_customer", ["customerProfileId"])
    .index("by_order", ["orderId"])
    .index("by_table_session", ["tableSessionId"])
    .index("by_status", ["status"]),

  // 36. Immutable Financial Adjustments (Refunds, Reconciliations — never silently mutate settled records)
  transaction_adjustments: defineTable({
    transactionId: v.id("transactions"),
    paymentId: v.id("payments"),
    restaurantId: v.id("restaurants"),
    actorProfileId: v.id("profiles"),
    adjustmentType: v.union(
      v.literal("refund"),
      v.literal("partial_refund"),
      v.literal("reconciliation_note")
    ),
    amountMinor: v.number(),
    currencyCode: v.string(),
    reason: v.string(),
    providerReference: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_transaction", ["transactionId"])
    .index("by_restaurant", ["restaurantId"]),

  // 37. Transactional SMTP Email Notification Outbox (Deduplicated with Retry Backoff)
  email_outbox: defineTable({
    dedupeKey: v.string(),
    toEmail: v.string(),
    templateType: v.union(
      v.literal("registration"),
      v.literal("email_verification"),
      v.literal("password_recovery"),
      v.literal("order_confirmation"),
      v.literal("order_status_update"),
      v.literal("payment_success"),
      v.literal("payment_failed"),
      v.literal("payment_receipt"),
      v.literal("refund_notification"),
      v.literal("restaurant_onboarding"),
      v.literal("restaurant_approval"),
      v.literal("escrow_released"),
      v.literal("escrow_dispute"),
      v.literal("staff_invitation"),
      v.literal("account_alert"),
      v.literal("admin_login_otp")
    ),
    subject: v.string(),
    htmlBody: v.string(),
    textBody: v.string(),
    status: v.union(
      v.literal("queued"),
      v.literal("sent"),
      v.literal("failed"),
      v.literal("skipped_unconfigured")
    ),
    attempts: v.number(),
    maxAttempts: v.number(),
    nextRetryAt: v.optional(v.number()),
    lastError: v.optional(v.string()),
    providerMessageId: v.optional(v.string()),
    sentAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_dedupe_key", ["dedupeKey"])
    .index("by_status", ["status"])
    .index("by_recipient", ["toEmail"]),

  // 38. Server-Side Rate Limiting Windows
  rate_limits: defineTable({
    bucketKey: v.string(),
    windowStart: v.number(),
    count: v.number(),
    updatedAt: v.number(),
  }).index("by_bucket_key", ["bucketKey"]),

  // 39. ChopPay Escrow Vault Holds (Locks verified order funds until customer's 6-digit delivery code is confirmed)
  escrow_holds: defineTable({
    escrowCode: v.string(), // Unique ESC-... reference
    orderId: v.id("orders"),
    paymentId: v.id("payments"),
    restaurantId: v.id("restaurants"),
    customerProfileId: v.id("profiles"),
    currencyCode: v.string(), // "SLE"
    grossAmountMinor: v.number(),
    platformFeeMinor: v.number(),
    merchantNetMinor: v.number(),
    status: v.union(
      v.literal("held"),
      v.literal("delivery_proof_submitted"),
      v.literal("released"),
      v.literal("disputed"),
      v.literal("refunded")
    ),
    deliveryConfirmationCode: v.string(), // Secret 6-digit code shared ONLY with customer
    failedCodeAttempts: v.number(),
    expectedDeliveryAt: v.optional(v.number()), // Supports multi-day / 2-3+ day pre-orders
    cancellationCutoffAt: v.optional(v.number()), // Free cancel allowed only before this time & before "preparing"
    deliveryProofStorageId: v.optional(v.id("_storage")),
    deliveryProofUrl: v.optional(v.string()),
    deliveryProofNotes: v.optional(v.string()),
    deliveryProofSubmittedAt: v.optional(v.number()),
    autoReleaseAt: v.optional(v.number()), // 24h post-proof auto-release if customer does not dispute
    customerRefundedMinor: v.optional(v.number()), // Supports partial split settlements (e.g. 80/20 late cancel)
    heldAt: v.number(),
    releasedAt: v.optional(v.number()),
    confirmedByProfileId: v.optional(v.id("profiles")),
    disputeReason: v.optional(v.string()),
    disputedAt: v.optional(v.number()),
    resolvedByAdminId: v.optional(v.id("profiles")),
    resolutionNotes: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_escrow_code", ["escrowCode"])
    .index("by_order", ["orderId"])
    .index("by_payment", ["paymentId"])
    .index("by_restaurant", ["restaurantId"])
    .index("by_customer", ["customerProfileId"])
    .index("by_status", ["status"]),

  // 40. Per-Merchant Escrow & Available Payout Wallets (Integer Minor Units)
  merchant_wallets: defineTable({
    restaurantId: v.id("restaurants"),
    currencyCode: v.string(), // "SLE"
    heldEscrowMinor: v.number(), // Locked in ChopPay Escrow pending 6-digit code handover
    availableBalanceMinor: v.number(), // Released & withdrawable to vendor MoMo wallet
    totalReleasedMinor: v.number(),
    totalPaidOutMinor: v.number(),
    updatedAt: v.number(),
  }).index("by_restaurant", ["restaurantId"]),

  // 41. Merchant Escrow Withdrawal / Payout Requests (Orange Money m17 / AfriMoney m18 / Q Money m13)
  merchant_payouts: defineTable({
    payoutReference: v.string(), // POUT-...
    restaurantId: v.id("restaurants"),
    requestedByProfileId: v.id("profiles"),
    amountMinor: v.number(),
    currencyCode: v.string(), // "SLE"
    destinationProviderId: v.union(
      v.literal("m17"),
      v.literal("m18"),
      v.literal("m13")
    ),
    destinationPhoneNumber: v.string(), // E.164 +232XXXXXXXX
    providerPayoutId: v.optional(v.string()),
    status: v.union(
      v.literal("pending"),
      v.literal("processing"),
      v.literal("succeeded"),
      v.literal("failed")
    ),
    failureReason: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_restaurant", ["restaurantId"])
    .index("by_status", ["status"]),

  // 42. Dedicated Web Admin Credential Accounts (PBKDF2-SHA256 salted hashes; web-only)
  admin_web_accounts: defineTable({
    username: v.string(), // normalized lowercase (email address for OTP delivery)
    email: v.optional(v.string()), // optional explicit OTP email (defaults to username)
    displayName: v.string(),
    role: v.optional(
      v.union(
        v.literal("super_admin"),
        v.literal("support_admin"),
        v.literal("finance_admin")
      )
    ),
    passwordSalt: v.string(), // 16-byte random hex salt
    passwordHash: v.string(), // PBKDF2-SHA256 100,000-iteration hex hash
    failedAttempts: v.number(),
    lockedUntil: v.optional(v.number()),
    isActive: v.boolean(),
    createdByUsername: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_username", ["username"]),

  // 43. Dedicated Web Admin HttpOnly Cookie Sessions (SHA-256 hashed opaque tokens)
  admin_web_sessions: defineTable({
    tokenHash: v.string(),
    accountId: v.id("admin_web_accounts"),
    username: v.string(),
    displayName: v.string(),
    createdAt: v.number(),
    expiresAt: v.number(),
    revokedAt: v.optional(v.number()),
  })
    .index("by_token_hash", ["tokenHash"])
    .index("by_account", ["accountId"]),

  // 44. Dedicated Web Admin 2FA Login OTP Challenges (Salted SHA-256 hashes; single-use)
  admin_web_otp_challenges: defineTable({
    challengeTokenHash: v.string(),
    accountId: v.id("admin_web_accounts"),
    username: v.string(),
    destinationEmail: v.string(),
    otpSalt: v.string(),
    otpCodeHash: v.string(),
    failedAttempts: v.number(),
    resendCount: v.number(),
    lastSentAt: v.number(),
    expiresAt: v.number(),
    consumedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_challenge_hash", ["challengeTokenHash"])
    .index("by_account", ["accountId"]),

  // 45. Dynamic Platform Finance & Fee Settings (editable by Finance & Super Admin)
  platform_settings: defineTable({
    key: v.string(), // e.g. "finance_config"
    businessRegistrationFeeMinor: v.number(), // Integer minor units (e.g. 20000 = NLe 200.00, 0 = Free)
    platformServiceFeeBps: v.number(), // Basis points (150 = 1.50%)
    currencyCode: v.string(), // "SLE"
    updatedByAdmin: v.optional(v.string()),
    updatedAt: v.number(),
  }).index("by_key", ["key"]),
});
