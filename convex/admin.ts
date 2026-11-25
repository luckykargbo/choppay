import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireAdmin, slugify, writeAuditLog } from "./lib/auth";

export const getAdminOverview = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);

    const profiles = await ctx.db.query("profiles").collect();
    const restaurants = await ctx.db.query("restaurants").collect();
    const orders = await ctx.db.query("orders").collect();
    const payments = await ctx.db.query("payments").collect();

    const succeededPayments = payments.filter((p) => p.status === "succeeded");
    const failedPayments = payments.filter((p) => p.status === "failed");
    const totalGrossVolumeMinor = succeededPayments.reduce(
      (sum, p) => sum + p.amountMinor,
      0
    );

    return {
      totalCustomers: profiles.filter((p) => p.accountType === "customer").length,
      totalUsers: profiles.length,
      totalRestaurants: restaurants.length,
      pendingRestaurants: restaurants.filter((r) => r.verificationStatus === "pending").length,
      approvedRestaurants: restaurants.filter((r) => r.verificationStatus === "approved").length,
      suspendedRestaurants: restaurants.filter((r) => r.verificationStatus === "suspended").length,
      totalOrders: orders.length,
      totalTransactions: payments.length,
      succeededTransactions: succeededPayments.length,
      failedTransactions: failedPayments.length,
      totalGrossVolumeMinor,
      currencyCode: "SLE",
    };
  },
});

export const listAllRestaurantsForAdmin = query({
  args: { statusFilter: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    let restaurants = await ctx.db.query("restaurants").order("desc").collect();
    if (args.statusFilter && args.statusFilter !== "all") {
      restaurants = restaurants.filter(
        (r) => r.verificationStatus === args.statusFilter
      );
    }
    return restaurants;
  },
});

export const reviewRestaurantVerification = mutation({
  args: {
    restaurantId: v.id("restaurants"),
    decision: v.union(
      v.literal("approved"),
      v.literal("rejected"),
      v.literal("suspended"),
      v.literal("pending")
    ),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx);
    const restaurant = await ctx.db.get(args.restaurantId);
    if (!restaurant) throw new ConvexError("NOT_FOUND: Restaurant not found.");

    const now = Date.now();
    await ctx.db.patch(args.restaurantId, {
      verificationStatus: args.decision,
      verificationNotes: args.notes?.trim(),
      verifiedByProfileId: admin._id,
      verifiedAt: now,
      updatedAt: now,
    });

    if (restaurant.businessId) {
      await ctx.db.patch(restaurant.businessId, {
        verificationStatus: args.decision,
        verificationNotes: args.notes?.trim(),
        verifiedByProfileId: admin._id,
        verifiedAt: now,
        updatedAt: now,
      });
    }

    await ctx.db.insert("notifications", {
      profileId: restaurant.ownerProfileId,
      type: "verification",
      title: `Restaurant status: ${args.decision.toUpperCase()}`,
      body:
        args.notes?.trim() ??
        `Your restaurant "${restaurant.name}" status was updated to ${args.decision}.`,
      relatedId: restaurant._id,
      isRead: false,
      createdAt: now,
    });

    await writeAuditLog(ctx, {
      actorProfileId: admin._id,
      action: `admin.restaurant_${args.decision}`,
      entityType: "restaurants",
      entityId: restaurant._id,
      metadata: { notes: args.notes },
    });

    return await ctx.db.get(args.restaurantId);
  },
});

export const listAllUsersForAdmin = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    return await ctx.db.query("profiles").order("desc").take(200);
  },
});

export const updateUserStatusByAdmin = mutation({
  args: {
    profileId: v.id("profiles"),
    status: v.union(v.literal("active"), v.literal("suspended")),
    reason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx);
    if (args.profileId === admin._id) {
      throw new ConvexError("FORBIDDEN: Administrators cannot suspend themselves.");
    }
    await ctx.db.patch(args.profileId, {
      status: args.status,
      updatedAt: Date.now(),
    });
    await writeAuditLog(ctx, {
      actorProfileId: admin._id,
      action: `admin.user_${args.status}`,
      entityType: "profiles",
      entityId: args.profileId,
      metadata: { reason: args.reason },
    });
  },
});

export const listAllTransactionsForAdmin = query({
  args: { statusFilter: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    let payments = await ctx.db.query("payments").order("desc").take(150);
    if (args.statusFilter && args.statusFilter !== "all") {
      payments = payments.filter((p) => p.status === args.statusFilter);
    }
    return payments;
  },
});

export const upsertSystemCategory = mutation({
  args: {
    name: v.string(),
    iconName: v.string(),
    sortOrder: v.number(),
  },
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx);
    const slug = slugify(args.name);
    const existing = await ctx.db
      .query("restaurant_categories")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique();
    if (existing) {
      await ctx.db.patch(existing._id, {
        name: args.name.trim(),
        iconName: args.iconName.trim(),
        sortOrder: args.sortOrder,
        isActive: true,
      });
      return existing._id;
    }

    const id = await ctx.db.insert("restaurant_categories", {
      name: args.name.trim(),
      slug,
      iconName: args.iconName.trim(),
      sortOrder: args.sortOrder,
      isActive: true,
      createdAt: Date.now(),
    });

    await writeAuditLog(ctx, {
      actorProfileId: admin._id,
      action: "admin.category_created",
      entityType: "restaurant_categories",
      entityId: id,
    });
    return id;
  },
});

export const listAuditLogs = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    return await ctx.db
      .query("audit_logs")
      .withIndex("by_created_at")
      .order("desc")
      .take(100);
  },
});
