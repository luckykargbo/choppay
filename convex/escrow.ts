import { ConvexError, v } from "convex/values";
import {
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import { internal } from "./_generated/api";
import {
  generateReference,
  normalizeSierraLeonePhone,
  requireAdmin,
  requireProfile,
  requireRestaurantPermission,
  writeAuditLog,
} from "./lib/auth";
import { getConfiguredEnv } from "./lib/env";
import { Id } from "./_generated/dataModel";

const MAX_DELIVERY_CODE_ATTEMPTS = 5;

/**
 * Generates a cryptographically strong 6-digit numeric Delivery Confirmation Code
 * (100000–999999) shown ONLY to the paying customer (never to the restaurant/vendor).
 */
export function generateDeliveryConfirmationCode(): string {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  const num = 100000 + (buf[0] % 900000);
  return String(num);
}

/**
 * Internal helper invoked atomically by `payments:finalizeVerifiedPayment` when a customer
 * completes payment for an order (delivery, 2-3+ day pre-order, or dine-in).
 * Locks merchant net funds in ChopPay Escrow (`held`) until the vendor enters the customer's
 * 6-digit delivery confirmation code at handover.
 */
export const createEscrowHoldForOrder = internalMutation({
  args: {
    orderId: v.id("orders"),
    paymentId: v.id("payments"),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("escrow_holds")
      .withIndex("by_order", (q) => q.eq("orderId", args.orderId))
      .unique();
    if (existing) {
      return {
        escrowId: existing._id,
        escrowCode: existing.escrowCode,
        deliveryConfirmationCode: existing.deliveryConfirmationCode,
        alreadyExisted: true,
      };
    }

    const order = await ctx.db.get(args.orderId);
    const payment = await ctx.db.get(args.paymentId);
    if (!order || !payment) {
      throw new ConvexError("NOT_FOUND: Order or payment missing for escrow lock.");
    }

    const now = Date.now();
    const deliveryCode = generateDeliveryConfirmationCode();
    const escrowCode = generateReference("ESC");
    const grossAmountMinor = payment.amountMinor;
    const platformFeeMinor = Math.min(order.serviceFeeMinor, grossAmountMinor);
    const merchantNetMinor = Math.max(0, grossAmountMinor - platformFeeMinor);

    const expectedDeliveryAt = order.scheduledFor ?? order.estimatedReadyAt;
    const cancellationCutoffAt =
      expectedDeliveryAt && expectedDeliveryAt - now > 24 * 60 * 60 * 1000
        ? expectedDeliveryAt - 24 * 60 * 60 * 1000
        : now + 10 * 60 * 1000;

    const escrowId = await ctx.db.insert("escrow_holds", {
      escrowCode,
      orderId: order._id,
      paymentId: payment._id,
      restaurantId: order.restaurantId,
      customerProfileId: order.customerProfileId,
      currencyCode: payment.currencyCode,
      grossAmountMinor,
      platformFeeMinor,
      merchantNetMinor,
      status: "held",
      deliveryConfirmationCode: deliveryCode,
      failedCodeAttempts: 0,
      expectedDeliveryAt,
      cancellationCutoffAt,
      heldAt: now,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.db.patch(order._id, {
      deliveryConfirmationCode: deliveryCode,
      escrowStatus: "held",
      updatedAt: now,
    });

    // Credit merchant's HELD ESCROW balance (not withdrawable until code release!)
    const wallet = await ctx.db
      .query("merchant_wallets")
      .withIndex("by_restaurant", (q) => q.eq("restaurantId", order.restaurantId))
      .unique();
    if (wallet) {
      await ctx.db.patch(wallet._id, {
        heldEscrowMinor: wallet.heldEscrowMinor + merchantNetMinor,
        updatedAt: now,
      });
    } else {
      await ctx.db.insert("merchant_wallets", {
        restaurantId: order.restaurantId,
        currencyCode: payment.currencyCode,
        heldEscrowMinor: merchantNetMinor,
        availableBalanceMinor: 0,
        totalReleasedMinor: 0,
        totalPaidOutMinor: 0,
        updatedAt: now,
      });
    }

    // Notify customer with their private 6-digit delivery release code
    await ctx.db.insert("notifications", {
      profileId: order.customerProfileId,
      type: "payment",
      title: `Funds Protected in Escrow — Code: ${deliveryCode}`,
      body: `NLe ${(grossAmountMinor / 100).toFixed(2)} for ${order.orderReference} is safely held in ChopPay Escrow. Share code ${deliveryCode} ONLY when you receive your food.`,
      relatedId: order._id,
      isRead: false,
      createdAt: now,
    });

    await writeAuditLog(ctx, {
      actorProfileId: order.customerProfileId,
      action: "escrow.funds_held",
      entityType: "escrow_holds",
      entityId: escrowId,
      metadata: {
        escrowCode,
        orderReference: order.orderReference,
        grossAmountMinor,
        platformFeeMinor,
        merchantNetMinor,
      },
    });

    return {
      escrowId,
      escrowCode,
      deliveryConfirmationCode: deliveryCode,
      alreadyExisted: false,
    };
  },
});

/**
 * Vendor / Staff enters the customer's 6-digit Delivery Confirmation Code at handover.
 * Atomically releases funds from ChopPay Escrow into the merchant's withdrawable balance
 * and marks the order `completed`.
 */
export const confirmDeliveryWithCode = mutation({
  args: {
    orderId: v.id("orders"),
    confirmationCode: v.string(),
  },
  handler: async (ctx, args) => {
    const order = await ctx.db.get(args.orderId);
    if (!order) throw new ConvexError("NOT_FOUND: Order not found.");

    const { profile } = await requireRestaurantPermission(
      ctx,
      order.restaurantId,
      "canManageOrders"
    );

    const escrow = await ctx.db
      .query("escrow_holds")
      .withIndex("by_order", (q) => q.eq("orderId", order._id))
      .unique();
    if (!escrow) {
      throw new ConvexError(
        "ESCROW_NOT_FOUND: No active escrow hold exists for this order (ensure payment is verified first)."
      );
    }
    if (escrow.status === "released") {
      return {
        released: true,
        alreadyReleased: true,
        escrowCode: escrow.escrowCode,
        merchantNetMinor: escrow.merchantNetMinor,
      };
    }
    if (escrow.status === "disputed") {
      throw new ConvexError(
        "ESCROW_FROZEN: This escrow is frozen due to a customer dispute and requires Administrator review."
      );
    }
    if (escrow.status === "refunded") {
      throw new ConvexError(
        "ESCROW_REFUNDED: This order was already refunded to the customer."
      );
    }
    if (escrow.failedCodeAttempts >= MAX_DELIVERY_CODE_ATTEMPTS) {
      throw new ConvexError(
        "CODE_LOCKED: Too many incorrect code attempts. Contact ChopPay Admin to verify delivery."
      );
    }

    const cleanCode = args.confirmationCode.replace(/\s+/g, "").trim();
    const now = Date.now();

    if (cleanCode !== escrow.deliveryConfirmationCode) {
      const nextAttempts = escrow.failedCodeAttempts + 1;
      await ctx.db.patch(escrow._id, {
        failedCodeAttempts: nextAttempts,
        updatedAt: now,
      });
      await writeAuditLog(ctx, {
        actorProfileId: profile._id,
        action: "escrow.code_mismatch",
        entityType: "escrow_holds",
        entityId: escrow._id,
        metadata: { attempts: nextAttempts },
      });
      throw new ConvexError(
        `INVALID_CODE: Incorrect delivery code (${MAX_DELIVERY_CODE_ATTEMPTS - nextAttempts} attempt(s) remaining). Ask the customer to read their 6-digit ChopPay code.`
      );
    }

    // Valid code match -> Release Escrow to Merchant Wallet & complete order atomically!
    await ctx.db.patch(escrow._id, {
      status: "released",
      releasedAt: now,
      confirmedByProfileId: profile._id,
      updatedAt: now,
    });

    await ctx.db.patch(order._id, {
      status: "completed",
      escrowStatus: "released",
      deliveryConfirmedAt: now,
      updatedAt: now,
    });

    await ctx.db.insert("order_status_history", {
      orderId: order._id,
      fromStatus: order.status,
      toStatus: "completed",
      changedByProfileId: profile._id,
      note: `Delivery verified via customer 6-digit code — Escrow ${escrow.escrowCode} released`,
      createdAt: now,
    });

    const wallet = await ctx.db
      .query("merchant_wallets")
      .withIndex("by_restaurant", (q) => q.eq("restaurantId", order.restaurantId))
      .unique();
    if (wallet) {
      await ctx.db.patch(wallet._id, {
        heldEscrowMinor: Math.max(0, wallet.heldEscrowMinor - escrow.merchantNetMinor),
        availableBalanceMinor: wallet.availableBalanceMinor + escrow.merchantNetMinor,
        totalReleasedMinor: wallet.totalReleasedMinor + escrow.merchantNetMinor,
        updatedAt: now,
      });
    }

    const [restaurant, customer] = await Promise.all([
      ctx.db.get(order.restaurantId),
      ctx.db.get(order.customerProfileId),
    ]);

    if (restaurant) {
      const owner = await ctx.db.get(restaurant.ownerProfileId);
      await ctx.db.insert("notifications", {
        profileId: restaurant.ownerProfileId,
        type: "payment",
        title: `Escrow Released — NLe ${(escrow.merchantNetMinor / 100).toFixed(2)}`,
        body: `Delivery code verified for ${order.orderReference}. NLe ${(escrow.merchantNetMinor / 100).toFixed(2)} is now available in your ChopPay wallet.`,
        relatedId: escrow._id,
        isRead: false,
        createdAt: now,
      });
      if (owner?.email) {
        await ctx.scheduler.runAfter(0, internal.emailOutbox.enqueueEmail, {
          dedupeKey: `escrow_rel_${escrow._id}`,
          toEmail: owner.email,
          templateType: "escrow_released",
          subject: `ChopPay Escrow Released — ${order.orderReference} (NLe ${(escrow.merchantNetMinor / 100).toFixed(2)})`,
          textBody: `Delivery code verified for order ${order.orderReference}. NLe ${(escrow.merchantNetMinor / 100).toFixed(2)} has been released from ChopPay Escrow into your available balance.`,
          htmlBody: `<h2>ChopPay Escrow Funds Released</h2><p>Delivery was verified for order <strong>${order.orderReference}</strong>.</p><p><strong>Released to Merchant Wallet:</strong> NLe ${(escrow.merchantNetMinor / 100).toFixed(2)} (Platform Fee: NLe ${(escrow.platformFeeMinor / 100).toFixed(2)}).</p>`,
        });
      }
    }

    if (customer) {
      await ctx.db.insert("notifications", {
        profileId: customer._id,
        type: "order",
        title: "Delivery Confirmed & Order Completed",
        body: `Thank you! Your delivery code for ${order.orderReference} was confirmed and funds were released to ${restaurant?.name ?? "the vendor"}.`,
        relatedId: order._id,
        isRead: false,
        createdAt: now,
      });
    }

    await writeAuditLog(ctx, {
      actorProfileId: profile._id,
      action: "escrow.released_via_code",
      entityType: "escrow_holds",
      entityId: escrow._id,
      metadata: {
        escrowCode: escrow.escrowCode,
        orderReference: order.orderReference,
        merchantNetMinor: escrow.merchantNetMinor,
      },
    });

    return {
      released: true,
      alreadyReleased: false,
      escrowCode: escrow.escrowCode,
      merchantNetMinor: escrow.merchantNetMinor,
    };
  },
});

/**
 * Customer freezes a held escrow if food never arrived or has a serious issue.
 * Locks the funds (`disputed`) so the vendor cannot release them until Admin resolves.
 */
export const raiseEscrowDispute = mutation({
  args: {
    orderId: v.id("orders"),
    reason: v.string(),
  },
  handler: async (ctx, args) => {
    const profile = await requireProfile(ctx);
    const order = await ctx.db.get(args.orderId);
    if (!order || order.customerProfileId !== profile._id) {
      throw new ConvexError("FORBIDDEN: Order not found.");
    }
    if (args.reason.trim().length < 6) {
      throw new ConvexError("VALIDATION_ERROR: Please explain the delivery issue clearly.");
    }

    const escrow = await ctx.db
      .query("escrow_holds")
      .withIndex("by_order", (q) => q.eq("orderId", order._id))
      .unique();
    if (
      !escrow ||
      (escrow.status !== "held" && escrow.status !== "delivery_proof_submitted")
    ) {
      throw new ConvexError(
        "INVALID_STATE: Disputes can only be raised while funds are still held in escrow."
      );
    }

    const now = Date.now();
    await ctx.db.patch(escrow._id, {
      status: "disputed",
      disputeReason: args.reason.trim(),
      disputedAt: now,
      updatedAt: now,
    });
    await ctx.db.patch(order._id, {
      escrowStatus: "disputed",
      updatedAt: now,
    });

    const restaurant = await ctx.db.get(order.restaurantId);
    if (restaurant) {
      await ctx.db.insert("notifications", {
        profileId: restaurant.ownerProfileId,
        type: "order",
        title: `Escrow Frozen — Dispute on ${order.orderReference}`,
        body: `Customer froze escrow (${escrow.escrowCode}): ${args.reason.trim()}. ChopPay Admin will review.`,
        relatedId: escrow._id,
        isRead: false,
        createdAt: now,
      });
    }

    if (profile.email) {
      await ctx.scheduler.runAfter(0, internal.emailOutbox.enqueueEmail, {
        dedupeKey: `escrow_dispute_${escrow._id}`,
        toEmail: profile.email,
        templateType: "escrow_dispute",
        subject: `ChopPay Escrow Frozen — ${order.orderReference}`,
        textBody: `Your funds (NLe ${(escrow.grossAmountMinor / 100).toFixed(2)}) for ${order.orderReference} are frozen in ChopPay Escrow while an administrator reviews your report: "${args.reason.trim()}".`,
        htmlBody: `<h2>ChopPay Escrow Dispute Opened</h2><p>Your payment of <strong>NLe ${(escrow.grossAmountMinor / 100).toFixed(2)}</strong> for <strong>${order.orderReference}</strong> is safely frozen while ChopPay Administration reviews your case.</p><p>Reason: ${args.reason.trim()}</p>`,
      });
    }

    await writeAuditLog(ctx, {
      actorProfileId: profile._id,
      action: "escrow.dispute_raised",
      entityType: "escrow_holds",
      entityId: escrow._id,
      metadata: { reason: args.reason.trim(), escrowCode: escrow.escrowCode },
    });

    return { status: "disputed", escrowCode: escrow.escrowCode };
  },
});

/**
 * Anti-Waste Customer Cancellation Policy (protects vendors from buyer's remorse
 * after spending ingredients & 1-3 days preparing custom/pre-ordered food):
 * - Before vendor starts preparing AND before cancellationCutoffAt -> Free 100% escrow refund.
 * - Once vendor starts `preparing` (or after 24h cutoff) -> Free cancel BLOCKED.
 *   Before dispatch, customer may opt into late-cancel compensation split (80% vendor / 20% customer).
 * - Once `out_for_delivery` or `ready_for_collection` -> Self-cancel LOCKED completely;
 *   only genuine defect disputes are permitted via `raiseEscrowDispute`.
 */
export const cancelOrderWithEscrowPolicy = mutation({
  args: {
    orderId: v.id("orders"),
    reason: v.string(),
    acceptLateCancelSplit: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const profile = await requireProfile(ctx);
    const order = await ctx.db.get(args.orderId);
    if (!order || order.customerProfileId !== profile._id) {
      throw new ConvexError("FORBIDDEN: Order not found.");
    }
    if (
      order.status === "completed" ||
      order.status === "cancelled" ||
      order.status === "rejected"
    ) {
      throw new ConvexError("INVALID_STATE: Order is already closed.");
    }
    if (
      order.status === "out_for_delivery" ||
      order.status === "ready_for_collection"
    ) {
      throw new ConvexError(
        "CANCELLATION_LOCKED: Food is already prepared and ready/out for delivery. Arbitrary cancellations are blocked to protect the vendor — if there is a genuine defect, open a dispute with evidence."
      );
    }

    const now = Date.now();
    const escrow = await ctx.db
      .query("escrow_holds")
      .withIndex("by_order", (q) => q.eq("orderId", order._id))
      .unique();

    // Unpaid order can always be cancelled cleanly
    if (!escrow) {
      await ctx.db.patch(order._id, {
        status: "cancelled",
        cancellationReason: args.reason.trim(),
        updatedAt: now,
      });
      return { outcome: "cancelled_unpaid", refundedMinor: 0, merchantKeptMinor: 0 };
    }

    if (escrow.status !== "held") {
      throw new ConvexError(
        `INVALID_STATE: Cannot cancel while escrow status is "${escrow.status}".`
      );
    }

    const pastCutoff =
      escrow.cancellationCutoffAt !== undefined && now > escrow.cancellationCutoffAt;
    const vendorStartedPrep = order.status === "preparing";

    const wallet = await ctx.db
      .query("merchant_wallets")
      .withIndex("by_restaurant", (q) => q.eq("restaurantId", order.restaurantId))
      .unique();

    // Case 1: Free cancellation (vendor has NOT started preparing & still before cutoff)
    if (!vendorStartedPrep && !pastCutoff) {
      await ctx.db.patch(escrow._id, {
        status: "refunded",
        customerRefundedMinor: escrow.grossAmountMinor,
        resolutionNotes: `Customer free cancel before prep cutoff: ${args.reason.trim()}`,
        updatedAt: now,
      });
      await ctx.db.patch(order._id, {
        status: "cancelled",
        paymentStatus: "refunded",
        escrowStatus: "refunded",
        cancellationReason: args.reason.trim(),
        updatedAt: now,
      });
      if (wallet) {
        await ctx.db.patch(wallet._id, {
          heldEscrowMinor: Math.max(0, wallet.heldEscrowMinor - escrow.merchantNetMinor),
          updatedAt: now,
        });
      }
      await writeAuditLog(ctx, {
        actorProfileId: profile._id,
        action: "escrow.free_cancel_refunded",
        entityType: "escrow_holds",
        entityId: escrow._id,
        metadata: { reason: args.reason.trim(), refundedMinor: escrow.grossAmountMinor },
      });
      return {
        outcome: "free_full_refund",
        refundedMinor: escrow.grossAmountMinor,
        merchantKeptMinor: 0,
      };
    }

    // Case 2: Vendor already bought ingredients / started preparing (or within 24h cutoff)
    if (!args.acceptLateCancelSplit) {
      throw new ConvexError(
        "LATE_CANCEL_PROTECTED: The vendor has already begun preparing your food or the 24-hour pre-order cutoff has passed. Free cancellation is locked to prevent vendor waste. Confirm late-cancel policy (80% vendor compensation / 20% refund) or wait for delivery."
      );
    }

    const merchantCompMinor = Math.round(escrow.merchantNetMinor * 0.8);
    const customerRefundMinor = Math.max(0, escrow.merchantNetMinor - merchantCompMinor);

    await ctx.db.patch(escrow._id, {
      status: "released",
      releasedAt: now,
      customerRefundedMinor: customerRefundMinor,
      resolutionNotes: `Late cancellation 80/20 vendor protection split: ${args.reason.trim()}`,
      updatedAt: now,
    });
    await ctx.db.patch(order._id, {
      status: "cancelled",
      escrowStatus: "released",
      cancellationReason: `Late cancel (80% vendor compensation): ${args.reason.trim()}`,
      updatedAt: now,
    });
    if (wallet) {
      await ctx.db.patch(wallet._id, {
        heldEscrowMinor: Math.max(0, wallet.heldEscrowMinor - escrow.merchantNetMinor),
        availableBalanceMinor: wallet.availableBalanceMinor + merchantCompMinor,
        totalReleasedMinor: wallet.totalReleasedMinor + merchantCompMinor,
        updatedAt: now,
      });
    }

    await writeAuditLog(ctx, {
      actorProfileId: profile._id,
      action: "escrow.late_cancel_80_20_split",
      entityType: "escrow_holds",
      entityId: escrow._id,
      metadata: {
        reason: args.reason.trim(),
        merchantCompMinor,
        customerRefundMinor,
      },
    });

    return {
      outcome: "late_cancel_vendor_protected",
      refundedMinor: customerRefundMinor,
      merchantKeptMinor: merchantCompMinor,
    };
  },
});

/**
 * Anti-Refusal Protection: If the vendor delivers the food and the customer refuses
 * to share their 6-digit code ("I don't want it anymore"), the vendor submits Proof of Delivery
 * (photo + delivery notes). Starts a 24-hour uncontested auto-release window unless the
 * customer opens a valid defect dispute for ChopPay Admin inspection.
 */
export const submitDeliveryProofByVendor = mutation({
  args: {
    orderId: v.id("orders"),
    notes: v.string(),
    proofStorageId: v.optional(v.id("_storage")),
  },
  handler: async (ctx, args) => {
    const order = await ctx.db.get(args.orderId);
    if (!order) throw new ConvexError("NOT_FOUND: Order not found.");

    const { profile } = await requireRestaurantPermission(
      ctx,
      order.restaurantId,
      "canManageOrders"
    );

    const escrow = await ctx.db
      .query("escrow_holds")
      .withIndex("by_order", (q) => q.eq("orderId", order._id))
      .unique();
    if (!escrow || escrow.status !== "held") {
      throw new ConvexError(
        "INVALID_STATE: Delivery proof can only be submitted while escrow is held."
      );
    }
    if (args.notes.trim().length < 6) {
      throw new ConvexError(
        "VALIDATION_ERROR: Enter clear delivery proof details (location, time, handover notes)."
      );
    }

    const now = Date.now();
    const proofUrl = args.proofStorageId
      ? (await ctx.storage.getUrl(args.proofStorageId)) ?? undefined
      : undefined;
    const autoReleaseAt = now + 24 * 60 * 60 * 1000; // 24-hour customer challenge window

    await ctx.db.patch(escrow._id, {
      status: "delivery_proof_submitted",
      deliveryProofStorageId: args.proofStorageId,
      deliveryProofUrl: proofUrl,
      deliveryProofNotes: args.notes.trim(),
      deliveryProofSubmittedAt: now,
      autoReleaseAt,
      updatedAt: now,
    });
    await ctx.db.patch(order._id, {
      escrowStatus: "delivery_proof_submitted",
      updatedAt: now,
    });

    await ctx.db.insert("notifications", {
      profileId: order.customerProfileId,
      type: "order",
      title: `Delivery Proof Submitted — ${order.orderReference}`,
      body: `The vendor submitted proof of delivery. Please share your 6-digit code, or report a genuine food defect within 24 hours before ChopPay Escrow auto-releases funds to the vendor.`,
      relatedId: order._id,
      isRead: false,
      createdAt: now,
    });

    await writeAuditLog(ctx, {
      actorProfileId: profile._id,
      action: "escrow.delivery_proof_submitted",
      entityType: "escrow_holds",
      entityId: escrow._id,
      metadata: { notes: args.notes.trim(), autoReleaseAt },
    });

    return { status: "delivery_proof_submitted", autoReleaseAt };
  },
});

/**
 * Scheduled job (convex/crons.ts): automatically releases `delivery_proof_submitted`
 * escrows after 24 hours if the customer never opened a valid defect dispute.
 */
export const autoReleaseUncontestedEscrows = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const pendingProofs = await ctx.db
      .query("escrow_holds")
      .withIndex("by_status", (q) => q.eq("status", "delivery_proof_submitted"))
      .take(50);

    let releasedCount = 0;
    for (const escrow of pendingProofs) {
      if (escrow.autoReleaseAt && escrow.autoReleaseAt <= now) {
        await ctx.db.patch(escrow._id, {
          status: "released",
          releasedAt: now,
          resolutionNotes: "Auto-released after 24h uncontested vendor delivery proof",
          updatedAt: now,
        });
        await ctx.db.patch(escrow.orderId, {
          status: "completed",
          escrowStatus: "released",
          deliveryConfirmedAt: now,
          updatedAt: now,
        });
        const wallet = await ctx.db
          .query("merchant_wallets")
          .withIndex("by_restaurant", (q) => q.eq("restaurantId", escrow.restaurantId))
          .unique();
        if (wallet) {
          await ctx.db.patch(wallet._id, {
            heldEscrowMinor: Math.max(0, wallet.heldEscrowMinor - escrow.merchantNetMinor),
            availableBalanceMinor: wallet.availableBalanceMinor + escrow.merchantNetMinor,
            totalReleasedMinor: wallet.totalReleasedMinor + escrow.merchantNetMinor,
            updatedAt: now,
          });
        }
        releasedCount++;
      }
    }
    return { releasedCount };
  },
});

/**
 * Super Administrator resolves a held/proof-submitted/disputed escrow:
 * - "release_to_merchant": releases 100% net funds into merchant wallet (e.g. buyer's remorse / refused valid food)
 * - "refund_customer": deducts held escrow, records full refund & notifies customer
 * - "partial_split": releases `merchantShareMinor` to vendor and refunds remainder to customer
 */
export const resolveEscrowDisputeByAdmin = mutation({
  args: {
    escrowId: v.id("escrow_holds"),
    decision: v.union(
      v.literal("release_to_merchant"),
      v.literal("refund_customer"),
      v.literal("partial_split")
    ),
    merchantShareMinor: v.optional(v.number()),
    notes: v.string(),
  },
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx);
    const escrow = await ctx.db.get(args.escrowId);
    if (!escrow) throw new ConvexError("NOT_FOUND: Escrow hold not found.");
    if (
      escrow.status !== "held" &&
      escrow.status !== "delivery_proof_submitted" &&
      escrow.status !== "disputed"
    ) {
      throw new ConvexError("INVALID_STATE: Escrow is already finalized.");
    }
    if (args.notes.trim().length < 4) {
      throw new ConvexError("VALIDATION_ERROR: Admin resolution notes are required.");
    }

    const now = Date.now();
    const wallet = await ctx.db
      .query("merchant_wallets")
      .withIndex("by_restaurant", (q) => q.eq("restaurantId", escrow.restaurantId))
      .unique();

    if (args.decision === "partial_split") {
      const share = args.merchantShareMinor ?? Math.round(escrow.merchantNetMinor * 0.8);
      if (!Number.isInteger(share) || share < 0 || share > escrow.merchantNetMinor) {
        throw new ConvexError(
          "VALIDATION_ERROR: merchantShareMinor must be between 0 and merchantNetMinor."
        );
      }
      const customerBack = Math.max(0, escrow.merchantNetMinor - share);
      await ctx.db.patch(escrow._id, {
        status: "released",
        releasedAt: now,
        customerRefundedMinor: customerBack,
        resolvedByAdminId: admin._id,
        resolutionNotes: args.notes.trim(),
        updatedAt: now,
      });
      await ctx.db.patch(escrow.orderId, {
        status: "completed",
        escrowStatus: "released",
        updatedAt: now,
      });
      if (wallet) {
        await ctx.db.patch(wallet._id, {
          heldEscrowMinor: Math.max(0, wallet.heldEscrowMinor - escrow.merchantNetMinor),
          availableBalanceMinor: wallet.availableBalanceMinor + share,
          totalReleasedMinor: wallet.totalReleasedMinor + share,
          updatedAt: now,
        });
      }
      await writeAuditLog(ctx, {
        actorProfileId: admin._id,
        action: "admin.escrow_partial_split",
        entityType: "escrow_holds",
        entityId: escrow._id,
        metadata: { notes: args.notes.trim(), merchantShareMinor: share, customerRefundedMinor: customerBack },
      });
      return { status: "released", merchantShareMinor: share, customerRefundedMinor: customerBack };
    }

    if (args.decision === "release_to_merchant") {
      await ctx.db.patch(escrow._id, {
        status: "released",
        releasedAt: now,
        resolvedByAdminId: admin._id,
        resolutionNotes: args.notes.trim(),
        updatedAt: now,
      });
      await ctx.db.patch(escrow.orderId, {
        status: "completed",
        escrowStatus: "released",
        deliveryConfirmedAt: now,
        updatedAt: now,
      });
      if (wallet) {
        await ctx.db.patch(wallet._id, {
          heldEscrowMinor: Math.max(0, wallet.heldEscrowMinor - escrow.merchantNetMinor),
          availableBalanceMinor: wallet.availableBalanceMinor + escrow.merchantNetMinor,
          totalReleasedMinor: wallet.totalReleasedMinor + escrow.merchantNetMinor,
          updatedAt: now,
        });
      }
      await writeAuditLog(ctx, {
        actorProfileId: admin._id,
        action: "admin.escrow_released",
        entityType: "escrow_holds",
        entityId: escrow._id,
        metadata: { notes: args.notes.trim(), merchantNetMinor: escrow.merchantNetMinor },
      });
      return { status: "released" };
    }

    // refund_customer
    await ctx.db.patch(escrow._id, {
      status: "refunded",
      resolvedByAdminId: admin._id,
      resolutionNotes: args.notes.trim(),
      updatedAt: now,
    });
    await ctx.db.patch(escrow.orderId, {
      status: "cancelled",
      paymentStatus: "refunded",
      escrowStatus: "refunded",
      cancellationReason: args.notes.trim(),
      updatedAt: now,
    });
    if (wallet) {
      await ctx.db.patch(wallet._id, {
        heldEscrowMinor: Math.max(0, wallet.heldEscrowMinor - escrow.merchantNetMinor),
        updatedAt: now,
      });
    }

    const payment = await ctx.db.get(escrow.paymentId);
    if (payment && payment.status !== "refunded") {
      const refundable = payment.amountMinor - (payment.refundedAmountMinor ?? 0);
      if (refundable > 0) {
        await ctx.db.insert("refunds", {
          paymentId: payment._id,
          orderId: escrow.orderId,
          requestedByProfileId: admin._id,
          amountMinor: refundable,
          currencyCode: payment.currencyCode,
          reason: `Escrow dispute resolved in customer favour: ${args.notes.trim()}`,
          status: payment.isSimulated ? "succeeded" : "pending",
          createdAt: now,
          updatedAt: now,
        });
        await ctx.db.patch(payment._id, {
          refundedAmountMinor: payment.amountMinor,
          status: "refunded",
          updatedAt: now,
        });
        const txn = await ctx.db
          .query("transactions")
          .withIndex("by_payment", (q) => q.eq("paymentId", payment._id))
          .unique();
        if (txn) {
          await ctx.db.patch(txn._id, {
            refundedAmountMinor: payment.amountMinor,
            status: "refunded",
            updatedAt: now,
          });
        }
      }
    }

    await ctx.db.insert("notifications", {
      profileId: escrow.customerProfileId,
      type: "payment",
      title: "Escrow Refund Approved",
      body: `ChopPay Admin approved your escrow refund of NLe ${(escrow.grossAmountMinor / 100).toFixed(2)} (${args.notes.trim()}).`,
      relatedId: escrow._id,
      isRead: false,
      createdAt: now,
    });

    await writeAuditLog(ctx, {
      actorProfileId: admin._id,
      action: "admin.escrow_refunded",
      entityType: "escrow_holds",
      entityId: escrow._id,
      metadata: { notes: args.notes.trim(), grossAmountMinor: escrow.grossAmountMinor },
    });

    return { status: "refunded" };
  },
});

/**
 * Merchant financial dashboard: Held Escrow balance, Available withdrawable balance,
 * payout account settings, and active escrows (deliveryConfirmationCode STRICTLY REDACTED).
 */
export const getMerchantWalletAndEscrows = query({
  args: { restaurantId: v.id("restaurants") },
  handler: async (ctx, args) => {
    await requireRestaurantPermission(ctx, args.restaurantId, "canViewFinancials");

    const [restaurant, wallet, escrows, payouts] = await Promise.all([
      ctx.db.get(args.restaurantId),
      ctx.db
        .query("merchant_wallets")
        .withIndex("by_restaurant", (q) => q.eq("restaurantId", args.restaurantId))
        .unique(),
      ctx.db
        .query("escrow_holds")
        .withIndex("by_restaurant", (q) => q.eq("restaurantId", args.restaurantId))
        .order("desc")
        .take(50),
      ctx.db
        .query("merchant_payouts")
        .withIndex("by_restaurant", (q) => q.eq("restaurantId", args.restaurantId))
        .order("desc")
        .take(30),
    ]);

    // NEVER return deliveryConfirmationCode to merchants!
    const redactedEscrows = await Promise.all(
      escrows.map(async (e) => {
        const order = await ctx.db.get(e.orderId);
        return {
          _id: e._id,
          escrowCode: e.escrowCode,
          orderId: e.orderId,
          orderReference: order?.orderReference ?? "",
          orderType: order?.orderType ?? "delivery",
          grossAmountMinor: e.grossAmountMinor,
          platformFeeMinor: e.platformFeeMinor,
          merchantNetMinor: e.merchantNetMinor,
          currencyCode: e.currencyCode,
          status: e.status,
          expectedDeliveryAt: e.expectedDeliveryAt,
          heldAt: e.heldAt,
          releasedAt: e.releasedAt,
          disputeReason: e.disputeReason,
        };
      })
    );

    return {
      wallet: {
        currencyCode: "SLE",
        heldEscrowMinor: wallet?.heldEscrowMinor ?? 0,
        availableBalanceMinor: wallet?.availableBalanceMinor ?? 0,
        totalReleasedMinor: wallet?.totalReleasedMinor ?? 0,
        totalPaidOutMinor: wallet?.totalPaidOutMinor ?? 0,
      },
      payoutAccount: {
        providerId: restaurant?.payoutProviderId ?? null,
        accountNumber: restaurant?.payoutAccountNumber ?? null,
      },
      escrows: redactedEscrows,
      payouts,
    };
  },
});

export const updateMerchantPayoutAccount = mutation({
  args: {
    restaurantId: v.id("restaurants"),
    payoutProviderId: v.union(v.literal("m17"), v.literal("m18"), v.literal("m13")),
    payoutAccountNumber: v.string(),
  },
  handler: async (ctx, args) => {
    const { profile } = await requireRestaurantPermission(
      ctx,
      args.restaurantId,
      "canEditRestaurantSettings"
    );
    const normalized = normalizeSierraLeonePhone(args.payoutAccountNumber);
    await ctx.db.patch(args.restaurantId, {
      payoutProviderId: args.payoutProviderId,
      payoutAccountNumber: normalized,
      updatedAt: Date.now(),
    });
    await writeAuditLog(ctx, {
      actorProfileId: profile._id,
      action: "merchant.payout_account_updated",
      entityType: "restaurants",
      entityId: args.restaurantId,
      metadata: { providerId: args.payoutProviderId },
    });
    return { payoutProviderId: args.payoutProviderId, payoutAccountNumber: normalized };
  },
});

/**
 * Merchant requests withdrawal of released available balance to their Orange Money (m17)
 * or Q Money (m13) wallet. Atomically deducts `availableBalanceMinor` to prevent double-spend.
 */
export const requestMerchantPayout = mutation({
  args: {
    restaurantId: v.id("restaurants"),
    amountMinor: v.number(),
  },
  handler: async (ctx, args) => {
    const { profile } = await requireRestaurantPermission(
      ctx,
      args.restaurantId,
      "canViewFinancials"
    );
    if (!Number.isInteger(args.amountMinor) || args.amountMinor < 500) {
      throw new ConvexError(
        "VALIDATION_ERROR: Minimum withdrawal is NLe 5.00 (500 minor units)."
      );
    }

    const restaurant = await ctx.db.get(args.restaurantId);
    if (!restaurant?.payoutProviderId || !restaurant.payoutAccountNumber) {
      throw new ConvexError(
        "PAYOUT_ACCOUNT_MISSING: Configure your Orange Money (m17), AfriMoney (m18), or Q Money (m13) payout number first."
      );
    }

    const wallet = await ctx.db
      .query("merchant_wallets")
      .withIndex("by_restaurant", (q) => q.eq("restaurantId", args.restaurantId))
      .unique();
    if (!wallet || args.amountMinor > wallet.availableBalanceMinor) {
      throw new ConvexError(
        "INSUFFICIENT_BALANCE: Withdrawal exceeds your released available escrow balance."
      );
    }

    const now = Date.now();
    const payoutReference = generateReference("POUT");

    await ctx.db.patch(wallet._id, {
      availableBalanceMinor: wallet.availableBalanceMinor - args.amountMinor,
      totalPaidOutMinor: wallet.totalPaidOutMinor + args.amountMinor,
      updatedAt: now,
    });

    const payoutId = await ctx.db.insert("merchant_payouts", {
      payoutReference,
      restaurantId: args.restaurantId,
      requestedByProfileId: profile._id,
      amountMinor: args.amountMinor,
      currencyCode: "SLE",
      destinationProviderId: restaurant.payoutProviderId,
      destinationPhoneNumber: restaurant.payoutAccountNumber,
      status: "pending",
      createdAt: now,
      updatedAt: now,
    });

    await ctx.scheduler.runAfter(0, internal.escrow.dispatchMerchantMonimePayout, {
      payoutId,
    });

    await writeAuditLog(ctx, {
      actorProfileId: profile._id,
      action: "merchant.payout_requested",
      entityType: "merchant_payouts",
      entityId: payoutId,
      metadata: {
        payoutReference,
        amountMinor: args.amountMinor,
        providerId: restaurant.payoutProviderId,
      },
    });

    return { payoutId, payoutReference, status: "pending" };
  },
});

export const getPayoutByIdInternal = internalQuery({
  args: { payoutId: v.id("merchant_payouts") },
  handler: async (ctx, args) => await ctx.db.get(args.payoutId),
});

export const finalizeMerchantPayoutInternal = internalMutation({
  args: {
    payoutId: v.id("merchant_payouts"),
    status: v.union(v.literal("pending"), v.literal("succeeded"), v.literal("failed")),
    providerPayoutId: v.optional(v.string()),
    failureReason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const payout = await ctx.db.get(args.payoutId);
    if (!payout) return;
    const now = Date.now();
    await ctx.db.patch(payout._id, {
      status: args.status,
      providerPayoutId: args.providerPayoutId,
      failureReason: args.failureReason,
      updatedAt: now,
    });

    // If provider payout failed, restore merchant's available balance automatically
    if (args.status === "failed") {
      const wallet = await ctx.db
        .query("merchant_wallets")
        .withIndex("by_restaurant", (q) => q.eq("restaurantId", payout.restaurantId))
        .unique();
      if (wallet) {
        await ctx.db.patch(wallet._id, {
          availableBalanceMinor: wallet.availableBalanceMinor + payout.amountMinor,
          totalPaidOutMinor: Math.max(0, wallet.totalPaidOutMinor - payout.amountMinor),
          updatedAt: now,
        });
      }
    }
  },
});

/**
 * Dispatches merchant withdrawal via Monime Payouts API (POST /v1/payouts) when
 * MONIME_FINANCIAL_ACCOUNT_ID is configured; otherwise leaves `status: "pending"`
 * for ChopPay Admin manual disbursement (never fabricates disbursement).
 */
export const dispatchMerchantMonimePayout = internalAction({
  args: { payoutId: v.id("merchant_payouts") },
  handler: async (ctx, args): Promise<{ dispatched: boolean; status: string }> => {
    const token = getConfiguredEnv(process.env.MONIME_ACCESS_TOKEN);
    const spaceId = getConfiguredEnv(process.env.MONIME_SPACE_ID);
    const facId = getConfiguredEnv(process.env.MONIME_FINANCIAL_ACCOUNT_ID);
    if (!token || !spaceId || !facId) {
      return { dispatched: false, status: "pending_admin_disbursement" };
    }

    const payout = (await ctx.runQuery(internal.escrow.getPayoutByIdInternal, {
      payoutId: args.payoutId,
    })) as {
      _id: Id<"merchant_payouts">;
      payoutReference: string;
      amountMinor: number;
      currencyCode: string;
      destinationProviderId: "m17" | "m18" | "m13";
      destinationPhoneNumber: string;
    } | null;
    if (!payout) return { dispatched: false, status: "missing" };

    const resp = await fetch("https://api.monime.io/v1/payouts", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Monime-Space-Id": spaceId,
        "Idempotency-Key": payout.payoutReference,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        amount: { currency: payout.currencyCode, value: payout.amountMinor },
        source: { financialAccountId: facId },
        destination: {
          type: "momo",
          providerId: payout.destinationProviderId,
          accountNumber: payout.destinationPhoneNumber,
        },
        metadata: {
          payoutReference: payout.payoutReference,
          type: "merchant_escrow_withdrawal",
        },
      }),
    });

    if (!resp.ok) {
      const errText = await resp.text();
      await ctx.runMutation(internal.escrow.finalizeMerchantPayoutInternal, {
        payoutId: args.payoutId,
        status: "failed",
        failureReason: `Monime Payout HTTP ${resp.status}: ${errText.slice(0, 200)}`,
      });
      return { dispatched: false, status: "failed" };
    }

    const data = (await resp.json()) as {
      result?: { id?: string; status?: string };
      id?: string;
    };
    const rawStatus = String(data.result?.status ?? "pending").toLowerCase();
    const mapped =
      rawStatus === "completed" || rawStatus === "succeeded"
        ? "succeeded"
        : rawStatus === "failed"
        ? "failed"
        : "pending";

    await ctx.runMutation(internal.escrow.finalizeMerchantPayoutInternal, {
      payoutId: args.payoutId,
      status: mapped,
      providerPayoutId: data.result?.id ?? data.id,
    });
    return { dispatched: true, status: mapped };
  },
});

/**
 * Super Administrator Escrow Vault Dashboard:
 * Shows total funds currently held by ChopPay in Escrow, released funds, platform commission,
 * active disputes, and pending merchant payouts.
 */
export const getAdminEscrowVault = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);

    const [escrows, payouts] = await Promise.all([
      ctx.db.query("escrow_holds").order("desc").take(150),
      ctx.db.query("merchant_payouts").order("desc").take(100),
    ]);

    let totalHeldMinor = 0;
    let totalDisputedMinor = 0;
    let totalReleasedMinor = 0;
    let totalPlatformFeesMinor = 0;
    let heldCount = 0;
    let disputedCount = 0;

    for (const e of escrows) {
      if (e.status === "held" || e.status === "delivery_proof_submitted") {
        totalHeldMinor += e.grossAmountMinor;
        heldCount++;
      } else if (e.status === "disputed") {
        totalDisputedMinor += e.grossAmountMinor;
        disputedCount++;
      } else if (e.status === "released") {
        totalReleasedMinor += e.merchantNetMinor;
        totalPlatformFeesMinor += e.platformFeeMinor;
      }
    }

    const enrichedEscrows = await Promise.all(
      escrows.map(async (e) => {
        const [restaurant, customer, order] = await Promise.all([
          ctx.db.get(e.restaurantId),
          ctx.db.get(e.customerProfileId),
          ctx.db.get(e.orderId),
        ]);
        return {
          ...e,
          restaurantName: restaurant?.name ?? "Vendor",
          customerName: customer?.fullName ?? "Customer",
          orderReference: order?.orderReference ?? "",
          orderType: order?.orderType ?? "delivery",
        };
      })
    );

    const enrichedPayouts = await Promise.all(
      payouts.map(async (p) => {
        const restaurant = await ctx.db.get(p.restaurantId);
        return {
          ...p,
          restaurantName: restaurant?.name ?? "Vendor",
        };
      })
    );

    return {
      summary: {
        currencyCode: "SLE",
        totalHeldMinor,
        totalDisputedMinor,
        totalVaultLockedMinor: totalHeldMinor + totalDisputedMinor,
        totalReleasedMinor,
        totalPlatformFeesMinor,
        heldCount,
        disputedCount,
        pendingPayoutCount: payouts.filter((p) => p.status === "pending").length,
      },
      escrows: enrichedEscrows,
      payouts: enrichedPayouts,
    };
  },
});
