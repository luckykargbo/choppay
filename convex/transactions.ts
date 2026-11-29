import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import {
  requireAdmin,
  requireRestaurantPermission,
  writeAuditLog,
} from "./lib/auth";

/**
 * Centralized Restaurant Transaction Ledger & Financial Reconciliation Summary.
 * Strictly guarded by `canViewFinancials` permission (Owner / Manager / Admin only).
 * All calculations use integer minor currency units (`SLE` / `NLe`).
 */
export const getRestaurantLedger = query({
  args: {
    restaurantId: v.id("restaurants"),
    statusFilter: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireRestaurantPermission(ctx, args.restaurantId, "canViewFinancials");

    let txns = await ctx.db
      .query("transactions")
      .withIndex("by_restaurant", (q) => q.eq("restaurantId", args.restaurantId))
      .order("desc")
      .take(150);

    const adjustments = await ctx.db
      .query("transaction_adjustments")
      .withIndex("by_restaurant", (q) => q.eq("restaurantId", args.restaurantId))
      .order("desc")
      .take(100);

    // Reconciliation totals (integer minor units only)
    let grossPaidMinor = 0;
    let totalRefundedMinor = 0;
    let pendingMinor = 0;
    let liveGrossMinor = 0;
    let simulatedGrossMinor = 0;

    for (const t of txns) {
      if (
        t.status === "succeeded" ||
        t.status === "partially_paid" ||
        t.status === "partially_refunded" ||
        t.status === "refunded"
      ) {
        grossPaidMinor += t.amountPaidMinor;
        totalRefundedMinor += t.refundedAmountMinor;
        if (t.isSimulated) {
          simulatedGrossMinor += t.amountPaidMinor;
        } else {
          liveGrossMinor += t.amountPaidMinor;
        }
      } else if (t.status === "pending" || t.status === "processing") {
        pendingMinor += t.originalAmountMinor;
      }
    }

    if (args.statusFilter && args.statusFilter !== "all") {
      txns = txns.filter((t) => t.status === args.statusFilter);
    }

    return {
      summary: {
        currencyCode: "SLE",
        grossPaidMinor,
        totalRefundedMinor,
        netSettledMinor: Math.max(0, grossPaidMinor - totalRefundedMinor),
        pendingMinor,
        liveGrossMinor,
        simulatedGrossMinor,
        transactionCount: txns.length,
        adjustmentCount: adjustments.length,
      },
      transactions: txns,
      adjustments,
    };
  },
});

/**
 * Super Administrator platform-wide transaction ledger & reconciliation overview.
 */
export const getAdminTransactionsLedger = query({
  args: { statusFilter: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);

    let txns = await ctx.db.query("transactions").order("desc").take(200);
    if (args.statusFilter && args.statusFilter !== "all") {
      txns = txns.filter((t) => t.status === args.statusFilter);
    }

    let totalNetSettledMinor = 0;
    let totalLiveMinor = 0;
    let totalSimulatedMinor = 0;
    let totalRefundedMinor = 0;
    for (const t of txns) {
      const net = Math.max(0, t.amountPaidMinor - t.refundedAmountMinor);
      totalNetSettledMinor += net;
      totalRefundedMinor += t.refundedAmountMinor;
      if (t.isSimulated) totalSimulatedMinor += net;
      else totalLiveMinor += net;
    }

    return {
      summary: {
        currencyCode: "SLE",
        totalNetSettledMinor,
        totalLiveMinor,
        totalSimulatedMinor,
        totalRefundedMinor,
        count: txns.length,
      },
      transactions: txns,
    };
  },
});

/**
 * Records an immutable reconciliation adjustment note on a financial transaction
 * without ever silently modifying historical completed records.
 */
export const addReconciliationNote = mutation({
  args: {
    transactionId: v.id("transactions"),
    reason: v.string(),
  },
  handler: async (ctx, args) => {
    const txn = await ctx.db.get(args.transactionId);
    if (!txn) throw new ConvexError("NOT_FOUND: Transaction not found.");
    if (!txn.restaurantId) {
      throw new ConvexError(
        "INVALID_STATE: Platform registration transactions are reconciled by ChopPay Finance Admin."
      );
    }
    const restaurantId = txn.restaurantId;

    const { profile } = await requireRestaurantPermission(
      ctx,
      restaurantId,
      "canViewFinancials"
    );

    if (args.reason.trim().length < 4) {
      throw new ConvexError("VALIDATION_ERROR: Enter a clear reconciliation note.");
    }

    const adjId = await ctx.db.insert("transaction_adjustments", {
      transactionId: txn._id,
      paymentId: txn.paymentId,
      restaurantId,
      actorProfileId: profile._id,
      adjustmentType: "reconciliation_note",
      amountMinor: 0,
      currencyCode: txn.currencyCode,
      reason: args.reason.trim(),
      createdAt: Date.now(),
    });

    await writeAuditLog(ctx, {
      actorProfileId: profile._id,
      action: "transaction.reconciliation_note_added",
      entityType: "transactions",
      entityId: txn._id,
      metadata: { reason: args.reason.trim(), adjustmentId: adjId },
    });

    return adjId;
  },
});
