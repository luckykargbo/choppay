import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import { requireAdmin, slugify, writeAuditLog } from "./lib/auth";

export const getAdminOverview = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);

    const profiles = await ctx.db.query("profiles").collect();
    const restaurants = await ctx.db.query("restaurants").collect();
    const orders = await ctx.db.query("orders").collect();
    const payments = await ctx.db.query("payments").collect();
    const refunds = await ctx.db.query("refunds").collect();
    const emails = await ctx.db.query("email_outbox").order("desc").take(200);

    const succeededPayments = payments.filter(
      (p) =>
        p.status === "succeeded" ||
        p.status === "partially_refunded" ||
        p.status === "refunded"
    );
    const failedPayments = payments.filter(
      (p) => p.status === "failed" || p.status === "expired"
    );
    const totalGrossVolumeMinor = succeededPayments.reduce(
      (sum, p) => sum + p.amountMinor,
      0
    );
    const totalRefundedMinor = refunds.reduce(
      (sum, r) => sum + (r.status !== "failed" ? r.amountMinor : 0),
      0
    );

    // Quick anomaly scan: rapid duplicate amount bursts from same customer & restaurant
    const suspiciousSet = new Set<string>();
    const recentByBucket = new Map<string, number>();
    for (const p of payments) {
      const bucket = `${p.customerProfileId}:${p.restaurantId}:${p.amountMinor}`;
      const prevTime = recentByBucket.get(bucket);
      if (prevTime !== undefined && Math.abs(p.createdAt - prevTime) <= 5 * 60 * 1000) {
        suspiciousSet.add(p._id);
      }
      recentByBucket.set(bucket, p.createdAt);
    }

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
      totalRefunds: refunds.length,
      totalRefundedMinor,
      netSettledVolumeMinor: Math.max(0, totalGrossVolumeMinor - totalRefundedMinor),
      emailSentCount: emails.filter((e) => e.status === "sent").length,
      emailFailedCount: emails.filter((e) => e.status === "failed").length,
      emailSkippedCount: emails.filter((e) => e.status === "skipped_unconfigured").length,
      suspiciousAlertCount: suspiciousSet.size,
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

    // Transactional SMTP email for restaurant approval / review decision
    const owner = await ctx.db.get(restaurant.ownerProfileId);
    if (owner?.email) {
      await ctx.scheduler.runAfter(0, internal.emailOutbox.enqueueEmail, {
        dedupeKey: `rest_verify_${restaurant._id}_${args.decision}_${now}`,
        toEmail: owner.email,
        templateType: "restaurant_approval",
        subject: `ChopPay Restaurant Verification: ${restaurant.name} (${args.decision.toUpperCase()})`,
        textBody: `Hello ${owner.fullName}, your restaurant "${restaurant.name}" verification status has been updated to ${args.decision.toUpperCase()}.${args.notes?.trim() ? ` Notes: ${args.notes.trim()}` : ""}`,
        htmlBody: `<h2>ChopPay Restaurant Verification Update</h2><p>Hello ${owner.fullName},</p><p>Your restaurant <strong>${restaurant.name}</strong> status is now <strong>${args.decision.toUpperCase()}</strong>.</p>${args.notes?.trim() ? `<p>Notes: ${args.notes.trim()}</p>` : ""}`,
      });
    }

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
    const target = await ctx.db.get(args.profileId);
    if (!target) throw new ConvexError("NOT_FOUND: Profile not found.");

    const now = Date.now();
    await ctx.db.patch(args.profileId, {
      status: args.status,
      updatedAt: now,
    });

    if (target.email) {
      await ctx.scheduler.runAfter(0, internal.emailOutbox.enqueueEmail, {
        dedupeKey: `acct_status_${args.profileId}_${args.status}_${now}`,
        toEmail: target.email,
        templateType: "account_alert",
        subject: `ChopPay Account Status Update (${args.status.toUpperCase()})`,
        textBody: `Hello ${target.fullName}, your ChopPay account status was updated to ${args.status.toUpperCase()}.${args.reason?.trim() ? ` Reason: ${args.reason.trim()}` : ""}`,
        htmlBody: `<p>Hello ${target.fullName},</p><p>Your ChopPay account status has been updated to <strong>${args.status.toUpperCase()}</strong>.</p>${args.reason?.trim() ? `<p>Reason: ${args.reason.trim()}</p>` : ""}`,
      });
    }

    await writeAuditLog(ctx, {
      actorProfileId: admin._id,
      action: `admin.user_${args.status}`,
      entityType: "profiles",
      entityId: args.profileId,
      metadata: { reason: args.reason },
    });
  },
});

export const listAllOrdersForAdmin = query({
  args: { statusFilter: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    let orders = await ctx.db.query("orders").order("desc").take(150);
    if (args.statusFilter && args.statusFilter !== "all") {
      orders = orders.filter((o) => o.status === args.statusFilter);
    }
    return await Promise.all(
      orders.map(async (o) => {
        const [restaurant, customer] = await Promise.all([
          ctx.db.get(o.restaurantId),
          ctx.db.get(o.customerProfileId),
        ]);
        return {
          ...o,
          restaurantName: restaurant?.name ?? "Restaurant",
          customerName: customer?.fullName ?? "Customer",
        };
      })
    );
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

export const listAllRefundsForAdmin = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const refunds = await ctx.db.query("refunds").order("desc").take(100);
    return await Promise.all(
      refunds.map(async (r) => {
        const [payment, requestedBy] = await Promise.all([
          ctx.db.get(r.paymentId),
          ctx.db.get(r.requestedByProfileId),
        ]);
        const restaurant =
          payment && payment.restaurantId
            ? await ctx.db.get(payment.restaurantId)
            : null;
        return {
          ...r,
          transactionReference: payment?.transactionReference ?? "",
          restaurantName: restaurant?.name ?? "Restaurant",
          requestedByName: requestedBy?.fullName ?? "Staff",
        };
      })
    );
  },
});

/**
 * Identifies potentially suspicious or duplicate financial activity for admin review:
 * 1. Duplicate customer + restaurant + amount attempts within 5 minutes.
 * 2. Repeated payment failures (>= 3 failed attempts by same customer within 15 minutes).
 * 3. Any settled transaction missing verified webhook/status metadata.
 */
export const detectSuspiciousTransactionsForAdmin = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const payments = await ctx.db.query("payments").order("desc").take(250);
    const txns = await ctx.db.query("transactions").order("desc").take(250);

    const alerts: Array<{
      severity: "high" | "medium";
      code: string;
      transactionReference: string;
      amountMinor: number;
      description: string;
      createdAt: number;
    }> = [];

    const seenKey = new Map<string, { createdAt: number; ref: string }>();
    const failedCounts = new Map<string, number>();

    for (const p of payments) {
      const dupKey = `${p.customerProfileId}:${p.restaurantId}:${p.amountMinor}`;
      const prior = seenKey.get(dupKey);
      if (prior && Math.abs(prior.createdAt - p.createdAt) <= 5 * 60 * 1000) {
        alerts.push({
          severity: "medium",
          code: "DUPLICATE_BURST",
          transactionReference: p.transactionReference,
          amountMinor: p.amountMinor,
          description: `Repeat attempt for same customer, restaurant & amount within 5 min (matches ${prior.ref}).`,
          createdAt: p.createdAt,
        });
      }
      seenKey.set(dupKey, { createdAt: p.createdAt, ref: p.transactionReference });

      if (p.status === "failed") {
        const c = (failedCounts.get(p.customerProfileId) ?? 0) + 1;
        failedCounts.set(p.customerProfileId, c);
        if (c === 3) {
          alerts.push({
            severity: "high",
            code: "REPEATED_FAILURES",
            transactionReference: p.transactionReference,
            amountMinor: p.amountMinor,
            description: "Customer recorded 3+ failed payment attempts in recent history.",
            createdAt: p.createdAt,
          });
        }
      }
    }

    for (const t of txns) {
      if (t.status === "succeeded" && !t.webhookVerified) {
        alerts.push({
          severity: "high",
          code: "UNVERIFIED_SETTLEMENT",
          transactionReference: t.paymentReference,
          amountMinor: t.amountPaidMinor,
          description: "Settled transaction lacks verified callback flag.",
          createdAt: t.createdAt,
        });
      }
    }

    return alerts.slice(0, 50);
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

/**
 * Owner-only internal mutation to grant administrator privileges to a verified Google account.
 * NEVER exposed as a public mutation — runnable only via Convex Dashboard or authenticated CLI.
 */
export const promoteUserToAdminByEmail = internalMutation({
  args: { email: v.string() },
  handler: async (ctx, args) => {
    const cleanEmail = args.email.trim().toLowerCase();
    const profile = await ctx.db
      .query("profiles")
      .withIndex("by_email", (q) => q.eq("email", cleanEmail))
      .first();
    if (!profile) {
      throw new ConvexError(
        `NOT_FOUND: No ChopPay profile found for ${cleanEmail}. Sign in once with Google first.`
      );
    }
    const now = Date.now();
    await ctx.db.patch(profile._id, {
      accountType: "admin",
      onboardingCompleted: true,
      status: "active",
      updatedAt: now,
    });
    await writeAuditLog(ctx, {
      actorProfileId: profile._id,
      action: "admin.promoted_via_owner_cli",
      entityType: "profiles",
      entityId: profile._id,
      metadata: { email: cleanEmail },
    });
    return { profileId: profile._id, email: cleanEmail, accountType: "admin" };
  },
});
