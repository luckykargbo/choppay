import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import {
  defaultPermissionsForRole,
  generateOpaqueToken,
  requireProfile,
  requireRestaurantPermission,
  writeAuditLog,
} from "./lib/auth";

export const getRestaurantDashboardMetrics = query({
  args: { restaurantId: v.id("restaurants") },
  handler: async (ctx, args) => {
    const { staff, profile, restaurant } = await requireRestaurantPermission(
      ctx,
      args.restaurantId,
      "canManageOrders"
    );

    const canViewFinancials =
      profile.accountType === "admin" ||
      restaurant.ownerProfileId === profile._id ||
      Boolean(staff?.permissions.canViewFinancials);

    const startOfToday = new Date();
    startOfToday.setUTCHours(0, 0, 0, 0);
    const todayTs = startOfToday.getTime();

    const orders = await ctx.db
      .query("orders")
      .withIndex("by_restaurant", (q) => q.eq("restaurantId", args.restaurantId))
      .collect();

    const todayOrders = orders.filter((o) => o.createdAt >= todayTs);
    const pendingOrders = orders.filter((o) => o.status === "pending").length;
    const preparingOrders = orders.filter(
      (o) => o.status === "confirmed" || o.status === "preparing"
    ).length;
    const completedOrders = orders.filter((o) => o.status === "completed").length;

    const payments = await ctx.db
      .query("payments")
      .withIndex("by_restaurant", (q) => q.eq("restaurantId", args.restaurantId))
      .order("desc")
      .take(100);

    const todaySalesMinor = canViewFinancials
      ? payments
          .filter((p) => p.status === "succeeded" && p.createdAt >= todayTs)
          .reduce((sum, p) => sum + p.amountMinor, 0)
      : null;

    const openSessions = await ctx.db
      .query("table_sessions")
      .withIndex("by_restaurant", (q) => q.eq("restaurantId", args.restaurantId))
      .filter((q) =>
        q.or(
          q.eq(q.field("status"), "open"),
          q.eq(q.field("status"), "partially_paid")
        )
      )
      .collect();

    const outstandingPaymentsMinor = openSessions.reduce(
      (sum, s) => sum + s.outstandingAmountMinor,
      0
    );

    const menuItems = await ctx.db
      .query("food_items")
      .withIndex("by_restaurant", (q) => q.eq("restaurantId", args.restaurantId))
      .filter((q) => q.eq(q.field("isArchived"), false))
      .collect();

    const popularMeals = [...menuItems]
      .sort((a, b) => b.orderCount - a.orderCount)
      .slice(0, 5);

    return {
      restaurant,
      canViewFinancials,
      todaySalesMinor,
      todayOrdersCount: todayOrders.length,
      pendingOrders,
      preparingOrders,
      completedOrders,
      outstandingPaymentsMinor,
      openTableSessionsCount: openSessions.length,
      popularMeals,
      recentTransactions: canViewFinancials ? payments.slice(0, 10) : [],
    };
  },
});

export const listRestaurantStaff = query({
  args: { restaurantId: v.id("restaurants") },
  handler: async (ctx, args) => {
    await requireRestaurantPermission(ctx, args.restaurantId, "canManageStaff");
    const staffRows = await ctx.db
      .query("restaurant_staff")
      .withIndex("by_restaurant", (q) => q.eq("restaurantId", args.restaurantId))
      .collect();

    const invitations = await ctx.db
      .query("employee_invitations")
      .withIndex("by_restaurant", (q) => q.eq("restaurantId", args.restaurantId))
      .filter((q) => q.eq(q.field("status"), "pending"))
      .collect();

    const staff = await Promise.all(
      staffRows.map(async (s) => {
        const prof = await ctx.db.get(s.profileId);
        return {
          ...s,
          fullName: prof?.fullName ?? "Staff Member",
          email: prof?.email ?? "",
        };
      })
    );

    return { staff, invitations };
  },
});

export const inviteEmployee = mutation({
  args: {
    restaurantId: v.id("restaurants"),
    inviteeEmail: v.string(),
    role: v.union(
      v.literal("manager"),
      v.literal("cashier"),
      v.literal("order_manager"),
      v.literal("kitchen")
    ),
    customPermissions: v.optional(
      v.object({
        canManageMenu: v.boolean(),
        canManageOrders: v.boolean(),
        canManageTables: v.boolean(),
        canViewFinancials: v.boolean(),
        canManageStaff: v.boolean(),
        canEditRestaurantSettings: v.boolean(),
      })
    ),
  },
  handler: async (ctx, args) => {
    const { profile, restaurant } = await requireRestaurantPermission(
      ctx,
      args.restaurantId,
      "canManageStaff"
    );

    const email = args.inviteeEmail.trim().toLowerCase();
    if (!email.includes("@")) {
      throw new ConvexError("VALIDATION_ERROR: Enter a valid employee Google email.");
    }

    const now = Date.now();
    const permissions =
      args.customPermissions ?? defaultPermissionsForRole(args.role);
    const inviteToken = generateOpaqueToken("inv");

    const inviteId = await ctx.db.insert("employee_invitations", {
      restaurantId: args.restaurantId,
      invitedByProfileId: profile._id,
      inviteeEmail: email,
      role: args.role,
      permissions,
      inviteToken,
      status: "pending",
      expiresAt: now + 7 * 24 * 60 * 60 * 1000,
      createdAt: now,
    });

    await writeAuditLog(ctx, {
      actorProfileId: profile._id,
      action: "staff.invited",
      entityType: "employee_invitations",
      entityId: inviteId,
      metadata: { email, role: args.role },
    });

    await ctx.scheduler.runAfter(0, internal.emailOutbox.enqueueEmail, {
      dedupeKey: `staff_inv_${inviteId}`,
      toEmail: email,
      templateType: "staff_invitation",
      subject: `You are invited to join ${restaurant.name} on ChopPay`,
      textBody: `${profile.fullName} invited you as ${args.role} at ${restaurant.name}. Sign in to ChopPay with ${email} and use invite code ${inviteToken}.`,
      htmlBody: `<h2>Staff Invitation</h2><p><strong>${profile.fullName}</strong> invited you to join <strong>${restaurant.name}</strong> as <strong>${args.role}</strong>.</p><p>Invite code: <code>${inviteToken}</code></p>`,
    });

    return await ctx.db.get(inviteId);
  },
});

export const acceptEmployeeInvitation = mutation({
  args: { inviteToken: v.string() },
  handler: async (ctx, args) => {
    const profile = await requireProfile(ctx);
    const invite = await ctx.db
      .query("employee_invitations")
      .withIndex("by_token", (q) => q.eq("inviteToken", args.inviteToken.trim()))
      .unique();

    if (!invite || invite.status !== "pending") {
      throw new ConvexError("INVALID_INVITE: Invitation is invalid or already used.");
    }
    if (invite.expiresAt < Date.now()) {
      await ctx.db.patch(invite._id, { status: "expired" });
      throw new ConvexError("EXPIRED_INVITE: This invitation has expired.");
    }
    if (invite.inviteeEmail !== profile.email.toLowerCase()) {
      throw new ConvexError(
        "FORBIDDEN: Sign in with the Google account matching the invited email."
      );
    }

    const now = Date.now();
    await ctx.db.insert("restaurant_staff", {
      restaurantId: invite.restaurantId,
      profileId: profile._id,
      role: invite.role,
      permissions: invite.permissions,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.db.patch(invite._id, { status: "accepted" });
    await ctx.db.patch(profile._id, {
      accountType: profile.accountType === "customer" ? "staff" : profile.accountType,
      onboardingCompleted: true,
      updatedAt: now,
    });

    return { restaurantId: invite.restaurantId, role: invite.role };
  },
});

export const updateStaffPermissions = mutation({
  args: {
    restaurantId: v.id("restaurants"),
    staffId: v.id("restaurant_staff"),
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
    isActive: v.boolean(),
  },
  handler: async (ctx, args) => {
    const { profile } = await requireRestaurantPermission(
      ctx,
      args.restaurantId,
      "canManageStaff"
    );
    const target = await ctx.db.get(args.staffId);
    if (!target || target.restaurantId !== args.restaurantId) {
      throw new ConvexError("NOT_FOUND: Staff record not found.");
    }
    if (target.role === "owner") {
      throw new ConvexError("FORBIDDEN: Owner role permissions cannot be downgraded.");
    }

    await ctx.db.patch(args.staffId, {
      role: args.role,
      permissions: args.permissions,
      isActive: args.isActive,
      updatedAt: Date.now(),
    });

    await writeAuditLog(ctx, {
      actorProfileId: profile._id,
      action: "staff.permissions_updated",
      entityType: "restaurant_staff",
      entityId: args.staffId,
      metadata: { role: args.role, isActive: args.isActive },
    });
  },
});
