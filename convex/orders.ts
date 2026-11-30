import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import {
  enforceRateLimit,
  generateReference,
  requireProfile,
  requireRestaurantPermission,
  writeAuditLog,
} from "./lib/auth";

/**
 * Creates an order authoritatively from the customer's active cart (Delivery, Pre-order, or Dine-in).
 * All prices are read from the database and snapshotted at creation time.
 */
export const createOrderFromCart = mutation({
  args: {
    orderType: v.union(
      v.literal("delivery"),
      v.literal("pre_order"),
      v.literal("dine_in")
    ),
    deliveryAddress: v.optional(v.string()),
    deliveryCity: v.optional(v.string()),
    deliveryLatitude: v.optional(v.number()),
    deliveryLongitude: v.optional(v.number()),
    deliveryInstructions: v.optional(v.string()),
    contactPhone: v.optional(v.string()),
    scheduledFor: v.optional(v.number()),
    tableId: v.optional(v.id("restaurant_tables")),
    tableSessionId: v.optional(v.id("table_sessions")),
    promoCode: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const profile = await requireProfile(ctx);
    await enforceRateLimit(ctx, `order_create:${profile._id}`, 10, 60 * 1000);
    const now = Date.now();

    const cart = await ctx.db
      .query("carts")
      .withIndex("by_customer", (q) => q.eq("customerProfileId", profile._id))
      .first();
    if (!cart) {
      throw new ConvexError("EMPTY_CART: Your shopping cart is empty.");
    }

    const restaurant = await ctx.db.get(cart.restaurantId);
    if (!restaurant || restaurant.verificationStatus !== "approved") {
      throw new ConvexError(
        "RESTAURANT_UNAVAILABLE: Orders cannot be placed at suspended or unapproved restaurants."
      );
    }

    if (args.orderType === "delivery") {
      if (!restaurant.supportsDelivery) {
        throw new ConvexError("UNSUPPORTED_ORDER_TYPE: This restaurant does not offer delivery.");
      }
      if (!args.deliveryAddress?.trim()) {
        throw new ConvexError("VALIDATION_ERROR: Delivery address is required.");
      }
    }
    if (args.orderType === "pre_order") {
      if (!restaurant.supportsPreOrder) {
        throw new ConvexError("UNSUPPORTED_ORDER_TYPE: This restaurant does not accept pre-orders.");
      }
      if (!args.scheduledFor || args.scheduledFor <= now + 15 * 60 * 1000) {
        throw new ConvexError(
          "VALIDATION_ERROR: Pre-order time must be at least 15 minutes in the future."
        );
      }
    }
    if (args.orderType === "dine_in" && !restaurant.supportsDineIn) {
      throw new ConvexError("UNSUPPORTED_ORDER_TYPE: This restaurant does not offer dine-in.");
    }

    const cartItems = await ctx.db
      .query("cart_items")
      .withIndex("by_cart", (q) => q.eq("cartId", cart._id))
      .collect();

    if (cartItems.length === 0) {
      throw new ConvexError("EMPTY_CART: Add at least one meal before checkout.");
    }

    let subtotalMinor = 0;
    let maxLeadTimeHours = 0;
    let hasPreOrderOnlyItem = false;
    const snapshots = [];

    for (const ci of cartItems) {
      const food = await ctx.db.get(ci.foodItemId);
      if (
        !food ||
        food.restaurantId !== restaurant._id ||
        !food.isAvailable ||
        food.isSoldOut ||
        food.isArchived
      ) {
        throw new ConvexError(
          `ITEM_UNAVAILABLE: "${food?.name ?? "Meal"}" is no longer available.`
        );
      }

      if (food.leadTimeHours && food.leadTimeHours > maxLeadTimeHours) {
        maxLeadTimeHours = food.leadTimeHours;
      }
      if (food.isPreOrderOnly) {
        hasPreOrderOnlyItem = true;
      }

      const addonsSnapshot = [];
      let addonsUnitMinor = 0;
      for (const a of ci.selectedAddons) {
        const dbAddon = await ctx.db.get(a.addonId);
        if (!dbAddon || !dbAddon.isAvailable) {
          throw new ConvexError(`ADDON_UNAVAILABLE: "${a.name}" is no longer available.`);
        }
        addonsUnitMinor += dbAddon.priceMinor * a.quantity;
        addonsSnapshot.push({
          addonId: dbAddon._id,
          name: dbAddon.name,
          priceMinor: dbAddon.priceMinor,
          quantity: a.quantity,
        });
      }

      const lineTotalMinor = (food.priceMinor + addonsUnitMinor) * ci.quantity;
      subtotalMinor += lineTotalMinor;
      snapshots.push({
        foodItemId: food._id,
        itemNameSnapshot: food.name,
        unitPriceMinorSnapshot: food.priceMinor,
        quantity: ci.quantity,
        addonsSnapshot,
        lineTotalMinor,
        specialInstructions: ci.specialInstructions,
      });
    }

    // Enforce 1-3+ day pre-order lead time for custom / made-to-order dishes
    if ((hasPreOrderOnlyItem || maxLeadTimeHours >= 24) && args.orderType !== "pre_order") {
      throw new ConvexError(
        `PRE_ORDER_REQUIRED: Selected food requires at least ${Math.ceil(maxLeadTimeHours / 24)} day(s) notice. Please select Pre-Order.`
      );
    }
    if (args.orderType === "pre_order" && maxLeadTimeHours > 0) {
      const minScheduled = now + maxLeadTimeHours * 60 * 60 * 1000;
      if (!args.scheduledFor || args.scheduledFor < minScheduled) {
        throw new ConvexError(
          `LEAD_TIME_REQUIRED: This meal requires at least ${maxLeadTimeHours} hours (${(
            maxLeadTimeHours / 24
          ).toFixed(1)} days) preparation notice.`
        );
      }
    }

    if (subtotalMinor < restaurant.minimumOrderMinor) {
      throw new ConvexError(
        `MINIMUM_ORDER: Minimum order is NLe ${(restaurant.minimumOrderMinor / 100).toFixed(2)}.`
      );
    }

    const deliveryFeeMinor =
      args.orderType === "delivery" ||
      (args.orderType === "pre_order" && Boolean(args.deliveryAddress?.trim()))
        ? restaurant.deliveryFeeMinor
        : 0;
    const serviceFeeMinor = Math.round(subtotalMinor * 0.015); // 1.5% transparent ChopPay platform fee in integer minor units

    // Optional promotion validation
    let discountMinor = 0;
    let appliedPromotionId = undefined;
    if (args.promoCode?.trim()) {
      const promo = await ctx.db
        .query("promotions")
        .withIndex("by_promo_code", (q) =>
          q.eq("promoCode", args.promoCode!.trim().toUpperCase())
        )
        .first();
      if (
        promo &&
        promo.restaurantId === restaurant._id &&
        promo.isActive &&
        promo.startsAt <= now &&
        promo.endsAt >= now &&
        subtotalMinor >= promo.minimumOrderMinor &&
        (!promo.maxRedemptions || promo.redemptionCount < promo.maxRedemptions)
      ) {
        discountMinor =
          promo.discountType === "percentage"
            ? Math.min(subtotalMinor, Math.round((subtotalMinor * promo.discountValue) / 100))
            : Math.min(subtotalMinor, promo.discountValue);
        appliedPromotionId = promo._id;
      }
    }

    const totalAmountMinor = Math.max(
      0,
      subtotalMinor + deliveryFeeMinor + serviceFeeMinor - discountMinor
    );

    const orderReference = generateReference("CP");
    const orderId = await ctx.db.insert("orders", {
      orderReference,
      customerProfileId: profile._id,
      restaurantId: restaurant._id,
      orderType: args.orderType,
      status: "pending",
      paymentStatus: "unpaid",
      currencyCode: restaurant.currencyCode,
      subtotalMinor,
      deliveryFeeMinor,
      serviceFeeMinor,
      discountMinor,
      totalAmountMinor,
      deliveryAddress: args.deliveryAddress?.trim(),
      deliveryCity: args.deliveryCity?.trim(),
      deliveryLatitude: args.deliveryLatitude,
      deliveryLongitude: args.deliveryLongitude,
      deliveryInstructions: args.deliveryInstructions?.trim(),
      contactPhone: args.contactPhone?.trim() ?? profile.phoneNumber,
      scheduledFor: args.scheduledFor,
      tableId: args.tableId,
      tableSessionId: args.tableSessionId,
      promotionId: appliedPromotionId,
      createdAt: now,
      updatedAt: now,
    });

    for (const snap of snapshots) {
      await ctx.db.insert("order_items", {
        orderId,
        ...snap,
        createdAt: now,
      });
    }

    await ctx.db.insert("order_status_history", {
      orderId,
      toStatus: "pending",
      changedByProfileId: profile._id,
      note: "Order created",
      createdAt: now,
    });

    if (appliedPromotionId) {
      const promo = (await ctx.db.get(appliedPromotionId))!;
      await ctx.db.patch(appliedPromotionId, {
        redemptionCount: promo.redemptionCount + 1,
        updatedAt: now,
      });
      await ctx.db.insert("promotion_redemptions", {
        promotionId: appliedPromotionId,
        customerProfileId: profile._id,
        orderId,
        discountAppliedMinor: discountMinor,
        redeemedAt: now,
      });
    }

    // Clear cart after order snapshot
    for (const ci of cartItems) {
      await ctx.db.delete(ci._id);
    }
    await ctx.db.delete(cart._id);

    await writeAuditLog(ctx, {
      actorProfileId: profile._id,
      action: "order.created",
      entityType: "orders",
      entityId: orderId,
      metadata: { orderReference, totalAmountMinor, orderType: args.orderType },
    });

    // IMPORTANT: Do NOT email an order confirmation or receipt while paymentStatus is "unpaid".
    // Verified Order Confirmation, Digital Receipt, and the 6-digit Escrow Delivery Code are
    // dispatched strictly inside `payments.ts` AFTER payment succeeds.

    return await ctx.db.get(orderId);
  },
});

export const listCustomerOrders = query({
  args: {},
  handler: async (ctx) => {
    const profile = await requireProfile(ctx);
    const orders = await ctx.db
      .query("orders")
      .withIndex("by_customer", (q) => q.eq("customerProfileId", profile._id))
      .order("desc")
      .take(50);

    return await Promise.all(
      orders.map(async (order) => {
        const restaurant = await ctx.db.get(order.restaurantId);
        const items = await ctx.db
          .query("order_items")
          .withIndex("by_order", (q) => q.eq("orderId", order._id))
          .collect();
        return {
          ...order,
          restaurantName: restaurant?.name ?? "Restaurant",
          restaurantLogoUrl: restaurant?.logoUrl,
          items,
        };
      })
    );
  },
});

export const getOrderDetails = query({
  args: { orderId: v.id("orders") },
  handler: async (ctx, args) => {
    const profile = await requireProfile(ctx);
    const order = await ctx.db.get(args.orderId);
    if (!order) throw new ConvexError("NOT_FOUND: Order not found.");

    // Enforce row-level ownership / restaurant staff / admin access
    if (
      order.customerProfileId !== profile._id &&
      profile.accountType !== "admin"
    ) {
      await requireRestaurantPermission(ctx, order.restaurantId, "canManageOrders");
    }

    const restaurant = await ctx.db.get(order.restaurantId);
    const items = await ctx.db
      .query("order_items")
      .withIndex("by_order", (q) => q.eq("orderId", order._id))
      .collect();
    const statusHistory = await ctx.db
      .query("order_status_history")
      .withIndex("by_order", (q) => q.eq("orderId", order._id))
      .collect();
    const payments = await ctx.db
      .query("payments")
      .withIndex("by_order", (q) => q.eq("orderId", order._id))
      .collect();
    const rawEscrow = await ctx.db
      .query("escrow_holds")
      .withIndex("by_order", (q) => q.eq("orderId", order._id))
      .unique();

    // STRICT SECURITY: NEVER reveal the 6-digit deliveryConfirmationCode to vendors/staff!
    const canSeeSecretCode =
      order.customerProfileId === profile._id || profile.accountType === "admin";
    const safeOrder = canSeeSecretCode
      ? order
      : { ...order, deliveryConfirmationCode: undefined };
    const safeEscrow = rawEscrow
      ? canSeeSecretCode
        ? rawEscrow
        : { ...rawEscrow, deliveryConfirmationCode: undefined }
      : null;

    return {
      order: safeOrder,
      restaurant,
      items,
      statusHistory,
      payments,
      escrow: safeEscrow,
    };
  },
});

export const listRestaurantOrders = query({
  args: {
    restaurantId: v.id("restaurants"),
    status: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireRestaurantPermission(ctx, args.restaurantId, "canManageOrders");
    let orders = await ctx.db
      .query("orders")
      .withIndex("by_restaurant", (q) => q.eq("restaurantId", args.restaurantId))
      .order("desc")
      .take(100);

    if (args.status && args.status !== "all") {
      orders = orders.filter((o) => o.status === args.status);
    }

    return await Promise.all(
      orders.map(async (order) => {
        const customer = await ctx.db.get(order.customerProfileId);
        const items = await ctx.db
          .query("order_items")
          .withIndex("by_order", (q) => q.eq("orderId", order._id))
          .collect();
        // STRICT SECURITY: Redact customer's 6-digit secret delivery code from vendor order lists
        return {
          ...order,
          deliveryConfirmationCode: undefined,
          customerName: customer?.fullName ?? "Customer",
          items,
        };
      })
    );
  },
});

export const updateOrderStatus = mutation({
  args: {
    orderId: v.id("orders"),
    nextStatus: v.union(
      v.literal("confirmed"),
      v.literal("preparing"),
      v.literal("ready_for_collection"),
      v.literal("out_for_delivery"),
      v.literal("completed"),
      v.literal("rejected"),
      v.literal("cancelled")
    ),
    reason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const order = await ctx.db.get(args.orderId);
    if (!order) throw new ConvexError("NOT_FOUND: Order not found.");

    const { profile, restaurant } = await requireRestaurantPermission(
      ctx,
      order.restaurantId,
      "canManageOrders"
    );

    if (args.nextStatus === "rejected" && !args.reason?.trim()) {
      throw new ConvexError("VALIDATION_ERROR: Rejection reason is required.");
    }

    // Anti-waste kitchen guard: delivery & pre-order kitchens must NEVER accept or cook
    // an order before customer funds are verified and locked in ChopPay Escrow.
    // (Dine-in table sessions settle at the table via QR and are allowed while unpaid.)
    const isFulfillmentTransition =
      args.nextStatus === "confirmed" ||
      args.nextStatus === "preparing" ||
      args.nextStatus === "ready_for_collection" ||
      args.nextStatus === "out_for_delivery" ||
      args.nextStatus === "completed";
    if (
      isFulfillmentTransition &&
      order.orderType !== "dine_in" &&
      order.paymentStatus !== "paid"
    ) {
      throw new ConvexError(
        "PAYMENT_REQUIRED: Customer has not paid into ChopPay Escrow yet. Do not accept or prepare this order until payment is verified."
      );
    }

    const now = Date.now();
    await ctx.db.patch(order._id, {
      status: args.nextStatus,
      ...(args.nextStatus === "rejected"
        ? { rejectionReason: args.reason?.trim() }
        : {}),
      ...(args.nextStatus === "cancelled"
        ? { cancellationReason: args.reason?.trim() }
        : {}),
      updatedAt: now,
    });

    await ctx.db.insert("order_status_history", {
      orderId: order._id,
      fromStatus: order.status,
      toStatus: args.nextStatus,
      changedByProfileId: profile._id,
      note: args.reason?.trim(),
      createdAt: now,
    });

    await ctx.db.insert("notifications", {
      profileId: order.customerProfileId,
      type: "order",
      title: `Order ${order.orderReference} updated`,
      body: `${restaurant.name} marked your order as ${args.nextStatus.replace(/_/g, " ")}.`,
      relatedId: order._id,
      isRead: false,
      createdAt: now,
    });

    const customer = await ctx.db.get(order.customerProfileId);
    if (customer?.email) {
      await ctx.scheduler.runAfter(0, internal.emailOutbox.enqueueEmail, {
        dedupeKey: `order_status_${order._id}_${args.nextStatus}`,
        toEmail: customer.email,
        templateType: "order_status_update",
        subject: `ChopPay Order ${order.orderReference}: ${args.nextStatus.replace(/_/g, " ")}`,
        textBody: `${restaurant.name} updated your order ${order.orderReference} status to ${args.nextStatus.replace(/_/g, " ")}.${args.reason ? ` Note: ${args.reason}` : ""}`,
        htmlBody: `<p><strong>${restaurant.name}</strong> updated order <strong>${order.orderReference}</strong> to <strong>${args.nextStatus.replace(/_/g, " ")}</strong>.</p>`,
      });
    }

    return await ctx.db.get(order._id);
  },
});

/**
 * Submit a verified-buyer restaurant review.
 * Requires a completed order at that restaurant and prevents duplicate reviews per order.
 */
export const submitReview = mutation({
  args: {
    orderId: v.id("orders"),
    rating: v.number(),
    comment: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const profile = await requireProfile(ctx);
    if (!Number.isInteger(args.rating) || args.rating < 1 || args.rating > 5) {
      throw new ConvexError("VALIDATION_ERROR: Rating must be an integer between 1 and 5.");
    }

    const order = await ctx.db.get(args.orderId);
    if (!order || order.customerProfileId !== profile._id) {
      throw new ConvexError("FORBIDDEN: You can only review your own orders.");
    }
    if (order.status !== "completed") {
      throw new ConvexError(
        "VALIDATION_ERROR: You can only review a restaurant after your order is completed."
      );
    }

    const existing = await ctx.db
      .query("reviews")
      .withIndex("by_order", (q) => q.eq("orderId", args.orderId))
      .first();
    if (existing) {
      throw new ConvexError("DUPLICATE_REVIEW: You have already reviewed this order.");
    }

    const now = Date.now();
    const reviewId = await ctx.db.insert("reviews", {
      customerProfileId: profile._id,
      restaurantId: order.restaurantId,
      orderId: order._id,
      rating: args.rating,
      comment: args.comment?.trim(),
      isFlagged: false,
      isHidden: false,
      createdAt: now,
      updatedAt: now,
    });

    // Recalculate restaurant rating aggregate accurately
    const allReviews = await ctx.db
      .query("reviews")
      .withIndex("by_restaurant", (q) => q.eq("restaurantId", order.restaurantId))
      .filter((q) => q.eq(q.field("isHidden"), false))
      .collect();
    const avg =
      allReviews.reduce((sum, r) => sum + r.rating, 0) / Math.max(1, allReviews.length);

    await ctx.db.patch(order.restaurantId, {
      averageRating: Math.round(avg * 10) / 10,
      reviewCount: allReviews.length,
      updatedAt: now,
    });

    return reviewId;
  },
});
