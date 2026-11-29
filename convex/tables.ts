import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import {
  generateOpaqueToken,
  generateReference,
  requireProfile,
  requireRestaurantPermission,
  writeAuditLog,
} from "./lib/auth";

/**
 * Creates a physical restaurant table with a secure, non-guessable opaque QR token.
 * No credentials or sensitive data are ever encoded in the QR code.
 */
export const createTable = mutation({
  args: {
    restaurantId: v.id("restaurants"),
    tableNumber: v.string(),
    label: v.optional(v.string()),
    capacity: v.number(),
  },
  handler: async (ctx, args) => {
    await requireRestaurantPermission(ctx, args.restaurantId, "canManageTables");
    const now = Date.now();
    const qrToken = generateOpaqueToken("choppay_tbl");

    const tableId = await ctx.db.insert("restaurant_tables", {
      restaurantId: args.restaurantId,
      tableNumber: args.tableNumber.trim(),
      label: args.label?.trim(),
      capacity: Math.max(1, args.capacity),
      qrToken,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    return await ctx.db.get(tableId);
  },
});

export const listRestaurantTables = query({
  args: { restaurantId: v.id("restaurants") },
  handler: async (ctx, args) => {
    await requireRestaurantPermission(ctx, args.restaurantId, "canManageTables");
    const tables = await ctx.db
      .query("restaurant_tables")
      .withIndex("by_restaurant", (q) => q.eq("restaurantId", args.restaurantId))
      .collect();

    return await Promise.all(
      tables.map(async (table) => {
        const activeSession = await ctx.db
          .query("table_sessions")
          .withIndex("by_table", (q) => q.eq("tableId", table._id))
          .filter((q) =>
            q.or(
              q.eq(q.field("status"), "open"),
              q.eq(q.field("status"), "partially_paid"),
              q.eq(q.field("status"), "paid")
            )
          )
          .first();

        return {
          ...table,
          activeSession,
        };
      })
    );
  },
});

/**
 * Staff-only view of a specific table, its active session, current ordered items,
 * payment progress, and available restaurant menu items for placing additional table orders.
 */
export const getTableSessionDetailsForStaff = query({
  args: {
    restaurantId: v.id("restaurants"),
    tableId: v.id("restaurant_tables"),
  },
  handler: async (ctx, args) => {
    await requireRestaurantPermission(ctx, args.restaurantId, "canManageTables");

    const table = await ctx.db.get(args.tableId);
    if (!table || table.restaurantId !== args.restaurantId) {
      throw new ConvexError("NOT_FOUND: Table does not belong to this restaurant.");
    }

    const activeSession = await ctx.db
      .query("table_sessions")
      .withIndex("by_table", (q) => q.eq("tableId", table._id))
      .filter((q) =>
        q.or(
          q.eq(q.field("status"), "open"),
          q.eq(q.field("status"), "partially_paid"),
          q.eq(q.field("status"), "paid")
        )
      )
      .first();

    const sessionItems = activeSession
      ? await ctx.db
          .query("table_order_items")
          .withIndex("by_session", (q) => q.eq("tableSessionId", activeSession._id))
          .collect()
      : [];

    const menuItems = (
      await ctx.db
        .query("food_items")
        .withIndex("by_restaurant_and_available", (q) =>
          q
            .eq("restaurantId", args.restaurantId)
            .eq("isAvailable", true)
            .eq("isArchived", false)
        )
        .collect()
    ).filter((m) => !m.isSoldOut);

    return {
      table,
      activeSession,
      sessionItems,
      menuItems,
    };
  },
});

/**
 * Ensures a restaurant has a unique, non-guessable restaurant-level QR token
 * (`choppay_rest_...`) so dine-in customers can scan a storefront/menu QR and pick their table.
 */
export const ensureRestaurantQrToken = mutation({
  args: { restaurantId: v.id("restaurants") },
  handler: async (ctx, args) => {
    const { restaurant } = await requireRestaurantPermission(
      ctx,
      args.restaurantId,
      "canManageTables"
    );
    if (restaurant.restaurantQrToken) {
      return { restaurantQrToken: restaurant.restaurantQrToken };
    }
    const token = generateOpaqueToken("choppay_rest");
    await ctx.db.patch(args.restaurantId, {
      restaurantQrToken: token,
      updatedAt: Date.now(),
    });
    return { restaurantQrToken: token };
  },
});

/**
 * Validates either a Table-specific QR token (`choppay_tbl_...`) OR a
 * Restaurant-level QR token (`choppay_rest_...`) on the backend.
 * Returns the restaurant, menu, and either the exact table + bill or the table list for selection.
 */
export const validateTableQr = query({
  args: { qrToken: v.string() },
  handler: async (ctx, args) => {
    const cleanToken = args.qrToken.trim();

    // Case 1: Restaurant-level QR token (lets customer browse menu & pick a table)
    if (cleanToken.startsWith("choppay_rest_")) {
      const restaurant = await ctx.db
        .query("restaurants")
        .withIndex("by_qr_token", (q) => q.eq("restaurantQrToken", cleanToken))
        .unique();

      if (!restaurant || restaurant.verificationStatus !== "approved") {
        throw new ConvexError(
          "INVALID_QR: This restaurant QR code is invalid or inactive."
        );
      }

      const tables = await ctx.db
        .query("restaurant_tables")
        .withIndex("by_restaurant", (q) => q.eq("restaurantId", restaurant._id))
        .filter((q) => q.eq(q.field("isActive"), true))
        .collect();

      const menuItems = await ctx.db
        .query("food_items")
        .withIndex("by_restaurant_and_available", (q) =>
          q
            .eq("restaurantId", restaurant._id)
            .eq("isAvailable", true)
            .eq("isArchived", false)
        )
        .collect();

      return {
        qrScope: "restaurant" as const,
        restaurant,
        table: null,
        availableTables: tables,
        activeSession: null,
        sessionItems: [],
        sessionPayments: [],
        menuItems: menuItems.filter((m) => !m.isSoldOut),
      };
    }

    // Case 2: Table-specific QR token (`choppay_tbl_...`), session code (`TBL-...`), or manual table number (`5`, `T5`, `Table 5`)
    let table = await ctx.db
      .query("restaurant_tables")
      .withIndex("by_qr_token", (q) => q.eq("qrToken", cleanToken))
      .unique();

    // Fallback 2a: Match by active table session code (e.g. "TBL-123456")
    if (!table && cleanToken.length >= 4) {
      const upper = cleanToken.toUpperCase();
      const sessions = await ctx.db.query("table_sessions").collect();
      const matchedSession = sessions.find(
        (s) =>
          s.sessionCode.toUpperCase() === upper &&
          (s.status === "open" || s.status === "partially_paid" || s.status === "paid")
      );
      if (matchedSession) {
        table = await ctx.db.get(matchedSession.tableId);
      }
    }

    // Fallback 2b: Match by manual table number (e.g. "5", "T5", "T-5", "Table 5") across approved restaurants
    if (!table && cleanToken.length >= 1 && cleanToken.length <= 24) {
      const normalizeTableKey = (s: string) =>
        s
          .trim()
          .toLowerCase()
          .replace(/^table\s*/i, "")
          .replace(/^t[-_\s]*/i, "")
          .replace(/[^a-z0-9]/g, "");
      const targetKey = normalizeTableKey(cleanToken);
      if (targetKey.length > 0) {
        const allTables = (await ctx.db.query("restaurant_tables").collect()).filter(
          (t) => t.isActive
        );
        const candidates = [];
        for (const t of allTables) {
          const tKey = normalizeTableKey(t.tableNumber);
          if (
            t.tableNumber.trim().toLowerCase() === cleanToken.toLowerCase() ||
            tKey === targetKey
          ) {
            const rest = await ctx.db.get(t.restaurantId);
            if (rest && rest.verificationStatus === "approved") {
              const openSess = await ctx.db
                .query("table_sessions")
                .withIndex("by_table", (q) => q.eq("tableId", t._id))
                .filter((q) =>
                  q.or(
                    q.eq(q.field("status"), "open"),
                    q.eq(q.field("status"), "partially_paid")
                  )
                )
                .first();
              candidates.push({ table: t, hasOpenSession: Boolean(openSess) });
            }
          }
        }
        candidates.sort((a, b) => Number(b.hasOpenSession) - Number(a.hasOpenSession));
        if (candidates.length > 0) {
          table = candidates[0].table;
        }
      }
    }

    if (!table || !table.isActive) {
      throw new ConvexError(
        `INVALID_QR: No active table found for "${cleanToken}". Please scan the restaurant's printed ChopPay QR code or ask your waiter for the table code.`
      );
    }

    const restaurant = await ctx.db.get(table.restaurantId);
    if (!restaurant || restaurant.verificationStatus !== "approved") {
      throw new ConvexError(
        "RESTAURANT_UNAVAILABLE: This restaurant is not currently active on ChopPay."
      );
    }

    const activeSession = await ctx.db
      .query("table_sessions")
      .withIndex("by_table", (q) => q.eq("tableId", table._id))
      .filter((q) =>
        q.or(
          q.eq(q.field("status"), "open"),
          q.eq(q.field("status"), "partially_paid"),
          q.eq(q.field("status"), "paid")
        )
      )
      .first();

    let sessionItems: Array<Record<string, unknown>> = [];
    let sessionPayments: Array<Record<string, unknown>> = [];

    if (activeSession) {
      sessionItems = await ctx.db
        .query("table_order_items")
        .withIndex("by_session", (q) => q.eq("tableSessionId", activeSession._id))
        .collect();
      sessionPayments = await ctx.db
        .query("payments")
        .withIndex("by_table_session", (q) => q.eq("tableSessionId", activeSession._id))
        .collect();
    }

    const menuItems = await ctx.db
      .query("food_items")
      .withIndex("by_restaurant_and_available", (q) =>
        q
          .eq("restaurantId", restaurant._id)
          .eq("isAvailable", true)
          .eq("isArchived", false)
      )
      .collect();

    return {
      qrScope: "table" as const,
      restaurant,
      table,
      availableTables: [table],
      activeSession,
      sessionItems,
      sessionPayments,
      menuItems: menuItems.filter((m) => !m.isSoldOut),
    };
  },
});

export const openTableSession = mutation({
  args: {
    tableId: v.id("restaurant_tables"),
  },
  handler: async (ctx, args) => {
    const profile = await requireProfile(ctx);
    const table = await ctx.db.get(args.tableId);
    if (!table || !table.isActive) {
      throw new ConvexError("NOT_FOUND: Table not found.");
    }

    const restaurant = await ctx.db.get(table.restaurantId);
    if (!restaurant) throw new ConvexError("NOT_FOUND: Restaurant not found.");

    const existing = await ctx.db
      .query("table_sessions")
      .withIndex("by_table", (q) => q.eq("tableId", table._id))
      .filter((q) =>
        q.or(
          q.eq(q.field("status"), "open"),
          q.eq(q.field("status"), "partially_paid")
        )
      )
      .first();

    if (existing) return existing;

    const now = Date.now();
    const sessionId = await ctx.db.insert("table_sessions", {
      restaurantId: restaurant._id,
      tableId: table._id,
      openedByProfileId: profile._id,
      sessionCode: generateReference("TBL"),
      status: "open",
      currencyCode: restaurant.currencyCode,
      totalAmountMinor: 0,
      paidAmountMinor: 0,
      outstandingAmountMinor: 0,
      allowsPartialPayment: restaurant.allowsPartialTablePayment,
      version: 1,
      openedAt: now,
      updatedAt: now,
    });

    return await ctx.db.get(sessionId);
  },
});

/**
 * Adds a customer or restaurant-staff order onto an active table session,
 * atomically updating the outstanding bill.
 */
export const addTableOrder = mutation({
  args: {
    tableId: v.id("restaurant_tables"),
    placedByRole: v.union(v.literal("customer"), v.literal("staff")),
    items: v.array(
      v.object({
        foodItemId: v.id("food_items"),
        quantity: v.number(),
        specialInstructions: v.optional(v.string()),
      })
    ),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const profile = await requireProfile(ctx);
    const table = await ctx.db.get(args.tableId);
    if (!table || !table.isActive) {
      throw new ConvexError("NOT_FOUND: Table not found.");
    }

    if (args.placedByRole === "staff") {
      await requireRestaurantPermission(ctx, table.restaurantId, "canManageTables");
    }

    if (args.items.length === 0) {
      throw new ConvexError("VALIDATION_ERROR: Select at least one meal.");
    }

    const restaurant = await ctx.db.get(table.restaurantId);
    if (!restaurant) throw new ConvexError("NOT_FOUND: Restaurant not found.");

    const now = Date.now();
    let session = await ctx.db
      .query("table_sessions")
      .withIndex("by_table", (q) => q.eq("tableId", table._id))
      .filter((q) =>
        q.or(
          q.eq(q.field("status"), "open"),
          q.eq(q.field("status"), "partially_paid")
        )
      )
      .first();

    if (!session) {
      const sessionId = await ctx.db.insert("table_sessions", {
        restaurantId: restaurant._id,
        tableId: table._id,
        openedByProfileId: profile._id,
        sessionCode: generateReference("TBL"),
        status: "open",
        currencyCode: restaurant.currencyCode,
        totalAmountMinor: 0,
        paidAmountMinor: 0,
        outstandingAmountMinor: 0,
        allowsPartialPayment: restaurant.allowsPartialTablePayment,
        version: 1,
        openedAt: now,
        updatedAt: now,
      });
      session = (await ctx.db.get(sessionId))!;
    }

    let orderSubtotalMinor = 0;
    const snapshots = [];

    for (const reqItem of args.items) {
      if (!Number.isInteger(reqItem.quantity) || reqItem.quantity < 1) {
        throw new ConvexError("VALIDATION_ERROR: Quantity must be >= 1.");
      }
      const food = await ctx.db.get(reqItem.foodItemId);
      if (
        !food ||
        food.restaurantId !== restaurant._id ||
        !food.isAvailable ||
        food.isSoldOut ||
        food.isArchived
      ) {
        throw new ConvexError(
          `ITEM_UNAVAILABLE: "${food?.name ?? "Meal"}" is unavailable.`
        );
      }
      const lineTotalMinor = food.priceMinor * reqItem.quantity;
      orderSubtotalMinor += lineTotalMinor;
      snapshots.push({
        foodItemId: food._id,
        itemNameSnapshot: food.name,
        unitPriceMinorSnapshot: food.priceMinor,
        quantity: reqItem.quantity,
        addonsSnapshot: [],
        lineTotalMinor,
        specialInstructions: reqItem.specialInstructions?.trim(),
      });
    }

    const tableOrderId = await ctx.db.insert("table_orders", {
      tableSessionId: session._id,
      restaurantId: restaurant._id,
      tableId: table._id,
      placedByProfileId: profile._id,
      placedByRole: args.placedByRole,
      status: args.placedByRole === "staff" ? "confirmed" : "pending",
      subtotalMinor: orderSubtotalMinor,
      notes: args.notes?.trim(),
      createdAt: now,
      updatedAt: now,
    });

    for (const snap of snapshots) {
      await ctx.db.insert("table_order_items", {
        tableOrderId,
        tableSessionId: session._id,
        ...snap,
        createdAt: now,
      });
    }

    const currentSubtotal =
      session.subtotalAmountMinor ??
      Math.max(0, session.totalAmountMinor - (session.serviceFeeMinor ?? 0));
    const newSubtotal = currentSubtotal + orderSubtotalMinor;
    const newServiceFee = Math.round(newSubtotal * 0.015); // 1.5% ChopPay platform fee on all table QR bills
    const newTotal = newSubtotal + newServiceFee;
    const newOutstanding = Math.max(0, newTotal - session.paidAmountMinor);

    await ctx.db.patch(session._id, {
      subtotalAmountMinor: newSubtotal,
      serviceFeeMinor: newServiceFee,
      totalAmountMinor: newTotal,
      outstandingAmountMinor: newOutstanding,
      status: session.paidAmountMinor > 0 ? "partially_paid" : "open",
      version: session.version + 1,
      updatedAt: now,
    });

    return {
      tableOrderId,
      session: await ctx.db.get(session._id),
    };
  },
});

export const closeTableSession = mutation({
  args: {
    tableSessionId: v.id("table_sessions"),
    forceCloseWithBalanceNote: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const session = await ctx.db.get(args.tableSessionId);
    if (!session) throw new ConvexError("NOT_FOUND: Table session not found.");

    const { profile } = await requireRestaurantPermission(
      ctx,
      session.restaurantId,
      "canManageTables"
    );

    if (session.outstandingAmountMinor > 0 && !args.forceCloseWithBalanceNote?.trim()) {
      throw new ConvexError(
        "OUTSTANDING_BALANCE: This table still has an unpaid balance. Confirm a note to close manually."
      );
    }

    const now = Date.now();
    await ctx.db.patch(session._id, {
      status: "closed",
      closedByProfileId: profile._id,
      closedAt: now,
      version: session.version + 1,
      updatedAt: now,
    });

    await writeAuditLog(ctx, {
      actorProfileId: profile._id,
      action: "table_session.closed",
      entityType: "table_sessions",
      entityId: session._id,
      metadata: {
        outstandingAmountMinor: session.outstandingAmountMinor,
        note: args.forceCloseWithBalanceNote,
      },
    });

    return await ctx.db.get(session._id);
  },
});
