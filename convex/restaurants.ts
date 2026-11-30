import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import {
  requireProfile,
  requireRestaurantPermission,
  writeAuditLog,
} from "./lib/auth";

/**
 * Public discovery of approved restaurants with Sierra Leone city, cuisine & service filters.
 */
export const discoverRestaurants = query({
  args: {
    searchQuery: v.optional(v.string()),
    city: v.optional(v.string()),
    cuisine: v.optional(v.string()),
    supportsDelivery: v.optional(v.boolean()),
    supportsDineIn: v.optional(v.boolean()),
    supportsPreOrder: v.optional(v.boolean()),
    openOnly: v.optional(v.boolean()),
    sortBy: v.optional(
      v.union(v.literal("rating"), v.literal("delivery_time"), v.literal("newest"))
    ),
  },
  handler: async (ctx, args) => {
    let restaurants = await ctx.db
      .query("restaurants")
      .withIndex("by_verification_status", (q) => q.eq("verificationStatus", "approved"))
      .collect();

    if (args.city && args.city !== "All") {
      const cityLower = args.city.toLowerCase();
      restaurants = restaurants.filter((r) => r.city.toLowerCase() === cityLower);
    }
    if (args.cuisine && args.cuisine !== "All") {
      const cuisineLower = args.cuisine.toLowerCase();
      restaurants = restaurants.filter((r) =>
        r.cuisineLabel.toLowerCase().includes(cuisineLower)
      );
    }
    if (args.supportsDelivery) {
      restaurants = restaurants.filter((r) => r.supportsDelivery);
    }
    if (args.supportsDineIn) {
      restaurants = restaurants.filter((r) => r.supportsDineIn);
    }
    if (args.supportsPreOrder) {
      restaurants = restaurants.filter((r) => r.supportsPreOrder);
    }
    if (args.openOnly) {
      restaurants = restaurants.filter((r) => r.isOpenNow);
    }
    if (args.searchQuery && args.searchQuery.trim().length > 0) {
      const q = args.searchQuery.trim().toLowerCase();
      restaurants = restaurants.filter(
        (r) =>
          r.name.toLowerCase().includes(q) ||
          r.cuisineLabel.toLowerCase().includes(q) ||
          r.description.toLowerCase().includes(q) ||
          r.city.toLowerCase().includes(q)
      );
    }

    const sortBy = args.sortBy ?? "rating";
    restaurants.sort((a, b) => {
      if (sortBy === "delivery_time") {
        return a.estimatedDeliveryMinutes - b.estimatedDeliveryMinutes;
      }
      if (sortBy === "newest") {
        return b.createdAt - a.createdAt;
      }
      return b.averageRating - a.averageRating;
    });

    return restaurants;
  },
});

export const getCustomerHomeData = query({
  args: {
    city: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const approvedRestaurants = await ctx.db
      .query("restaurants")
      .withIndex("by_verification_status", (q) => q.eq("verificationStatus", "approved"))
      .collect();

    const filteredByCity =
      args.city && args.city !== "All"
        ? approvedRestaurants.filter(
            (r) => r.city.toLowerCase() === args.city!.toLowerCase()
          )
        : approvedRestaurants;

    const nearbyRestaurants =
      filteredByCity.length > 0 ? filteredByCity : approvedRestaurants;

    const popularRestaurants = [...approvedRestaurants]
      .sort((a, b) => b.averageRating - a.averageRating)
      .slice(0, 8);

    const categories = await ctx.db
      .query("restaurant_categories")
      .withIndex("by_sort")
      .filter((q) => q.eq(q.field("isActive"), true))
      .collect();

    const approvedIds = new Set(approvedRestaurants.map((r) => r._id));
    const restaurantMap = new Map(approvedRestaurants.map((r) => [r._id, r]));

    const allFood = await ctx.db.query("food_items").collect();
    const eligibleFood = allFood
      .filter(
        (item) =>
          approvedIds.has(item.restaurantId) &&
          item.isAvailable &&
          !item.isSoldOut &&
          !item.isArchived
      )
      .sort((a, b) => b.orderCount - a.orderCount || b.createdAt - a.createdAt);

    // Round-robin interleave meals across all approved restaurants so customers
    // always see diverse menus from multiple merchants on the homepage instead of one vendor.
    const byRest = new Map<string, typeof eligibleFood>();
    for (const item of eligibleFood) {
      const key = String(item.restaurantId);
      const list = byRest.get(key) ?? [];
      list.push(item);
      byRest.set(key, list);
    }
    const interleaved: typeof eligibleFood = [];
    const buckets = Array.from(byRest.values());
    let round = 0;
    while (interleaved.length < 12) {
      let addedAny = false;
      for (const bucket of buckets) {
        if (round < bucket.length && interleaved.length < 12) {
          interleaved.push(bucket[round]);
          addedAny = true;
        }
      }
      if (!addedAny) break;
      round++;
    }

    const recommendedMeals = interleaved.map((item) => ({
      ...item,
      restaurantName: restaurantMap.get(item.restaurantId)?.name ?? "",
      restaurantCity: restaurantMap.get(item.restaurantId)?.city ?? "",
    }));

    const now = Date.now();
    const activePromotions = (
      await ctx.db
        .query("promotions")
        .withIndex("by_active", (q) => q.eq("isActive", true))
        .collect()
    )
      .filter(
        (p) =>
          approvedIds.has(p.restaurantId) && p.startsAt <= now && p.endsAt >= now
      )
      .slice(0, 5)
      .map((p) => ({
        ...p,
        restaurantName: restaurantMap.get(p.restaurantId)?.name ?? "",
      }));

    return {
      categories,
      popularRestaurants,
      nearbyRestaurants: nearbyRestaurants.slice(0, 10),
      recommendedMeals,
      activePromotions,
    };
  },
});

export const getRestaurantDetails = query({
  args: { restaurantId: v.id("restaurants") },
  handler: async (ctx, args) => {
    const restaurant = await ctx.db.get(args.restaurantId);
    if (!restaurant) {
      throw new ConvexError("NOT_FOUND: Restaurant not found.");
    }

    const categories = await ctx.db
      .query("food_categories")
      .withIndex("by_restaurant", (q) => q.eq("restaurantId", args.restaurantId))
      .filter((q) => q.eq(q.field("isActive"), true))
      .collect();

    const foodItems = await ctx.db
      .query("food_items")
      .withIndex("by_restaurant", (q) => q.eq("restaurantId", args.restaurantId))
      .filter((q) => q.eq(q.field("isArchived"), false))
      .collect();

    const addons = await ctx.db
      .query("food_addons")
      .withIndex("by_restaurant", (q) => q.eq("restaurantId", args.restaurantId))
      .collect();

    const addonsByFood = new Map<string, typeof addons>();
    for (const addon of addons) {
      const list = addonsByFood.get(addon.foodItemId) ?? [];
      list.push(addon);
      addonsByFood.set(addon.foodItemId, list);
    }

    const reviews = await ctx.db
      .query("reviews")
      .withIndex("by_restaurant", (q) => q.eq("restaurantId", args.restaurantId))
      .filter((q) => q.eq(q.field("isHidden"), false))
      .order("desc")
      .take(25);

    const locations = await ctx.db
      .query("restaurant_locations")
      .withIndex("by_restaurant", (q) => q.eq("restaurantId", args.restaurantId))
      .filter((q) => q.eq(q.field("isActive"), true))
      .collect();

    return {
      restaurant,
      categories: categories.sort((a, b) => a.sortOrder - b.sortOrder),
      foodItems: foodItems.map((item) => ({
        ...item,
        addons: addonsByFood.get(item._id) ?? [],
      })),
      reviews,
      locations,
    };
  },
});

export const toggleFavourite = mutation({
  args: { restaurantId: v.id("restaurants") },
  handler: async (ctx, args) => {
    const profile = await requireProfile(ctx);
    const existing = await ctx.db
      .query("favourites")
      .withIndex("by_customer_and_restaurant", (q) =>
        q.eq("customerProfileId", profile._id).eq("restaurantId", args.restaurantId)
      )
      .unique();

    if (existing) {
      await ctx.db.delete(existing._id);
      return { isFavourite: false };
    }

    await ctx.db.insert("favourites", {
      customerProfileId: profile._id,
      restaurantId: args.restaurantId,
      createdAt: Date.now(),
    });
    return { isFavourite: true };
  },
});

export const listFavourites = query({
  args: {},
  handler: async (ctx) => {
    const profile = await requireProfile(ctx);
    const favs = await ctx.db
      .query("favourites")
      .withIndex("by_customer", (q) => q.eq("customerProfileId", profile._id))
      .collect();
    const restaurants = await Promise.all(
      favs.map((f) => ctx.db.get(f.restaurantId))
    );
    return restaurants.filter((r): r is NonNullable<typeof r> => r !== null);
  },
});

// ================= RESTAURANT MANAGEMENT (OWNER & STAFF) =================

export const updateRestaurantSettings = mutation({
  args: {
    restaurantId: v.id("restaurants"),
    name: v.optional(v.string()),
    description: v.optional(v.string()),
    cuisineLabel: v.optional(v.string()),
    address: v.optional(v.string()),
    city: v.optional(v.string()),
    district: v.optional(v.string()),
    phone: v.optional(v.string()),
    operatingHours: v.optional(v.string()),
    isOpenNow: v.optional(v.boolean()),
    supportsDelivery: v.optional(v.boolean()),
    supportsDineIn: v.optional(v.boolean()),
    supportsPreOrder: v.optional(v.boolean()),
    allowsPartialTablePayment: v.optional(v.boolean()),
    deliveryFeeMinor: v.optional(v.number()),
    minimumOrderMinor: v.optional(v.number()),
    estimatedDeliveryMinutes: v.optional(v.number()),
    logoUrl: v.optional(v.string()),
    coverImageUrl: v.optional(v.string()),
    vendorType: v.optional(
      v.union(
        v.literal("restaurant"),
        v.literal("home_chef"),
        v.literal("caterer"),
        v.literal("food_company")
      )
    ),
  },
  handler: async (ctx, args) => {
    const { profile } = await requireRestaurantPermission(
      ctx,
      args.restaurantId,
      "canEditRestaurantSettings"
    );

    const { restaurantId, ...fields } = args;
    if (fields.deliveryFeeMinor !== undefined && fields.deliveryFeeMinor < 0) {
      throw new ConvexError("VALIDATION_ERROR: Delivery fee cannot be negative.");
    }
    if (fields.minimumOrderMinor !== undefined && fields.minimumOrderMinor < 0) {
      throw new ConvexError("VALIDATION_ERROR: Minimum order cannot be negative.");
    }

    await ctx.db.patch(restaurantId, {
      ...fields,
      updatedAt: Date.now(),
    });

    await writeAuditLog(ctx, {
      actorProfileId: profile._id,
      action: "restaurant.settings_updated",
      entityType: "restaurants",
      entityId: restaurantId,
    });

    return await ctx.db.get(restaurantId);
  },
});

/**
 * Updates, replaces, or removes a restaurant's logo and/or cover image stored in Convex Storage.
 * Automatically deletes replaced or removed files from `_storage` to avoid orphaned files.
 */
export const updateRestaurantMedia = mutation({
  args: {
    restaurantId: v.id("restaurants"),
    logoStorageId: v.optional(v.id("_storage")),
    coverStorageId: v.optional(v.id("_storage")),
    removeLogo: v.optional(v.boolean()),
    removeCover: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { profile, restaurant } = await requireRestaurantPermission(
      ctx,
      args.restaurantId,
      "canEditRestaurantSettings"
    );

    const patch: Record<string, unknown> = { updatedAt: Date.now() };

    if (args.removeLogo) {
      if (restaurant.logoStorageId) {
        await ctx.storage.delete(restaurant.logoStorageId);
      }
      patch.logoStorageId = undefined;
      patch.logoUrl = undefined;
    } else if (args.logoStorageId) {
      const url = await ctx.storage.getUrl(args.logoStorageId);
      if (!url) {
        throw new ConvexError("UPLOAD_ERROR: Uploaded logo file could not be resolved.");
      }
      if (restaurant.logoStorageId && restaurant.logoStorageId !== args.logoStorageId) {
        await ctx.storage.delete(restaurant.logoStorageId);
      }
      patch.logoStorageId = args.logoStorageId;
      patch.logoUrl = url;
    }

    if (args.removeCover) {
      if (restaurant.coverStorageId) {
        await ctx.storage.delete(restaurant.coverStorageId);
      }
      patch.coverStorageId = undefined;
      patch.coverImageUrl = undefined;
    } else if (args.coverStorageId) {
      const url = await ctx.storage.getUrl(args.coverStorageId);
      if (!url) {
        throw new ConvexError("UPLOAD_ERROR: Uploaded cover file could not be resolved.");
      }
      if (
        restaurant.coverStorageId &&
        restaurant.coverStorageId !== args.coverStorageId
      ) {
        await ctx.storage.delete(restaurant.coverStorageId);
      }
      patch.coverStorageId = args.coverStorageId;
      patch.coverImageUrl = url;
    }

    await ctx.db.patch(args.restaurantId, patch);

    await writeAuditLog(ctx, {
      actorProfileId: profile._id,
      action: "restaurant.media_updated",
      entityType: "restaurants",
      entityId: args.restaurantId,
      metadata: {
        updatedLogo: Boolean(args.logoStorageId || args.removeLogo),
        updatedCover: Boolean(args.coverStorageId || args.removeCover),
      },
    });

    return await ctx.db.get(args.restaurantId);
  },
});

export const createFoodCategory = mutation({
  args: {
    restaurantId: v.id("restaurants"),
    name: v.string(),
    description: v.optional(v.string()),
    sortOrder: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireRestaurantPermission(ctx, args.restaurantId, "canManageMenu");
    const now = Date.now();
    return await ctx.db.insert("food_categories", {
      restaurantId: args.restaurantId,
      name: args.name.trim(),
      description: args.description?.trim(),
      sortOrder: args.sortOrder ?? 0,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const upsertFoodItem = mutation({
  args: {
    restaurantId: v.id("restaurants"),
    foodItemId: v.optional(v.id("food_items")),
    foodCategoryId: v.optional(v.id("food_categories")),
    categoryName: v.string(),
    name: v.string(),
    description: v.string(),
    priceMinor: v.number(),
    imageUrl: v.optional(v.string()),
    imageStorageId: v.optional(v.id("_storage")),
    removeImage: v.optional(v.boolean()),
    dietaryTags: v.optional(v.array(v.string())),
    isAvailable: v.boolean(),
    isSoldOut: v.boolean(),
    preparationMinutes: v.optional(v.number()),
    leadTimeHours: v.optional(v.number()),
    isPreOrderOnly: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    await requireRestaurantPermission(ctx, args.restaurantId, "canManageMenu");

    if (args.priceMinor <= 0 || !Number.isInteger(args.priceMinor)) {
      throw new ConvexError(
        "VALIDATION_ERROR: Price must be a positive integer in minor units (e.g., 5000 = NLe 50.00)."
      );
    }

    const now = Date.now();
    let resolvedImageUrl = args.imageUrl;
    let resolvedStorageId = args.imageStorageId;

    if (args.removeImage) {
      resolvedImageUrl = undefined;
      resolvedStorageId = undefined;
    } else if (args.imageStorageId) {
      const storageUrl = await ctx.storage.getUrl(args.imageStorageId);
      if (!storageUrl) {
        throw new ConvexError("UPLOAD_ERROR: Uploaded food image could not be resolved.");
      }
      resolvedImageUrl = storageUrl;
    }

    if (args.foodItemId) {
      const existing = await ctx.db.get(args.foodItemId);
      if (!existing || existing.restaurantId !== args.restaurantId) {
        throw new ConvexError("FORBIDDEN: Menu item does not belong to this restaurant.");
      }
      // Clean up previous Convex Storage file if removed or replaced
      if (
        existing.imageStorageId &&
        (args.removeImage ||
          (resolvedStorageId && resolvedStorageId !== existing.imageStorageId))
      ) {
        await ctx.storage.delete(existing.imageStorageId);
      }
      await ctx.db.patch(args.foodItemId, {
        foodCategoryId: args.foodCategoryId,
        categoryName: args.categoryName.trim(),
        name: args.name.trim(),
        description: args.description.trim(),
        priceMinor: args.priceMinor,
        imageUrl: args.removeImage ? undefined : (resolvedImageUrl ?? existing.imageUrl),
        imageStorageId: args.removeImage
          ? undefined
          : (resolvedStorageId ?? existing.imageStorageId),
        dietaryTags: args.dietaryTags ?? existing.dietaryTags,
        isAvailable: args.isAvailable,
        isSoldOut: args.isSoldOut,
        preparationMinutes: args.preparationMinutes,
        leadTimeHours: args.leadTimeHours,
        isPreOrderOnly: args.isPreOrderOnly,
        updatedAt: now,
      });
      return args.foodItemId;
    }

    return await ctx.db.insert("food_items", {
      restaurantId: args.restaurantId,
      foodCategoryId: args.foodCategoryId,
      categoryName: args.categoryName.trim(),
      name: args.name.trim(),
      description: args.description.trim(),
      priceMinor: args.priceMinor,
      currencyCode: "SLE",
      imageUrl: resolvedImageUrl,
      imageStorageId: resolvedStorageId,
      dietaryTags: args.dietaryTags ?? [],
      isAvailable: args.isAvailable,
      isSoldOut: args.isSoldOut,
      isArchived: false,
      preparationMinutes: args.preparationMinutes ?? 20,
      leadTimeHours: args.leadTimeHours,
      isPreOrderOnly: args.isPreOrderOnly,
      orderCount: 0,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const archiveFoodItem = mutation({
  args: {
    restaurantId: v.id("restaurants"),
    foodItemId: v.id("food_items"),
  },
  handler: async (ctx, args) => {
    await requireRestaurantPermission(ctx, args.restaurantId, "canManageMenu");
    const item = await ctx.db.get(args.foodItemId);
    if (!item || item.restaurantId !== args.restaurantId) {
      throw new ConvexError("FORBIDDEN: Item does not belong to this restaurant.");
    }
    await ctx.db.patch(args.foodItemId, {
      isArchived: true,
      isAvailable: false,
      updatedAt: Date.now(),
    });
  },
});

export const upsertFoodAddon = mutation({
  args: {
    restaurantId: v.id("restaurants"),
    foodItemId: v.id("food_items"),
    addonId: v.optional(v.id("food_addons")),
    name: v.string(),
    priceMinor: v.number(),
    isAvailable: v.boolean(),
    isRequired: v.boolean(),
    maxQuantity: v.number(),
  },
  handler: async (ctx, args) => {
    await requireRestaurantPermission(ctx, args.restaurantId, "canManageMenu");
    if (args.priceMinor < 0 || !Number.isInteger(args.priceMinor)) {
      throw new ConvexError("VALIDATION_ERROR: Add-on price must be non-negative integer minor units.");
    }
    const now = Date.now();
    if (args.addonId) {
      const existing = await ctx.db.get(args.addonId);
      if (!existing || existing.restaurantId !== args.restaurantId) {
        throw new ConvexError("FORBIDDEN: Add-on not found for restaurant.");
      }
      await ctx.db.patch(args.addonId, {
        name: args.name.trim(),
        priceMinor: args.priceMinor,
        isAvailable: args.isAvailable,
        isRequired: args.isRequired,
        maxQuantity: args.maxQuantity,
        updatedAt: now,
      });
      return args.addonId;
    }

    return await ctx.db.insert("food_addons", {
      restaurantId: args.restaurantId,
      foodItemId: args.foodItemId,
      name: args.name.trim(),
      priceMinor: args.priceMinor,
      isAvailable: args.isAvailable,
      isRequired: args.isRequired,
      maxQuantity: args.maxQuantity,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await requireProfile(ctx);
    return await ctx.storage.generateUploadUrl();
  },
});

// ================= RESTAURANT PROMO CODES & DISCOUNTS =================

export const listRestaurantPromotions = query({
  args: { restaurantId: v.id("restaurants") },
  handler: async (ctx, args) => {
    await requireRestaurantPermission(
      ctx,
      args.restaurantId,
      "canEditRestaurantSettings"
    );
    const promos = await ctx.db
      .query("promotions")
      .withIndex("by_restaurant", (q) => q.eq("restaurantId", args.restaurantId))
      .order("desc")
      .collect();
    return promos;
  },
});

export const createRestaurantPromotion = mutation({
  args: {
    restaurantId: v.id("restaurants"),
    title: v.string(),
    description: v.optional(v.string()),
    promoCode: v.string(),
    discountType: v.union(v.literal("percentage"), v.literal("fixed_minor")),
    discountValue: v.number(),
    minimumOrderMinor: v.number(),
    validDays: v.number(),
    maxRedemptions: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { profile } = await requireRestaurantPermission(
      ctx,
      args.restaurantId,
      "canEditRestaurantSettings"
    );
    const code = args.promoCode.trim().toUpperCase().replace(/\s+/g, "");
    if (code.length < 3 || code.length > 24 || !/^[A-Z0-9_-]+$/.test(code)) {
      throw new ConvexError(
        "VALIDATION_ERROR: Promo code must be 3-24 letters/numbers (e.g. LUNCH15)."
      );
    }
    const existing = await ctx.db
      .query("promotions")
      .withIndex("by_promo_code", (q) => q.eq("promoCode", code))
      .first();
    if (existing && existing.restaurantId === args.restaurantId && existing.isActive) {
      throw new ConvexError(
        `CONFLICT: Promo code ${code} is already active for your restaurant.`
      );
    }
    const cleanValue = Math.round(args.discountValue);
    if (args.discountType === "percentage" && (cleanValue < 1 || cleanValue > 80)) {
      throw new ConvexError(
        "VALIDATION_ERROR: Percentage discount must be between 1% and 80%."
      );
    }
    if (args.discountType === "fixed_minor" && (cleanValue < 100 || cleanValue > 5_000_000)) {
      throw new ConvexError(
        "VALIDATION_ERROR: Fixed discount must be between NLe 1.00 and NLe 50,000."
      );
    }
    const cleanMin = Math.max(0, Math.round(args.minimumOrderMinor));
    const cleanDays = Math.max(1, Math.min(365, Math.round(args.validDays)));
    const now = Date.now();
    const id = await ctx.db.insert("promotions", {
      restaurantId: args.restaurantId,
      title: args.title.trim() || `${code} Discount`,
      description:
        args.description?.trim() ||
        (args.discountType === "percentage"
          ? `Save ${cleanValue}% with code ${code}`
          : `Save NLe ${(cleanValue / 100).toFixed(2)} with code ${code}`),
      promoCode: code,
      discountType: args.discountType,
      discountValue: cleanValue,
      minimumOrderMinor: cleanMin,
      maxRedemptions:
        args.maxRedemptions && args.maxRedemptions > 0
          ? Math.round(args.maxRedemptions)
          : undefined,
      redemptionCount: 0,
      startsAt: now,
      endsAt: now + cleanDays * 24 * 60 * 60 * 1000,
      isActive: true,
      createdByProfileId: profile._id,
      createdAt: now,
      updatedAt: now,
    });
    return { id, promoCode: code };
  },
});

export const toggleRestaurantPromotion = mutation({
  args: {
    restaurantId: v.id("restaurants"),
    promotionId: v.id("promotions"),
    isActive: v.boolean(),
  },
  handler: async (ctx, args) => {
    await requireRestaurantPermission(
      ctx,
      args.restaurantId,
      "canEditRestaurantSettings"
    );
    const promo = await ctx.db.get(args.promotionId);
    if (!promo || promo.restaurantId !== args.restaurantId) {
      throw new ConvexError("FORBIDDEN: Promotion not found for this restaurant.");
    }
    await ctx.db.patch(promo._id, {
      isActive: args.isActive,
      updatedAt: Date.now(),
    });
    return { promotionId: promo._id, isActive: args.isActive };
  },
});
