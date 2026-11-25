import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireProfile } from "./lib/auth";

export const getCart = query({
  args: {},
  handler: async (ctx) => {
    const profile = await requireProfile(ctx);
    const cart = await ctx.db
      .query("carts")
      .withIndex("by_customer", (q) => q.eq("customerProfileId", profile._id))
      .first();

    if (!cart) return null;

    const restaurant = await ctx.db.get(cart.restaurantId);
    const rawItems = await ctx.db
      .query("cart_items")
      .withIndex("by_cart", (q) => q.eq("cartId", cart._id))
      .collect();

    const items = [];
    let subtotalMinor = 0;

    for (const item of rawItems) {
      const food = await ctx.db.get(item.foodItemId);
      if (!food) continue;
      const addonsTotalMinor = item.selectedAddons.reduce(
        (sum, a) => sum + a.priceMinor * a.quantity,
        0
      );
      const unitTotalMinor = food.priceMinor + addonsTotalMinor;
      const lineTotalMinor = unitTotalMinor * item.quantity;
      subtotalMinor += lineTotalMinor;
      items.push({
        ...item,
        foodItem: food,
        unitTotalMinor,
        lineTotalMinor,
      });
    }

    return {
      cart,
      restaurant,
      items,
      subtotalMinor,
      deliveryFeeMinor: restaurant?.deliveryFeeMinor ?? 0,
      currencyCode: restaurant?.currencyCode ?? "SLE",
    };
  },
});

export const addToCart = mutation({
  args: {
    restaurantId: v.id("restaurants"),
    foodItemId: v.id("food_items"),
    quantity: v.number(),
    selectedAddons: v.array(
      v.object({
        addonId: v.id("food_addons"),
        quantity: v.number(),
      })
    ),
    specialInstructions: v.optional(v.string()),
    replaceExistingRestaurantCart: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const profile = await requireProfile(ctx);
    if (!Number.isInteger(args.quantity) || args.quantity < 1 || args.quantity > 50) {
      throw new ConvexError("VALIDATION_ERROR: Quantity must be between 1 and 50.");
    }

    const restaurant = await ctx.db.get(args.restaurantId);
    if (!restaurant || restaurant.verificationStatus !== "approved") {
      throw new ConvexError("UNAVAILABLE: This restaurant is not currently accepting orders.");
    }

    const food = await ctx.db.get(args.foodItemId);
    if (
      !food ||
      food.restaurantId !== args.restaurantId ||
      !food.isAvailable ||
      food.isSoldOut ||
      food.isArchived
    ) {
      throw new ConvexError("UNAVAILABLE: This meal is currently unavailable or sold out.");
    }

    // Validate add-ons authoritatively from database
    const resolvedAddons = [];
    for (const sel of args.selectedAddons) {
      const addon = await ctx.db.get(sel.addonId);
      if (!addon || addon.foodItemId !== args.foodItemId || !addon.isAvailable) {
        throw new ConvexError("UNAVAILABLE: One of the selected add-ons is unavailable.");
      }
      if (sel.quantity < 1 || sel.quantity > addon.maxQuantity) {
        throw new ConvexError(`VALIDATION_ERROR: Invalid quantity for ${addon.name}.`);
      }
      resolvedAddons.push({
        addonId: addon._id,
        name: addon.name,
        priceMinor: addon.priceMinor,
        quantity: sel.quantity,
      });
    }

    const now = Date.now();
    let cart = await ctx.db
      .query("carts")
      .withIndex("by_customer", (q) => q.eq("customerProfileId", profile._id))
      .first();

    // Never silently merge different restaurants into one checkout
    if (cart && cart.restaurantId !== args.restaurantId) {
      if (!args.replaceExistingRestaurantCart) {
        throw new ConvexError(
          "DIFFERENT_RESTAURANT_CART: Your cart contains meals from another restaurant. Clear it first to add items from this restaurant."
        );
      }
      const existingCartId = cart._id;
      const oldItems = await ctx.db
        .query("cart_items")
        .withIndex("by_cart", (q) => q.eq("cartId", existingCartId))
        .collect();
      for (const old of oldItems) {
        await ctx.db.delete(old._id);
      }
      await ctx.db.patch(cart._id, {
        restaurantId: args.restaurantId,
        updatedAt: now,
      });
    } else if (!cart) {
      const cartId = await ctx.db.insert("carts", {
        customerProfileId: profile._id,
        restaurantId: args.restaurantId,
        createdAt: now,
        updatedAt: now,
      });
      cart = (await ctx.db.get(cartId))!;
    } else {
      await ctx.db.patch(cart._id, { updatedAt: now });
    }

    const itemId = await ctx.db.insert("cart_items", {
      cartId: cart._id,
      foodItemId: args.foodItemId,
      quantity: args.quantity,
      selectedAddons: resolvedAddons,
      specialInstructions: args.specialInstructions?.trim(),
      createdAt: now,
      updatedAt: now,
    });

    return { cartId: cart._id, cartItemId: itemId };
  },
});

export const updateCartItemQuantity = mutation({
  args: {
    cartItemId: v.id("cart_items"),
    quantity: v.number(),
  },
  handler: async (ctx, args) => {
    const profile = await requireProfile(ctx);
    const item = await ctx.db.get(args.cartItemId);
    if (!item) throw new ConvexError("NOT_FOUND: Cart item not found.");

    const cart = await ctx.db.get(item.cartId);
    if (!cart || cart.customerProfileId !== profile._id) {
      throw new ConvexError("FORBIDDEN: Not your cart.");
    }

    if (args.quantity <= 0) {
      await ctx.db.delete(args.cartItemId);
      const remaining = await ctx.db
        .query("cart_items")
        .withIndex("by_cart", (q) => q.eq("cartId", cart._id))
        .first();
      if (!remaining) {
        await ctx.db.delete(cart._id);
      }
      return;
    }

    await ctx.db.patch(args.cartItemId, {
      quantity: args.quantity,
      updatedAt: Date.now(),
    });
  },
});

export const clearCart = mutation({
  args: {},
  handler: async (ctx) => {
    const profile = await requireProfile(ctx);
    const cart = await ctx.db
      .query("carts")
      .withIndex("by_customer", (q) => q.eq("customerProfileId", profile._id))
      .first();
    if (!cart) return;

    const items = await ctx.db
      .query("cart_items")
      .withIndex("by_cart", (q) => q.eq("cartId", cart._id))
      .collect();
    for (const item of items) {
      await ctx.db.delete(item._id);
    }
    await ctx.db.delete(cart._id);
  },
});
