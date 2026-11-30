import { ConvexError, v } from "convex/values";
import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import { internal } from "./_generated/api";
import {
  enforceRateLimit,
  generateReference,
  normalizeSierraLeonePhone,
  requireProfile,
  requireRestaurantPermission,
  writeAuditLog,
} from "./lib/auth";
import { Id } from "./_generated/dataModel";
import { getConfiguredEnv } from "./lib/env";

const PAYMENT_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes

function extractMonimeErrorMessage(rawBody: string): string {
  try {
    const parsed = JSON.parse(rawBody) as {
      error?: { message?: string; reason?: string; details?: unknown };
      message?: string;
    };
    const msg = parsed.error?.message ?? parsed.message;
    const details = parsed.error?.details
      ? ` ${JSON.stringify(parsed.error.details)}`
      : "";
    if (msg && msg.trim().length > 0) {
      return `${msg.trim()}${details}`.slice(0, 360);
    }
  } catch {
    // Non-JSON response body
  }
  return rawBody.trim().slice(0, 360);
}

/**
 * Returns the configured payment provider channels so the UI never displays
 * unsupported methods and clearly distinguishes live Monime vs Development Simulator.
 *
 * Verified Monime Sierra Leone provider IDs (docs.monime.io):
 * - Orange Money:             m17 (Payment Codes API & Checkout Sessions)
 * - AfriMoney (Africell SL):  m18 (Payment Codes API & Checkout Sessions)
 * - Q Money:                  m13 (Payment Codes API & Checkout Sessions)
 */
export const getPaymentProviderConfig = query({
  args: {},
  handler: async () => {
    const hasMonime = Boolean(
      getConfiguredEnv(process.env.MONIME_ACCESS_TOKEN) &&
        getConfiguredEnv(process.env.MONIME_SPACE_ID)
    );
    const hasWebhookSecret = Boolean(
      getConfiguredEnv(process.env.MONIME_WEBHOOK_SECRET)
    );

    if (hasMonime) {
      return {
        provider: "monime" as const,
        isSimulated: false,
        webhookSecretConfigured: hasWebhookSecret,
        displayName: "Monime Sierra Leone (Orange Money, AfriMoney, Q Money & Banks)",
        currencyCode: "SLE",
        currencyDisplay: "NLe",
        methods: [
          {
            id: "orange_money",
            channel: "orange_money",
            monimeProviderId: "m17",
            requiresPhoneNumber: true,
            label: "Orange Money SL",
            subtitle: "Direct Monime Payment Code (m17) — Enter your +232 Orange number",
            isSimulated: false,
          },
          {
            id: "afrimoney",
            channel: "afrimoney",
            monimeProviderId: "m18",
            requiresPhoneNumber: true,
            label: "AfriMoney (Africell Money SL)",
            subtitle: "Direct Monime Payment Code (m18) — Enter your +232 Africell number",
            isSimulated: false,
          },
          {
            id: "q_money",
            channel: "q_money",
            monimeProviderId: "m13",
            requiresPhoneNumber: true,
            label: "Q Money SL",
            subtitle: "Direct Monime Payment Code (m13) — Enter your +232 QCell number",
            isSimulated: false,
          },
          {
            id: "monime_checkout",
            channel: "monime_checkout",
            monimeProviderId: null,
            requiresPhoneNumber: false,
            label: "Monime Hosted Checkout",
            subtitle: "Orange Money, AfriMoney, Q Money, SLCB, Rokel & GTBank",
            isSimulated: false,
          },
        ],
      };
    }

    return {
      provider: "dev_simulator" as const,
      isSimulated: true,
      webhookSecretConfigured: hasWebhookSecret,
      displayName: "Development Payment Simulator (No Real Money Transferred)",
      currencyCode: "SLE",
      currencyDisplay: "NLe",
      methods: [
        {
          id: "orange_money",
          channel: "orange_money",
          monimeProviderId: "m17",
          requiresPhoneNumber: true,
          label: "[SIMULATION] Orange Money SL (m17)",
          subtitle: "Dev test mode — validates +232 phone & simulates Monime m17 flow",
          isSimulated: true,
        },
        {
          id: "afrimoney",
          channel: "afrimoney",
          monimeProviderId: "m18",
          requiresPhoneNumber: true,
          label: "[SIMULATION] AfriMoney / Africell SL (m18)",
          subtitle: "Dev test mode — validates +232 phone & simulates Monime m18 flow",
          isSimulated: true,
        },
        {
          id: "q_money",
          channel: "q_money",
          monimeProviderId: "m13",
          requiresPhoneNumber: true,
          label: "[SIMULATION] Q Money SL (m13)",
          subtitle: "Dev test mode — validates +232 phone & simulates Monime m13 flow",
          isSimulated: true,
        },
        {
          id: "monime_checkout",
          channel: "monime_checkout",
          monimeProviderId: null,
          requiresPhoneNumber: false,
          label: "[SIMULATION] Monime Hosted Checkout",
          subtitle: "Dev test mode — clearly labelled simulated checkout",
          isSimulated: true,
        },
      ],
    };
  },
});

/**
 * Step 1-4 of Payment Lifecycle:
 * Enforces rate limit, validates Sierra Leone phone number for Orange Money / Q Money,
 * authoritatively computes payable amount on the backend, enforces idempotency,
 * prevents overpayment & concurrent duplicate payments, and inserts both `payments`
 * and centralized `transactions` ledger entries atomically.
 */
export const preparePayment = internalMutation({
  args: {
    customerProfileId: v.id("profiles"),
    orderId: v.optional(v.id("orders")),
    tableSessionId: v.optional(v.id("table_sessions")),
    requestedPartialAmountMinor: v.optional(v.number()),
    idempotencyKey: v.string(),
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
    customerPhoneNumber: v.optional(v.string()),
    paymentMethodLabel: v.string(),
  },
  handler: async (ctx, args) => {
    // Idempotency check: return existing payment attempt if key already used
    const existingByKey = await ctx.db
      .query("payments")
      .withIndex("by_idempotency_key", (q) =>
        q.eq("idempotencyKey", args.idempotencyKey)
      )
      .unique();
    if (existingByKey) {
      return existingByKey;
    }

    await enforceRateLimit(
      ctx,
      `pay_init:${args.customerProfileId}`,
      12,
      60 * 1000
    );

    const channel =
      args.paymentChannel ??
      (args.provider === "dev_simulator" ? "dev_simulator" : "monime_checkout");
    const monimeProviderId =
      channel === "orange_money"
        ? "m17"
        : channel === "afrimoney"
        ? "m18"
        : channel === "q_money"
        ? "m13"
        : undefined;

    let validatedPhone: string | undefined;
    if (
      channel === "orange_money" ||
      channel === "afrimoney" ||
      channel === "q_money"
    ) {
      if (!args.customerPhoneNumber?.trim()) {
        const providerName =
          channel === "orange_money"
            ? "Orange Money"
            : channel === "afrimoney"
            ? "AfriMoney (Africell Money)"
            : "Q Money";
        throw new ConvexError(
          `VALIDATION_ERROR: Customer mobile number is required for ${providerName}.`
        );
      }
      validatedPhone = normalizeSierraLeonePhone(args.customerPhoneNumber);
    } else if (args.customerPhoneNumber?.trim()) {
      validatedPhone = normalizeSierraLeonePhone(args.customerPhoneNumber);
    }

    let restaurantId: Id<"restaurants">;
    let authoritativeAmountMinor: number;
    let totalBillMinor: number;
    let currencyCode = "SLE";

    if (args.orderId) {
      const order = await ctx.db.get(args.orderId);
      if (!order) throw new ConvexError("NOT_FOUND: Order not found.");
      if (order.customerProfileId !== args.customerProfileId) {
        throw new ConvexError("FORBIDDEN: Cannot pay for another customer's order.");
      }
      if (order.paymentStatus === "paid") {
        throw new ConvexError("ALREADY_PAID: This order has already been paid.");
      }
      if (order.status === "cancelled" || order.status === "rejected") {
        throw new ConvexError("INVALID_STATE: Cannot pay for a cancelled or rejected order.");
      }

      const inFlight = await ctx.db
        .query("payments")
        .withIndex("by_order", (q) => q.eq("orderId", order._id))
        .filter((q) => q.eq(q.field("status"), "processing"))
        .first();
      if (inFlight) {
        const tsNow = Date.now();
        // Cancel stale abandoned processing attempt so the customer can retry or switch payment methods cleanly
        await ctx.db.patch(inFlight._id, {
          status: "cancelled",
          failureReason: "Superseded by customer retry",
          updatedAt: tsNow,
        });
        const oldTxn = await ctx.db
          .query("transactions")
          .withIndex("by_payment", (q) => q.eq("paymentId", inFlight._id))
          .unique();
        if (oldTxn) {
          await ctx.db.patch(oldTxn._id, { status: "cancelled", updatedAt: tsNow });
        }
      }

      restaurantId = order.restaurantId;
      authoritativeAmountMinor = order.totalAmountMinor;
      totalBillMinor = order.totalAmountMinor;
      currencyCode = order.currencyCode;
    } else if (args.tableSessionId) {
      const session = await ctx.db.get(args.tableSessionId);
      if (!session) throw new ConvexError("NOT_FOUND: Table session not found.");
      if (session.status === "closed" || session.status === "cancelled") {
        throw new ConvexError("INVALID_STATE: This table session is closed.");
      }
      if (session.outstandingAmountMinor <= 0) {
        throw new ConvexError("ALREADY_PAID: This table bill has no outstanding balance.");
      }

      const activeTablePayments = await ctx.db
        .query("payments")
        .withIndex("by_table_session", (q) =>
          q.eq("tableSessionId", session._id)
        )
        .filter((q) => q.eq(q.field("status"), "processing"))
        .collect();
      const reservedMinor = activeTablePayments.reduce(
        (sum, p) => sum + p.amountMinor,
        0
      );
      const remainingPayableMinor = session.outstandingAmountMinor - reservedMinor;
      if (remainingPayableMinor <= 0) {
        throw new ConvexError(
          "CONCURRENT_PAYMENT: Another customer is already completing payment for this balance."
        );
      }

      if (args.requestedPartialAmountMinor !== undefined) {
        if (!session.allowsPartialPayment) {
          throw new ConvexError(
            "PARTIAL_PAYMENT_DISABLED: This restaurant requires full payment of the table bill."
          );
        }
        if (
          !Number.isInteger(args.requestedPartialAmountMinor) ||
          args.requestedPartialAmountMinor <= 0
        ) {
          throw new ConvexError("VALIDATION_ERROR: Invalid partial payment amount.");
        }
        if (args.requestedPartialAmountMinor > remainingPayableMinor) {
          throw new ConvexError(
            `OVERPAYMENT_PREVENTED: Maximum payable balance is NLe ${(
              remainingPayableMinor / 100
            ).toFixed(2)}.`
          );
        }
        authoritativeAmountMinor = args.requestedPartialAmountMinor;
      } else {
        authoritativeAmountMinor = remainingPayableMinor;
      }

      restaurantId = session.restaurantId;
      totalBillMinor = session.outstandingAmountMinor;
      currencyCode = session.currencyCode;
    } else {
      throw new ConvexError(
        "VALIDATION_ERROR: Either orderId or tableSessionId is required."
      );
    }

    if (authoritativeAmountMinor <= 0) {
      throw new ConvexError("VALIDATION_ERROR: Payable amount must be greater than zero.");
    }

    const now = Date.now();
    const transactionReference = generateReference("PAY");
    const paymentId = await ctx.db.insert("payments", {
      transactionReference,
      idempotencyKey: args.idempotencyKey,
      customerProfileId: args.customerProfileId,
      restaurantId,
      orderId: args.orderId,
      tableSessionId: args.tableSessionId,
      provider: args.provider,
      paymentChannel: channel,
      monimeProviderId,
      customerPhoneNumber: validatedPhone,
      isSimulated: args.provider === "dev_simulator",
      paymentMethodLabel: args.paymentMethodLabel,
      amountMinor: authoritativeAmountMinor,
      refundedAmountMinor: 0,
      currencyCode,
      status: "pending",
      expiresAt: now + PAYMENT_TIMEOUT_MS,
      createdAt: now,
      updatedAt: now,
    });

    // Centralized Transaction Ledger Record
    await ctx.db.insert("transactions", {
      transactionCode: generateReference("TXN"),
      paymentId,
      paymentReference: transactionReference,
      restaurantId,
      customerProfileId: args.customerProfileId,
      orderId: args.orderId,
      tableSessionId: args.tableSessionId,
      provider: args.provider,
      paymentMethod: channel,
      currencyCode,
      originalAmountMinor: totalBillMinor,
      amountPaidMinor: 0,
      outstandingAmountMinor: totalBillMinor,
      refundedAmountMinor: 0,
      status: "pending",
      webhookVerified: false,
      isSimulated: args.provider === "dev_simulator",
      createdAt: now,
      updatedAt: now,
    });

    if (args.orderId) {
      await ctx.db.patch(args.orderId, {
        paymentStatus: "pending",
        updatedAt: now,
      });
    }

    return (await ctx.db.get(paymentId))!;
  },
});

export const attachProviderSession = internalMutation({
  args: {
    paymentId: v.id("payments"),
    providerSessionId: v.optional(v.string()),
    providerCheckoutUrl: v.optional(v.string()),
    providerPaymentCode: v.optional(v.string()),
    providerUssdCode: v.optional(v.string()),
    status: v.union(v.literal("processing"), v.literal("failed")),
    failureReason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    await ctx.db.patch(args.paymentId, {
      providerSessionId: args.providerSessionId,
      providerCheckoutUrl: args.providerCheckoutUrl,
      providerPaymentCode: args.providerPaymentCode,
      providerUssdCode: args.providerUssdCode,
      status: args.status,
      failureReason: args.failureReason,
      updatedAt: now,
    });

    const txn = await ctx.db
      .query("transactions")
      .withIndex("by_payment", (q) => q.eq("paymentId", args.paymentId))
      .unique();
    if (txn) {
      await ctx.db.patch(txn._id, {
        providerReference: args.providerSessionId ?? args.providerPaymentCode,
        status: args.status,
        updatedAt: now,
      });
    }

    return await ctx.db.get(args.paymentId);
  },
});

/**
 * Backend authoritative settlement mutation (ACID serializable transaction).
 * Called ONLY by verified Monime webhook handler, verified Monime GET status poll,
 * or clearly-labelled dev simulator action.
 * Validates reference, amount, currency, prevents duplicate settlement / overpayment,
 * updates `transactions` ledger, issues immutable receipt, and queues email notifications.
 */
export const finalizeVerifiedPayment = internalMutation({
  args: {
    transactionReference: v.string(),
    providerEventId: v.optional(v.string()),
    expectedAmountMinor: v.number(),
    expectedCurrencyCode: v.string(),
    outcome: v.union(
      v.literal("succeeded"),
      v.literal("failed"),
      v.literal("cancelled"),
      v.literal("expired"),
      v.literal("pending")
    ),
    failureReason: v.optional(v.string()),
    signatureVerified: v.boolean(),
    rawPayloadJson: v.string(),
  },
  handler: async (ctx, args) => {
    const now = Date.now();

    // Deduplicate webhooks by providerEventId
    if (args.providerEventId) {
      const dup = await ctx.db
        .query("payment_events")
        .withIndex("by_provider_event_id", (q) =>
          q.eq("providerEventId", args.providerEventId!)
        )
        .unique();
      if (dup && dup.processed) {
        return { deduplicated: true, paymentId: dup.paymentId };
      }
    }

    const payment = await ctx.db
      .query("payments")
      .withIndex("by_reference", (q) =>
        q.eq("transactionReference", args.transactionReference)
      )
      .unique();

    if (!payment) {
      throw new ConvexError("PAYMENT_NOT_FOUND: Unknown transaction reference.");
    }

    // Strict verification of amount and currency (except expired/cancelled where provider may omit amount)
    if (args.outcome === "succeeded") {
      if (payment.amountMinor !== args.expectedAmountMinor) {
        throw new ConvexError(
          `AMOUNT_MISMATCH: Expected ${payment.amountMinor}, got ${args.expectedAmountMinor}.`
        );
      }
      if (payment.currencyCode !== args.expectedCurrencyCode) {
        throw new ConvexError(
          `CURRENCY_MISMATCH: Expected ${payment.currencyCode}, got ${args.expectedCurrencyCode}.`
        );
      }
    }

    // Idempotent guard if already settled
    if (
      payment.status === "succeeded" ||
      payment.status === "refunded" ||
      payment.status === "partially_refunded"
    ) {
      return { deduplicated: true, paymentId: payment._id };
    }

    const eventId = await ctx.db.insert("payment_events", {
      paymentId: payment._id,
      provider: payment.provider,
      providerEventId:
        args.providerEventId ?? `${payment.transactionReference}_${now}`,
      eventType: `payment.${args.outcome}`,
      signatureVerified: args.signatureVerified,
      payloadJson: args.rawPayloadJson,
      processed: false,
      receivedAt: now,
    });

    const txn = await ctx.db
      .query("transactions")
      .withIndex("by_payment", (q) => q.eq("paymentId", payment._id))
      .unique();

    if (args.outcome === "pending") {
      await ctx.db.patch(payment._id, { status: "processing", updatedAt: now });
      if (txn) {
        await ctx.db.patch(txn._id, { status: "processing", updatedAt: now });
      }
      await ctx.db.patch(eventId, { processed: true });
      return { deduplicated: false, paymentId: payment._id, status: "processing" };
    }

    const customer = await ctx.db.get(payment.customerProfileId);
    const restaurant = payment.restaurantId
      ? await ctx.db.get(payment.restaurantId)
      : null;
    const isRegistrationFee = payment.transactionReference.startsWith("REG-");

    if (
      args.outcome === "failed" ||
      args.outcome === "cancelled" ||
      args.outcome === "expired"
    ) {
      await ctx.db.patch(payment._id, {
        status: args.outcome,
        failureReason: args.failureReason,
        updatedAt: now,
      });
      if (txn) {
        await ctx.db.patch(txn._id, {
          status: args.outcome,
          webhookVerified: args.signatureVerified,
          webhookEventId: args.providerEventId,
          updatedAt: now,
        });
      }
      if (payment.orderId) {
        await ctx.db.patch(payment.orderId, {
          paymentStatus: args.outcome === "failed" ? "failed" : "unpaid",
          updatedAt: now,
        });
      }
      if (args.outcome === "failed" && customer?.email) {
        await ctx.scheduler.runAfter(0, internal.emailOutbox.enqueueEmail, {
          dedupeKey: `pay_fail_${payment.transactionReference}`,
          toEmail: customer.email,
          templateType: "payment_failed",
          subject: `ChopPay Payment Failed — ${payment.transactionReference}`,
          textBody: `Your payment of NLe ${(payment.amountMinor / 100).toFixed(2)} at ${restaurant?.name ?? "ChopPay"} did not complete (${args.failureReason ?? "Provider declined"}). You may retry inside ChopPay.`,
          htmlBody: `<p>Your payment of <strong>NLe ${(payment.amountMinor / 100).toFixed(2)}</strong> at <strong>${restaurant?.name ?? "ChopPay"}</strong> did not complete (${args.failureReason ?? "Provider declined"}).</p>`,
        });
      }
      await ctx.db.patch(eventId, { processed: true });
      return { deduplicated: false, paymentId: payment._id, status: args.outcome };
    }

    // === SUCCEEDED: Atomically settle order or table session, lock escrow, sync ledger & receipt ===
    let itemsSummary: Array<Record<string, unknown>> = [];
    let remainingBalanceMinor = 0;
    let escrowDeliveryCode: string | undefined = undefined;
    let escrowCode: string | undefined = undefined;

    if (payment.orderId) {
      const order = await ctx.db.get(payment.orderId);
      if (order) {
        await ctx.db.patch(order._id, {
          paymentStatus: "paid",
          status: order.status === "pending" ? "confirmed" : order.status,
          updatedAt: now,
        });
        await ctx.db.insert("order_status_history", {
          orderId: order._id,
          fromStatus: order.status,
          toStatus: order.status === "pending" ? "confirmed" : order.status,
          changedByProfileId: payment.customerProfileId,
          note: payment.isSimulated
            ? "Payment verified (Development Simulator) — Funds locked in ChopPay Escrow"
            : `Payment verified via Monime (${payment.paymentChannel ?? "checkout"}) — Funds locked in ChopPay Escrow`,
          createdAt: now,
        });
        const orderItems = await ctx.db
          .query("order_items")
          .withIndex("by_order", (q) => q.eq("orderId", order._id))
          .collect();
        itemsSummary = orderItems.map((i) => ({
          name: i.itemNameSnapshot,
          quantity: i.quantity,
          lineTotalMinor: i.lineTotalMinor,
        }));

        // Lock verified order funds into ChopPay Escrow Vault & generate private 6-digit delivery code
        const escrowRes = (await ctx.runMutation(
          internal.escrow.createEscrowHoldForOrder,
          {
            orderId: order._id,
            paymentId: payment._id,
          }
        )) as {
          escrowCode: string;
          deliveryConfirmationCode: string;
        };
        escrowCode = escrowRes.escrowCode;
        escrowDeliveryCode = escrowRes.deliveryConfirmationCode;
      }
    }

    if (payment.tableSessionId) {
      const session = await ctx.db.get(payment.tableSessionId);
      if (!session) throw new ConvexError("NOT_FOUND: Table session disappeared.");
      if (payment.amountMinor > session.outstandingAmountMinor) {
        throw new ConvexError(
          "OVERPAYMENT_PREVENTED: Concurrent settlement already covered this balance."
        );
      }

      const newPaid = session.paidAmountMinor + payment.amountMinor;
      const newOutstanding = Math.max(0, session.totalAmountMinor - newPaid);
      remainingBalanceMinor = newOutstanding;
      const nextStatus = newOutstanding === 0 ? "paid" : "partially_paid";

      await ctx.db.patch(session._id, {
        paidAmountMinor: newPaid,
        outstandingAmountMinor: newOutstanding,
        status: nextStatus,
        version: session.version + 1,
        updatedAt: now,
      });

      const tableItems = await ctx.db
        .query("table_order_items")
        .withIndex("by_session", (q) => q.eq("tableSessionId", session._id))
        .collect();
      itemsSummary = tableItems.map((i) => ({
        name: i.itemNameSnapshot,
        quantity: i.quantity,
        lineTotalMinor: i.lineTotalMinor,
      }));
    }

    await ctx.db.patch(payment._id, {
      status: "succeeded",
      verifiedAt: now,
      updatedAt: now,
    });

    if (txn) {
      await ctx.db.patch(txn._id, {
        amountPaidMinor: payment.amountMinor,
        outstandingAmountMinor: remainingBalanceMinor,
        status: remainingBalanceMinor > 0 ? "partially_paid" : "succeeded",
        webhookVerified: args.signatureVerified,
        webhookEventId: args.providerEventId,
        completedAt: now,
        updatedAt: now,
      });
    }

    const receiptNumber = generateReference("RCP");
    const receiptId = await ctx.db.insert("receipts", {
      receiptNumber,
      paymentId: payment._id,
      customerProfileId: payment.customerProfileId,
      restaurantId: payment.restaurantId,
      orderId: payment.orderId,
      tableSessionId: payment.tableSessionId,
      restaurantNameSnapshot:
        restaurant?.name ??
        (isRegistrationFee ? "ChopPay Business Registration" : "ChopPay Restaurant"),
      customerNameSnapshot: customer?.fullName ?? "Customer",
      amountPaidMinor: payment.amountMinor,
      currencyCode: payment.currencyCode,
      isSimulated: payment.isSimulated,
      itemsSummaryJson: JSON.stringify(
        isRegistrationFee && itemsSummary.length === 0
          ? [{ name: "ChopPay Business Registration Fee", quantity: 1, lineTotalMinor: payment.amountMinor }]
          : itemsSummary
      ),
      issuedAt: now,
    });

    await ctx.db.insert("notifications", {
      profileId: payment.customerProfileId,
      type: "payment",
      title: payment.isSimulated
        ? "[SIMULATION] Payment Confirmed"
        : isRegistrationFee
          ? "Registration Fee Confirmed"
          : "Payment Confirmed",
      body: isRegistrationFee
        ? `Receipt ${receiptNumber} issued for your ChopPay Business Registration Fee of NLe ${(payment.amountMinor / 100).toFixed(2)}.`
        : `Receipt ${receiptNumber} issued for NLe ${(
            payment.amountMinor / 100
          ).toFixed(2)} at ${restaurant?.name ?? "restaurant"}.`,
      relatedId: receiptId,
      isRead: false,
      createdAt: now,
    });

    // Notify restaurant owner in real time (NEVER include the customer's secret 6-digit code!)
    if (restaurant && !isRegistrationFee) {
      await ctx.db.insert("notifications", {
        profileId: restaurant.ownerProfileId,
        type: "order",
        title: payment.isSimulated
          ? "[SIMULATION] Paid Order Held in Escrow"
          : "Paid Order Held in ChopPay Escrow",
        body: `Verified payment ${payment.transactionReference} of NLe ${(
          payment.amountMinor / 100
        ).toFixed(2)} from ${customer?.fullName ?? "Customer"} is locked in ChopPay Escrow${escrowCode ? ` (${escrowCode})` : ""}. Collect the customer's 6-digit delivery code on handover to release funds.`,
        relatedId: payment.orderId ?? payment.tableSessionId ?? payment._id,
        isRead: false,
        createdAt: now,
      });
    }

    if (customer?.email) {
      const escrowText = escrowDeliveryCode
        ? ` Your private 6-digit ChopPay Escrow Delivery Code is ${escrowDeliveryCode} — share it ONLY when you receive your food.`
        : "";
      const escrowHtml = escrowDeliveryCode
        ? `<p style="padding:12px;background:#EAF6ED;border-radius:8px;"><strong>Secret 6-Digit Delivery Code: ${escrowDeliveryCode}</strong><br/>Your funds are safely held in ChopPay Escrow (${escrowCode}). Share this code ONLY when your food is delivered.</p>`
        : "";
      await ctx.scheduler.runAfter(0, internal.emailOutbox.enqueueEmail, {
        dedupeKey: `receipt_${receiptNumber}`,
        toEmail: customer.email,
        templateType: "payment_receipt",
        subject: `${payment.isSimulated ? "[SIMULATION] " : ""}ChopPay Order Confirmed & Receipt ${receiptNumber}`,
        textBody: `Your ChopPay payment has been verified and your order is confirmed. Receipt ${receiptNumber} for NLe ${(payment.amountMinor / 100).toFixed(2)} at ${restaurant?.name ?? "ChopPay"} (Ref: ${payment.transactionReference}).${escrowText}`,
        htmlBody: `<h2>Order Confirmed & Digital Receipt</h2><p><strong>Receipt:</strong> ${receiptNumber}</p><p><strong>Restaurant:</strong> ${restaurant?.name ?? "ChopPay"}</p><p><strong>Amount Paid:</strong> NLe ${(payment.amountMinor / 100).toFixed(2)}</p><p><strong>Reference:</strong> ${payment.transactionReference}</p>${escrowHtml}${payment.isSimulated ? "<p><em>Development Simulation — No real money transferred.</em></p>" : ""}`,
      });
    }

    await writeAuditLog(ctx, {
      actorProfileId: payment.customerProfileId,
      action: "payment.verified_succeeded",
      entityType: "payments",
      entityId: payment._id,
      metadata: {
        transactionReference: payment.transactionReference,
        receiptNumber,
        amountMinor: payment.amountMinor,
        paymentChannel: payment.paymentChannel,
        isSimulated: payment.isSimulated,
      },
    });

    await ctx.db.patch(eventId, { processed: true });

    return {
      deduplicated: false,
      paymentId: payment._id,
      receiptId,
      receiptNumber,
      status: "succeeded",
    };
  },
});

/**
 * Scheduled job (convex/crons.ts): expires stale pending/processing payments past 30-min timeout.
 */
export const expireStalePayments = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const candidates = [
      ...(await ctx.db
        .query("payments")
        .withIndex("by_status", (q) => q.eq("status", "pending"))
        .take(50)),
      ...(await ctx.db
        .query("payments")
        .withIndex("by_status", (q) => q.eq("status", "processing"))
        .take(50)),
    ];

    let expiredCount = 0;
    for (const p of candidates) {
      const deadline = p.expiresAt ?? p.createdAt + PAYMENT_TIMEOUT_MS;
      if (deadline <= now) {
        await ctx.db.patch(p._id, {
          status: "expired",
          failureReason: "Payment window expired after 30 minutes",
          updatedAt: now,
        });
        const txn = await ctx.db
          .query("transactions")
          .withIndex("by_payment", (q) => q.eq("paymentId", p._id))
          .unique();
        if (txn) {
          await ctx.db.patch(txn._id, { status: "expired", updatedAt: now });
        }
        if (p.orderId) {
          const ord = await ctx.db.get(p.orderId);
          if (ord && ord.paymentStatus === "pending") {
            await ctx.db.patch(ord._id, { paymentStatus: "unpaid", updatedAt: now });
          }
        }
        expiredCount++;
      }
    }
    return { expiredCount };
  },
});

export const getProfileBySubjectInternal = internalQuery({
  args: { authSubject: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("profiles")
      .withIndex("by_auth_subject", (q) => q.eq("authSubject", args.authSubject))
      .unique();
  },
});

export const getPaymentByReferenceInternal = internalQuery({
  args: { transactionReference: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("payments")
      .withIndex("by_reference", (q) =>
        q.eq("transactionReference", args.transactionReference)
      )
      .unique();
  },
});

export const getPaymentByProviderSessionInternal = internalQuery({
  args: { providerSessionId: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("payments")
      .withIndex("by_provider_session", (q) =>
        q.eq("providerSessionId", args.providerSessionId)
      )
      .first();
  },
});

/**
 * Initiates a payment via:
 * 1. Monime Payment Codes API (`/v1/payment-codes`) for Orange Money (`m17`), AfriMoney (`m18`), or Q Money (`m13`)
 * 2. Monime Checkout Sessions API (`/v1/checkout-sessions`) for hosted multi-channel checkout
 * 3. Clearly-labelled Development Payment Simulator when Monime env vars are not configured.
 */
export const initiatePayment = action({
  args: {
    orderId: v.optional(v.id("orders")),
    tableSessionId: v.optional(v.id("table_sessions")),
    requestedPartialAmountMinor: v.optional(v.number()),
    idempotencyKey: v.string(),
    paymentChannel: v.optional(
      v.union(
        v.literal("orange_money"),
        v.literal("afrimoney"),
        v.literal("q_money"),
        v.literal("monime_checkout"),
        v.literal("dev_simulator")
      )
    ),
    customerPhoneNumber: v.optional(v.string()),
    paymentMethodLabel: v.string(),
    successReturnUrl: v.optional(v.string()),
    cancelReturnUrl: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<Record<string, unknown>> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new ConvexError("UNAUTHENTICATED: Please sign in with Google.");
    }
    const profile = await ctx.runQuery(
      internal.payments.getProfileBySubjectInternal,
      { authSubject: identity.subject }
    );
    if (!profile) {
      throw new ConvexError("PROFILE_NOT_FOUND: Complete onboarding first.");
    }

    const monimeToken = getConfiguredEnv(process.env.MONIME_ACCESS_TOKEN);
    const monimeSpaceId = getConfiguredEnv(process.env.MONIME_SPACE_ID);
    const useMonime = Boolean(monimeToken && monimeSpaceId);
    const channel = args.paymentChannel ?? "monime_checkout";

    const payment = await ctx.runMutation(internal.payments.preparePayment, {
      customerProfileId: profile._id,
      orderId: args.orderId,
      tableSessionId: args.tableSessionId,
      requestedPartialAmountMinor: args.requestedPartialAmountMinor,
      idempotencyKey: args.idempotencyKey,
      provider: useMonime ? "monime" : "dev_simulator",
      paymentChannel: channel,
      customerPhoneNumber: args.customerPhoneNumber,
      paymentMethodLabel: useMonime
        ? args.paymentMethodLabel
        : args.paymentMethodLabel.startsWith("[SIMULATION]")
        ? args.paymentMethodLabel
        : `[SIMULATION] ${args.paymentMethodLabel}`,
    });

    if (!useMonime) {
      const simCode =
        channel === "orange_money" ||
        channel === "afrimoney" ||
        channel === "q_money"
          ? `SIM-${payment.transactionReference.slice(-6)}`
          : undefined;
      const updated = await ctx.runMutation(
        internal.payments.attachProviderSession,
        {
          paymentId: payment._id,
          providerSessionId: `sim_${payment.transactionReference}`,
          providerPaymentCode: simCode,
          status: "processing",
        }
      );
      return {
        payment: updated,
        mode: "dev_simulator",
        paymentCode: simCode,
        notice:
          "DEVELOPMENT PAYMENT SIMULATOR: Monime live credentials are not configured. No real money is transferred.",
      };
    }

    // === LIVE MONIME INTEGRATION (docs.monime.io) ===
    // Route A: Orange Money (m17), AfriMoney / Africell (m18), or Q Money (m13) via Monime Payment Codes API
    // If the Monime API token does not yet have `paymentcode.paymentcodes:create` (HTTP 403),
    // automatically fall back to Route B (Monime Hosted Checkout Sessions, which supports Orange Money,
    // AfriMoney, Q Money & Card out of the box).
    let fellBackToHostedCheckout = false;
    if (
      channel === "orange_money" ||
      channel === "afrimoney" ||
      channel === "q_money"
    ) {
      const providerId =
        channel === "orange_money"
          ? "m17"
          : channel === "afrimoney"
          ? "m18"
          : "m13";
      const response = await fetch("https://api.monime.io/v1/payment-codes", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${monimeToken}`,
          "Monime-Space-Id": monimeSpaceId!,
          "Idempotency-Key": args.idempotencyKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: `ChopPay ${payment.transactionReference}`,
          mode: "one_time",
          enable: true,
          amount: {
            currency: payment.currencyCode,
            value: payment.amountMinor,
          },
          duration: "30m",
          ...(payment.customerPhoneNumber
            ? { authorizedPhoneNumber: payment.customerPhoneNumber }
            : { authorizedProviders: [providerId] }),
          reference: payment.transactionReference,
          metadata: {
            transactionReference: payment.transactionReference,
            paymentChannel: channel,
            orderId: args.orderId ?? "",
            tableSessionId: args.tableSessionId ?? "",
          },
        }),
      });

      if (response.ok) {
        const body = (await response.json()) as {
          result?: { id?: string; ussdCode?: string; code?: string };
          id?: string;
          ussdCode?: string;
          code?: string;
        };
        const providerSessionId = body.result?.id ?? body.id;
        const ussdCode = body.result?.ussdCode ?? body.ussdCode;
        const paymentCode = body.result?.code ?? body.code ?? providerSessionId;

        const updated = await ctx.runMutation(
          internal.payments.attachProviderSession,
          {
            paymentId: payment._id,
            providerSessionId,
            providerPaymentCode: paymentCode,
            providerUssdCode: ussdCode,
            status: "processing",
          }
        );

        return {
          payment: updated,
          mode: "monime",
          channel,
          monimeProviderId: providerId,
          paymentCode,
          ussdCode,
        };
      }

      if (response.status === 403) {
        fellBackToHostedCheckout = true;
      } else {
        const errBody = await response.text();
        const detail = extractMonimeErrorMessage(errBody);
        await ctx.runMutation(internal.payments.attachProviderSession, {
          paymentId: payment._id,
          status: "failed",
          failureReason: `Monime Payment Code error (${response.status}): ${detail}`,
        });
        throw new ConvexError(
          `PAYMENT_PROVIDER_ERROR: Could not create Monime ${channel} payment code (${response.status})${detail ? ` — ${detail}` : ""}.`
        );
      }
    }

    // Route B: Monime Hosted Checkout Sessions API (/v1/checkout-sessions)
    const checkoutIdempotencyKey = fellBackToHostedCheckout
      ? `${args.idempotencyKey}-cs`
      : args.idempotencyKey;
    const response = await fetch("https://api.monime.io/v1/checkout-sessions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${monimeToken}`,
        "Monime-Space-Id": monimeSpaceId!,
        "Idempotency-Key": checkoutIdempotencyKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: `ChopPay Payment ${payment.transactionReference}`,
        reference: payment.transactionReference,
        successUrl:
          args.successReturnUrl ??
          `https://lovely-hedgehog-598.convex.site/payments/return?status=success&ref=${encodeURIComponent(payment.transactionReference)}`,
        cancelUrl:
          args.cancelReturnUrl ??
          `https://lovely-hedgehog-598.convex.site/payments/return?status=cancelled&ref=${encodeURIComponent(payment.transactionReference)}`,
        metadata: {
          transactionReference: payment.transactionReference,
          orderId: args.orderId ?? "",
          tableSessionId: args.tableSessionId ?? "",
        },
        lineItems: [
          {
            type: "custom",
            name: `ChopPay ${payment.transactionReference}`,
            quantity: 1,
            price: {
              currency: payment.currencyCode,
              value: payment.amountMinor,
            },
          },
        ],
      }),
    });

    if (!response.ok) {
      const errBody = await response.text();
      const detail = extractMonimeErrorMessage(errBody);
      await ctx.runMutation(internal.payments.attachProviderSession, {
        paymentId: payment._id,
        status: "failed",
        failureReason: `Monime Checkout error (${response.status}): ${detail}`,
      });
      throw new ConvexError(
        `PAYMENT_PROVIDER_ERROR: Could not initiate Monime checkout (${response.status})${detail ? ` — ${detail}` : ""}.`
      );
    }

    const body = (await response.json()) as {
      result?: { id?: string; redirectUrl?: string };
      id?: string;
      redirectUrl?: string;
    };
    const providerSessionId = body.result?.id ?? body.id;
    const providerCheckoutUrl = body.result?.redirectUrl ?? body.redirectUrl;

    const updated = await ctx.runMutation(
      internal.payments.attachProviderSession,
      {
        paymentId: payment._id,
        providerSessionId,
        providerCheckoutUrl,
        status: "processing",
      }
    );

    return {
      payment: updated,
      mode: "monime",
      channel: "monime_checkout",
      checkoutUrl: providerCheckoutUrl,
    };
  },
});

/**
 * Trusted server-side Monime status verification (GET /v1/payment-codes/{id} or /v1/checkout-sessions/{id}).
 * Never trusts client-reported payment success when a customer returns to the app.
 */
export const verifyMonimePaymentStatus = action({
  args: { transactionReference: v.string() },
  handler: async (ctx, args): Promise<Record<string, unknown>> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new ConvexError("UNAUTHENTICATED: Please sign in with Google.");
    }

    const payment = await ctx.runQuery(
      internal.payments.getPaymentByReferenceInternal,
      { transactionReference: args.transactionReference }
    );
    if (!payment) {
      throw new ConvexError("NOT_FOUND: Transaction reference not found.");
    }
    if (payment.isSimulated || payment.provider !== "monime") {
      return {
        status: payment.status,
        isSimulated: true,
        message: "Simulated payments are verified only via development simulator controls.",
      };
    }

    const monimeToken = getConfiguredEnv(process.env.MONIME_ACCESS_TOKEN);
    const monimeSpaceId = getConfiguredEnv(process.env.MONIME_SPACE_ID);
    if (!monimeToken || !monimeSpaceId || !payment.providerSessionId) {
      throw new ConvexError(
        "PROVIDER_UNCONFIGURED: Live Monime credentials or session ID missing."
      );
    }

    const isCheckoutSession =
      Boolean(payment.providerCheckoutUrl) ||
      payment.providerSessionId.startsWith("scs-");
    const isPaymentCode =
      !isCheckoutSession &&
      (payment.paymentChannel === "orange_money" ||
        payment.paymentChannel === "afrimoney" ||
        payment.paymentChannel === "q_money");
    const endpoint = isPaymentCode
      ? `https://api.monime.io/v1/payment-codes/${encodeURIComponent(payment.providerSessionId)}`
      : `https://api.monime.io/v1/checkout-sessions/${encodeURIComponent(payment.providerSessionId)}`;

    const response = await fetch(endpoint, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${monimeToken}`,
        "Monime-Space-Id": monimeSpaceId,
      },
    });
    if (!response.ok) {
      throw new ConvexError(
        `VERIFICATION_FAILED: Monime returned HTTP ${response.status}.`
      );
    }

    const rawText = await response.text();
    const json = JSON.parse(rawText) as {
      result?: Record<string, unknown>;
      status?: string;
    };
    const obj = json.result ?? json;
    const rawStatus = String(obj.status ?? "").toLowerCase();

    let outcome: "succeeded" | "failed" | "cancelled" | "expired" | "pending" = "pending";
    if (
      rawStatus === "completed" ||
      rawStatus === "processed" ||
      rawStatus === "paid" ||
      rawStatus === "succeeded"
    ) {
      outcome = "succeeded";
    } else if (rawStatus === "failed") {
      outcome = "failed";
    } else if (rawStatus === "cancelled" || rawStatus === "canceled") {
      outcome = "cancelled";
    } else if (rawStatus === "expired") {
      outcome = "expired";
    }

    if (outcome !== "pending") {
      // Extract authoritative amount & currency from Monime response when present
      let verifiedAmountMinor = payment.amountMinor;
      let verifiedCurrencyCode = payment.currencyCode;
      const rawAmount = (obj as Record<string, unknown>).amount;
      if (typeof rawAmount === "object" && rawAmount !== null) {
        const a = rawAmount as Record<string, unknown>;
        if (typeof a.value === "number") verifiedAmountMinor = a.value;
        if (typeof a.currency === "string") {
          verifiedCurrencyCode = a.currency.toUpperCase();
        }
      }

      const settlement = await ctx.runMutation(
        internal.payments.finalizeVerifiedPayment,
        {
          transactionReference: payment.transactionReference,
          providerEventId: `poll_${payment.providerSessionId}_${outcome}`,
          expectedAmountMinor: verifiedAmountMinor,
          expectedCurrencyCode: verifiedCurrencyCode,
          outcome,
          signatureVerified: true,
          rawPayloadJson: rawText,
        }
      );
      return { status: outcome, settlement };
    }

    return { status: "processing", providerStatus: rawStatus };
  },
});

/**
 * Authorized Refund Processing (Restaurant Owner with `canViewFinancials` or Admin ONLY).
 * Enforces immutability by recording a `refunds` row AND a `transaction_adjustments` ledger record.
 */
export const issueRefund = mutation({
  args: {
    paymentId: v.id("payments"),
    refundAmountMinor: v.number(),
    reason: v.string(),
  },
  handler: async (ctx, args) => {
    const payment = await ctx.db.get(args.paymentId);
    if (!payment) throw new ConvexError("NOT_FOUND: Payment not found.");
    if (!payment.restaurantId) {
      throw new ConvexError(
        "INVALID_STATE: Platform business registration fees cannot be refunded via restaurant refund endpoint."
      );
    }
    const restaurantId = payment.restaurantId;

    const { profile } = await requireRestaurantPermission(
      ctx,
      restaurantId,
      "canViewFinancials"
    );

    if (
      payment.status !== "succeeded" &&
      payment.status !== "partially_refunded"
    ) {
      throw new ConvexError(
        "INVALID_STATE: Only verified succeeded payments can be refunded."
      );
    }
    if (!Number.isInteger(args.refundAmountMinor) || args.refundAmountMinor <= 0) {
      throw new ConvexError("VALIDATION_ERROR: Refund amount must be a positive integer.");
    }
    if (args.reason.trim().length < 4) {
      throw new ConvexError("VALIDATION_ERROR: Refund reason is required.");
    }

    const alreadyRefunded = payment.refundedAmountMinor ?? 0;
    const maxRefundable = payment.amountMinor - alreadyRefunded;
    if (args.refundAmountMinor > maxRefundable) {
      throw new ConvexError(
        `OVER_REFUND_PREVENTED: Maximum refundable amount is NLe ${(
          maxRefundable / 100
        ).toFixed(2)}.`
      );
    }

    const now = Date.now();
    const newRefundedTotal = alreadyRefunded + args.refundAmountMinor;
    const isFullRefund = newRefundedTotal === payment.amountMinor;
    const nextStatus = isFullRefund ? "refunded" : "partially_refunded";

    const refundId = await ctx.db.insert("refunds", {
      paymentId: payment._id,
      orderId: payment.orderId,
      requestedByProfileId: profile._id,
      amountMinor: args.refundAmountMinor,
      currencyCode: payment.currencyCode,
      reason: args.reason.trim(),
      status: payment.isSimulated ? "succeeded" : "pending",
      createdAt: now,
      updatedAt: now,
    });

    await ctx.db.patch(payment._id, {
      refundedAmountMinor: newRefundedTotal,
      status: nextStatus,
      updatedAt: now,
    });

    if (payment.orderId && isFullRefund) {
      await ctx.db.patch(payment.orderId, {
        paymentStatus: "refunded",
        escrowStatus: "refunded",
        updatedAt: now,
      });
      // Release any active escrow hold cleanly on full refund
      const escrow = await ctx.db
        .query("escrow_holds")
        .withIndex("by_order", (q) => q.eq("orderId", payment.orderId!))
        .unique();
      if (
        escrow &&
        (escrow.status === "held" ||
          escrow.status === "delivery_proof_submitted" ||
          escrow.status === "disputed")
      ) {
        await ctx.db.patch(escrow._id, {
          status: "refunded",
          customerRefundedMinor: args.refundAmountMinor,
          resolutionNotes: `Refunded: ${args.reason.trim()}`,
          updatedAt: now,
        });
        const wallet = await ctx.db
          .query("merchant_wallets")
          .withIndex("by_restaurant", (q) => q.eq("restaurantId", restaurantId))
          .unique();
        if (wallet) {
          await ctx.db.patch(wallet._id, {
            heldEscrowMinor: Math.max(0, wallet.heldEscrowMinor - escrow.merchantNetMinor),
            updatedAt: now,
          });
        }
      }
    }

    const txn = await ctx.db
      .query("transactions")
      .withIndex("by_payment", (q) => q.eq("paymentId", payment._id))
      .unique();
    if (txn) {
      await ctx.db.patch(txn._id, {
        refundedAmountMinor: newRefundedTotal,
        status: nextStatus,
        updatedAt: now,
      });
      await ctx.db.insert("transaction_adjustments", {
        transactionId: txn._id,
        paymentId: payment._id,
        restaurantId,
        actorProfileId: profile._id,
        adjustmentType: isFullRefund ? "refund" : "partial_refund",
        amountMinor: args.refundAmountMinor,
        currencyCode: payment.currencyCode,
        reason: args.reason.trim(),
        createdAt: now,
      });
    }

    const customer = await ctx.db.get(payment.customerProfileId);

    // Real-time in-app refund notification for the customer
    await ctx.db.insert("notifications", {
      profileId: payment.customerProfileId,
      type: "payment",
      title: isFullRefund ? "Full Refund Recorded" : "Partial Refund Recorded",
      body: `A refund of NLe ${(args.refundAmountMinor / 100).toFixed(2)} for reference ${payment.transactionReference} was recorded (${args.reason.trim()}).`,
      relatedId: refundId,
      isRead: false,
      createdAt: now,
    });

    if (customer?.email) {
      await ctx.scheduler.runAfter(0, internal.emailOutbox.enqueueEmail, {
        dedupeKey: `refund_${refundId}`,
        toEmail: customer.email,
        templateType: "refund_notification",
        subject: `ChopPay Refund Recorded — ${payment.transactionReference}`,
        textBody: `A refund of NLe ${(args.refundAmountMinor / 100).toFixed(2)} for reference ${payment.transactionReference} has been recorded (${args.reason.trim()}).`,
        htmlBody: `<p>A refund of <strong>NLe ${(args.refundAmountMinor / 100).toFixed(2)}</strong> for reference <strong>${payment.transactionReference}</strong> has been recorded.</p><p>Reason: ${args.reason.trim()}</p>`,
      });
    }

    // For live Monime MoMo payments, schedule outbound Monime Payout (/v1/payouts) if financial account is configured
    if (!payment.isSimulated && payment.provider === "monime") {
      await ctx.scheduler.runAfter(
        0,
        internal.payments.dispatchMonimeRefundPayout,
        {
          refundId,
          paymentId: payment._id,
          amountMinor: args.refundAmountMinor,
          currencyCode: payment.currencyCode,
          reason: args.reason.trim(),
        }
      );
    }

    await writeAuditLog(ctx, {
      actorProfileId: profile._id,
      action: isFullRefund ? "payment.refunded" : "payment.partially_refunded",
      entityType: "payments",
      entityId: payment._id,
      metadata: {
        refundId,
        refundAmountMinor: args.refundAmountMinor,
        reason: args.reason.trim(),
      },
    });

    return { refundId, status: nextStatus, refundedTotalMinor: newRefundedTotal };
  },
});

export const getPaymentByIdInternal = internalQuery({
  args: { paymentId: v.id("payments") },
  handler: async (ctx, args) => {
    return await ctx.db.get(args.paymentId);
  },
});

export const markRefundPayoutResult = internalMutation({
  args: {
    refundId: v.id("refunds"),
    status: v.union(v.literal("pending"), v.literal("succeeded"), v.literal("failed")),
    providerRefundId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.refundId, {
      status: args.status,
      providerRefundId: args.providerRefundId,
      updatedAt: Date.now(),
    });
  },
});

/**
 * Outbound Monime Payouts API (/v1/payouts) refund disbursement for live MoMo refunds.
 * Per docs.monime.io, outbound refunds back to Orange Money (m17) or Q Money (m13) use POST /v1/payouts.
 * If MONIME_FINANCIAL_ACCOUNT_ID or customer wallet details are unavailable, keeps status="pending"
 * for manual merchant payout reconciliation (never fabricates payout completion).
 */
export const dispatchMonimeRefundPayout = internalAction({
  args: {
    refundId: v.id("refunds"),
    paymentId: v.id("payments"),
    amountMinor: v.number(),
    currencyCode: v.string(),
    reason: v.string(),
  },
  handler: async (
    ctx,
    args
  ): Promise<{
    dispatched: boolean;
    status: string;
    payoutId?: string;
    message: string;
  }> => {
    const monimeToken = getConfiguredEnv(process.env.MONIME_ACCESS_TOKEN);
    const monimeSpaceId = getConfiguredEnv(process.env.MONIME_SPACE_ID);
    const financialAccountId = getConfiguredEnv(
      process.env.MONIME_FINANCIAL_ACCOUNT_ID
    );
    if (!monimeToken || !monimeSpaceId) {
      return {
        dispatched: false,
        status: "pending",
        message: "Monime API credentials are not configured.",
      };
    }
    if (!financialAccountId) {
      return {
        dispatched: false,
        status: "pending",
        message:
          "Ledger marked refunded, but automatic Monime payout requires MONIME_FINANCIAL_ACCOUNT_ID to be set on Convex Cloud (and payout.payouts:create enabled on your Monime API token).",
      };
    }

    const payment = (await ctx.runQuery(internal.payments.getPaymentByIdInternal, {
      paymentId: args.paymentId,
    })) as {
      _id: Id<"payments">;
      transactionReference: string;
      customerPhoneNumber?: string;
      monimeProviderId?: string;
      paymentChannel?: string;
    } | null;
    if (!payment || !payment.customerPhoneNumber) {
      return {
        dispatched: false,
        status: "pending",
        message:
          "Customer mobile money phone number is missing on this payment; disburse manually from Monime Dashboard.",
      };
    }

    const providerId =
      payment.monimeProviderId ??
      (payment.paymentChannel === "afrimoney"
        ? "m18"
        : payment.paymentChannel === "q_money"
          ? "m13"
          : "m17");
    const normalizedPhone = normalizeSierraLeonePhone(payment.customerPhoneNumber);

    const response = await fetch("https://api.monime.io/v1/payouts", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${monimeToken}`,
        "Monime-Space-Id": monimeSpaceId,
        "Idempotency-Key": `refund_${args.refundId}_${Date.now()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        amount: {
          currency: args.currencyCode,
          value: args.amountMinor,
        },
        source: {
          financialAccountId,
        },
        destination: {
          type: "momo",
          providerId,
          phoneNumber: normalizedPhone,
        },
        metadata: {
          refundId: args.refundId,
          transactionReference: payment.transactionReference,
          reason: args.reason,
        },
      }),
    });

    if (!response.ok) {
      const detail = extractMonimeErrorMessage(await response.text());
      await ctx.runMutation(internal.payments.markRefundPayoutResult, {
        refundId: args.refundId,
        status: "failed",
      });
      return {
        dispatched: false,
        status: "failed",
        message: `Monime Payout API returned HTTP ${response.status}${detail ? ` — ${detail}` : ""}.`,
      };
    }

    const body = (await response.json()) as {
      result?: { id?: string; status?: string };
      id?: string;
    };
    const payoutId = body.result?.id ?? body.id;
    const rawStatus = String(body.result?.status ?? "pending").toLowerCase();
    const mappedStatus =
      rawStatus === "completed" || rawStatus === "succeeded"
        ? "succeeded"
        : rawStatus === "failed"
        ? "failed"
        : "pending";

    await ctx.runMutation(internal.payments.markRefundPayoutResult, {
      refundId: args.refundId,
      status: mappedStatus,
      providerRefundId: payoutId,
    });
    return {
      dispatched: true,
      status: mappedStatus,
      payoutId,
      message: `Monime Payout ${payoutId ?? ""} dispatched to ${normalizedPhone} (${mappedStatus}).`,
    };
  },
});

/**
 * Development-only simulator callback trigger.
 * STRICTLY refuses to operate on live Monime payments.
 */
export const completeSimulatedPayment = mutation({
  args: {
    transactionReference: v.string(),
    simulatedOutcome: v.union(
      v.literal("succeeded"),
      v.literal("failed"),
      v.literal("cancelled"),
      v.literal("expired"),
      v.literal("pending")
    ),
  },
  handler: async (ctx, args): Promise<Record<string, unknown>> => {
    const profile = await requireProfile(ctx);
    const payment = await ctx.db
      .query("payments")
      .withIndex("by_reference", (q) =>
        q.eq("transactionReference", args.transactionReference)
      )
      .unique();

    if (!payment || payment.customerProfileId !== profile._id) {
      throw new ConvexError("FORBIDDEN: Payment not found.");
    }
    if (!payment.isSimulated || payment.provider !== "dev_simulator") {
      throw new ConvexError(
        "FORBIDDEN: Simulated completion is disabled for live Monime payments."
      );
    }

    return await ctx.runMutation(internal.payments.finalizeVerifiedPayment, {
      transactionReference: payment.transactionReference,
      providerEventId: `sim_evt_${payment.transactionReference}_${args.simulatedOutcome}_${Date.now()}`,
      expectedAmountMinor: payment.amountMinor,
      expectedCurrencyCode: payment.currencyCode,
      outcome: args.simulatedOutcome,
      failureReason:
        args.simulatedOutcome === "failed"
          ? "Simulated insufficient balance / provider declined"
          : args.simulatedOutcome === "cancelled"
          ? "Simulated customer cancellation"
          : args.simulatedOutcome === "expired"
          ? "Simulated 30-minute payment code expiration"
          : undefined,
      signatureVerified: true,
      rawPayloadJson: JSON.stringify({
        simulated: true,
        outcome: args.simulatedOutcome,
        transactionReference: payment.transactionReference,
      }),
    });
  },
});

export const listCustomerPaymentsAndReceipts = query({
  args: {},
  handler: async (ctx) => {
    const profile = await requireProfile(ctx);
    const payments = await ctx.db
      .query("payments")
      .withIndex("by_customer", (q) => q.eq("customerProfileId", profile._id))
      .order("desc")
      .take(50);
    const receipts = await ctx.db
      .query("receipts")
      .withIndex("by_customer", (q) => q.eq("customerProfileId", profile._id))
      .order("desc")
      .take(50);

    return { payments, receipts };
  },
});

export const listRestaurantTransactions = query({
  args: { restaurantId: v.id("restaurants") },
  handler: async (ctx, args) => {
    await requireRestaurantPermission(ctx, args.restaurantId, "canViewFinancials");
    const payments = await ctx.db
      .query("payments")
      .withIndex("by_restaurant", (q) => q.eq("restaurantId", args.restaurantId))
      .order("desc")
      .take(100);

    return await Promise.all(
      payments.map(async (p) => {
        const customer = await ctx.db.get(p.customerProfileId);
        return {
          ...p,
          customerName: customer?.fullName ?? "Customer",
        };
      })
    );
  },
});


/**
 * Returns the live admin-configured Business Registration Fee (configurable
 * in the Finance & Treasury or Super Admin Web Dashboard).
 */
export const getBusinessRegistrationFee = query({
  args: {},
  handler: async (ctx) => {
    const row = await ctx.db
      .query("platform_settings")
      .withIndex("by_key", (q) => q.eq("key", "finance_config"))
      .unique();
    const feeMinor = row?.businessRegistrationFeeMinor ?? 0;
    return {
      businessRegistrationFeeMinor: feeMinor,
      formattedFee: `NLe ${(feeMinor / 100).toFixed(2)}`,
      currencyCode: row?.currencyCode ?? "SLE",
      platformServiceFeeBps: row?.platformServiceFeeBps ?? 150,
      isFree: feeMinor <= 0,
    };
  },
});

export const getBusinessRegistrationFeeInternal = internalQuery({
  args: {},
  handler: async (ctx) => {
    const row = await ctx.db
      .query("platform_settings")
      .withIndex("by_key", (q) => q.eq("key", "finance_config"))
      .unique();
    return {
      businessRegistrationFeeMinor: row?.businessRegistrationFeeMinor ?? 0,
      currencyCode: row?.currencyCode ?? "SLE",
    };
  },
});

/**
 * Initiates a Mobile Money (Orange Money m17, AfriMoney m18, Q Money m13) or
 * Monime Hosted Checkout payment for the dynamic Business Registration Fee set
 * by Finance / Super Admin.
 */
export const initiateBusinessRegistrationPayment = action({
  args: {
    businessName: v.string(),
    paymentChannel: v.union(
      v.literal("orange_money"),
      v.literal("afrimoney"),
      v.literal("q_money"),
      v.literal("monime_checkout")
    ),
    customerPhoneNumber: v.optional(v.string()),
    idempotencyKey: v.string(),
  },
  handler: async (ctx, args): Promise<Record<string, unknown>> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new ConvexError("UNAUTHENTICATED: Please sign in with Google.");
    }
    const profile = await ctx.runQuery(
      internal.payments.getProfileBySubjectInternal,
      { authSubject: identity.subject }
    );
    if (!profile) {
      throw new ConvexError("PROFILE_NOT_FOUND: Complete onboarding first.");
    }

    const cfg = (await ctx.runQuery(
      internal.payments.getBusinessRegistrationFeeInternal,
      {}
    )) as { businessRegistrationFeeMinor: number; currencyCode: string };

    if (cfg.businessRegistrationFeeMinor <= 0) {
      return {
        freeRegistration: true,
        amountMinor: 0,
        message: "Business registration is currently free on ChopPay.",
      };
    }

    const monimeToken = getConfiguredEnv(process.env.MONIME_ACCESS_TOKEN);
    const monimeSpaceId = getConfiguredEnv(process.env.MONIME_SPACE_ID);
    const ref = `REG-${Date.now().toString(36).toUpperCase()}`;

    if (!monimeToken || !monimeSpaceId) {
      const simCode = `SIM-${ref.slice(-6)}`;
      await ctx.runMutation(
        internal.payments.recordBusinessRegistrationPaymentInternal,
        {
          transactionReference: ref,
          idempotencyKey: args.idempotencyKey,
          customerProfileId: profile._id,
          businessName: args.businessName.trim(),
          provider: "dev_simulator",
          paymentChannel: "dev_simulator",
          amountMinor: cfg.businessRegistrationFeeMinor,
          currencyCode: cfg.currencyCode,
          providerPaymentCode: simCode,
          status: "succeeded",
        }
      );
      return {
        mode: "dev_simulator",
        transactionReference: ref,
        amountMinor: cfg.businessRegistrationFeeMinor,
        currencyCode: cfg.currencyCode,
        paymentCode: simCode,
      };
    }

    let fellBackToHostedCheckout = false;
    if (args.paymentChannel !== "monime_checkout") {
      const providerId =
        args.paymentChannel === "orange_money"
          ? "m17"
          : args.paymentChannel === "afrimoney"
            ? "m18"
            : "m13";
      const cleanPhone = args.customerPhoneNumber
        ? normalizeSierraLeonePhone(args.customerPhoneNumber)
        : undefined;
      const resp = await fetch("https://api.monime.io/v1/payment-codes", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${monimeToken}`,
          "Monime-Space-Id": monimeSpaceId,
          "Idempotency-Key": args.idempotencyKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: `ChopPay Business Registration — ${args.businessName.trim().slice(0, 40)}`,
          mode: "one_time",
          enable: true,
          amount: {
            currency: cfg.currencyCode,
            value: cfg.businessRegistrationFeeMinor,
          },
          duration: "30m",
          ...(cleanPhone
            ? { authorizedPhoneNumber: cleanPhone }
            : { authorizedProviders: [providerId] }),
          reference: ref,
          metadata: {
            transactionReference: ref,
            paymentPurpose: "business_registration",
            businessName: args.businessName.trim(),
            profileId: String(profile._id),
          },
        }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as {
          result?: { id?: string; ussdCode?: string; code?: string };
          id?: string;
          ussdCode?: string;
          code?: string;
        };
        const providerSessionId = data.result?.id ?? data.id;
        const paymentCode =
          data.result?.code ?? data.code ?? providerSessionId;
        const ussdCode = data.result?.ussdCode ?? data.ussdCode;

        await ctx.runMutation(
          internal.payments.recordBusinessRegistrationPaymentInternal,
          {
            transactionReference: ref,
            idempotencyKey: args.idempotencyKey,
            customerProfileId: profile._id,
            businessName: args.businessName.trim(),
            provider: "monime",
            paymentChannel: args.paymentChannel,
            monimeProviderId: providerId,
            customerPhoneNumber: cleanPhone,
            amountMinor: cfg.businessRegistrationFeeMinor,
            currencyCode: cfg.currencyCode,
            providerSessionId,
            providerPaymentCode: paymentCode,
            providerUssdCode: ussdCode,
            status: "processing",
          }
        );

        return {
          mode: "monime",
          transactionReference: ref,
          amountMinor: cfg.businessRegistrationFeeMinor,
          currencyCode: cfg.currencyCode,
          channel: args.paymentChannel,
          monimeProviderId: providerId,
          paymentCode,
          ussdCode,
        };
      }
      if (resp.status === 403) {
        // Token lacks `paymentcode.paymentcodes:create` — fall back cleanly
        // to Monime Hosted Checkout (which accepts Orange Money, AfriMoney,
        // Q Money & Card directly).
        fellBackToHostedCheckout = true;
      } else {
        const detail = extractMonimeErrorMessage(await resp.text());
        throw new ConvexError(
          `PAYMENT_PROVIDER_ERROR: Monime could not create ${args.paymentChannel} registration payment (${resp.status})${detail ? ` — ${detail}` : ""}.`
        );
      }
    }

    // Hosted Monime Checkout (direct or automatic fallback when Payment Codes permission is 403)
    const returnUrl =
      getConfiguredEnv(process.env.MONIME_CHECKOUT_RETURN_URL) ??
      "https://lovely-hedgehog-598.convex.site/payments/return";
    const checkoutIdempotencyKey = fellBackToHostedCheckout
      ? `${args.idempotencyKey}-cs`
      : args.idempotencyKey;
    const resp = await fetch("https://api.monime.io/v1/checkout-sessions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${monimeToken}`,
        "Monime-Space-Id": monimeSpaceId,
        "Idempotency-Key": checkoutIdempotencyKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: `ChopPay Business Registration — ${args.businessName.trim().slice(0, 40)}`,
        reference: ref,
        successUrl: `${returnUrl}?status=submitted&ref=${encodeURIComponent(ref)}`,
        cancelUrl: `${returnUrl}?status=cancelled&ref=${encodeURIComponent(ref)}`,
        lineItems: [
          {
            type: "custom",
            name: "ChopPay Business Registration Fee",
            quantity: 1,
            price: {
              currency: cfg.currencyCode,
              value: cfg.businessRegistrationFeeMinor,
            },
          },
        ],
        metadata: {
          transactionReference: ref,
          paymentPurpose: "business_registration",
          businessName: args.businessName.trim(),
          profileId: String(profile._id),
          requestedChannel: args.paymentChannel,
        },
      }),
    });
    if (!resp.ok) {
      const detail = extractMonimeErrorMessage(await resp.text());
      throw new ConvexError(
        `PAYMENT_PROVIDER_ERROR: Monime could not create checkout session (${resp.status})${detail ? ` — ${detail}` : ""}.`
      );
    }
    const data = (await resp.json()) as {
      result?: { id?: string; redirectUrl?: string };
      id?: string;
      redirectUrl?: string;
    };
    const providerSessionId = data.result?.id ?? data.id;
    const checkoutUrl = data.result?.redirectUrl ?? data.redirectUrl;

    await ctx.runMutation(
      internal.payments.recordBusinessRegistrationPaymentInternal,
      {
        transactionReference: ref,
        idempotencyKey: args.idempotencyKey,
        customerProfileId: profile._id,
        businessName: args.businessName.trim(),
        provider: "monime",
        paymentChannel:
          args.paymentChannel === "monime_checkout"
            ? "monime_checkout"
            : args.paymentChannel,
        amountMinor: cfg.businessRegistrationFeeMinor,
        currencyCode: cfg.currencyCode,
        providerSessionId,
        providerCheckoutUrl: checkoutUrl,
        status: "processing",
      }
    );

    return {
      mode: "monime",
      transactionReference: ref,
      amountMinor: cfg.businessRegistrationFeeMinor,
      currencyCode: cfg.currencyCode,
      channel: "monime_checkout",
      requestedChannel: args.paymentChannel,
      checkoutUrl,
    };
  },
});

/**
 * Persists a business registration fee payment into `payments` and `transactions`
 * so Monime webhooks, server verification, and Finance & Treasury dashboards
 * track every registration payment end-to-end.
 */
export const recordBusinessRegistrationPaymentInternal = internalMutation({
  args: {
    transactionReference: v.string(),
    idempotencyKey: v.string(),
    customerProfileId: v.id("profiles"),
    businessName: v.string(),
    provider: v.union(v.literal("monime"), v.literal("dev_simulator")),
    paymentChannel: v.union(
      v.literal("orange_money"),
      v.literal("afrimoney"),
      v.literal("q_money"),
      v.literal("monime_checkout"),
      v.literal("dev_simulator")
    ),
    monimeProviderId: v.optional(v.string()),
    customerPhoneNumber: v.optional(v.string()),
    amountMinor: v.number(),
    currencyCode: v.string(),
    providerSessionId: v.optional(v.string()),
    providerCheckoutUrl: v.optional(v.string()),
    providerPaymentCode: v.optional(v.string()),
    providerUssdCode: v.optional(v.string()),
    status: v.union(v.literal("processing"), v.literal("succeeded")),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("payments")
      .withIndex("by_reference", (q) =>
        q.eq("transactionReference", args.transactionReference)
      )
      .unique();
    if (existing) return existing._id;

    const now = Date.now();
    const isSimulated = args.provider === "dev_simulator";
    const paymentId = await ctx.db.insert("payments", {
      transactionReference: args.transactionReference,
      idempotencyKey: args.idempotencyKey,
      customerProfileId: args.customerProfileId,
      restaurantId: undefined,
      provider: args.provider,
      paymentChannel: args.paymentChannel,
      monimeProviderId: args.monimeProviderId,
      customerPhoneNumber: args.customerPhoneNumber,
      isSimulated,
      paymentMethodLabel: `Business Registration — ${args.businessName.slice(0, 40)}`,
      providerSessionId: args.providerSessionId,
      providerCheckoutUrl: args.providerCheckoutUrl,
      providerPaymentCode: args.providerPaymentCode,
      providerUssdCode: args.providerUssdCode,
      amountMinor: args.amountMinor,
      currencyCode: args.currencyCode,
      status: args.status,
      expiresAt: now + PAYMENT_TIMEOUT_MS,
      verifiedAt: args.status === "succeeded" ? now : undefined,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.db.insert("transactions", {
      transactionCode: generateReference("TXN"),
      paymentId,
      paymentReference: args.transactionReference,
      restaurantId: undefined,
      customerProfileId: args.customerProfileId,
      provider: args.provider,
      paymentMethod: args.paymentChannel,
      currencyCode: args.currencyCode,
      originalAmountMinor: args.amountMinor,
      amountPaidMinor: args.status === "succeeded" ? args.amountMinor : 0,
      outstandingAmountMinor: args.status === "succeeded" ? 0 : args.amountMinor,
      refundedAmountMinor: 0,
      status: args.status,
      providerReference: args.providerSessionId,
      webhookVerified: args.status === "succeeded",
      isSimulated,
      createdAt: now,
      completedAt: args.status === "succeeded" ? now : undefined,
      updatedAt: now,
    });

    return paymentId;
  },
});

/**
 * Verifies a pending registration payment directly against Monime's API
 * (scheduled automatically when a merchant completes onboarding after returning
 * from Monime Hosted Checkout).
 */
export const verifyRegistrationPaymentByRefInternal = internalAction({
  args: { transactionReference: v.string() },
  handler: async (ctx, args): Promise<Record<string, unknown>> => {
    const payment = (await ctx.runQuery(
      internal.payments.getPaymentByReferenceInternal,
      { transactionReference: args.transactionReference }
    )) as {
      _id: Id<"payments">;
      transactionReference: string;
      status: string;
      isSimulated: boolean;
      providerSessionId?: string;
      providerCheckoutUrl?: string;
      amountMinor: number;
      currencyCode: string;
    } | null;
    if (!payment || payment.status === "succeeded" || payment.isSimulated) {
      return { skipped: true };
    }
    const monimeToken = getConfiguredEnv(process.env.MONIME_ACCESS_TOKEN);
    const monimeSpaceId = getConfiguredEnv(process.env.MONIME_SPACE_ID);
    if (!monimeToken || !monimeSpaceId || !payment.providerSessionId) {
      return { skipped: true };
    }

    const isCheckoutSession =
      Boolean(payment.providerCheckoutUrl) ||
      payment.providerSessionId.startsWith("scs-");
    const endpoint = isCheckoutSession
      ? `https://api.monime.io/v1/checkout-sessions/${encodeURIComponent(payment.providerSessionId)}`
      : `https://api.monime.io/v1/payment-codes/${encodeURIComponent(payment.providerSessionId)}`;

    const resp = await fetch(endpoint, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${monimeToken}`,
        "Monime-Space-Id": monimeSpaceId,
      },
    });
    if (!resp.ok) return { checked: false, status: resp.status };

    const rawText = await resp.text();
    const json = JSON.parse(rawText) as {
      result?: Record<string, unknown>;
      status?: string;
    };
    const obj = json.result ?? json;
    const rawStatus = String(obj.status ?? "").toLowerCase();
    if (
      rawStatus === "completed" ||
      rawStatus === "processed" ||
      rawStatus === "paid" ||
      rawStatus === "succeeded"
    ) {
      await ctx.runMutation(internal.payments.finalizeVerifiedPayment, {
        transactionReference: payment.transactionReference,
        providerEventId: `reg_poll_${payment.providerSessionId}_${rawStatus}`,
        expectedAmountMinor: payment.amountMinor,
        expectedCurrencyCode: payment.currencyCode,
        outcome: "succeeded",
        signatureVerified: true,
        rawPayloadJson: rawText,
      });
      return { checked: true, settled: true };
    }
    return { checked: true, settled: false, rawStatus };
  },
});

/**
 * Reconciles an already-paid business registration fee from a restaurant record
 * into `payments` and `transactions` (idempotent by `transactionReference`).
 */
export const reconcileExistingRegistrationPaymentInternal = internalMutation({
  args: {
    restaurantId: v.id("restaurants"),
    amountMinor: v.number(),
    paymentChannel: v.optional(
      v.union(
        v.literal("orange_money"),
        v.literal("afrimoney"),
        v.literal("q_money"),
        v.literal("monime_checkout")
      )
    ),
  },
  handler: async (ctx, args) => {
    const rest = await ctx.db.get(args.restaurantId);
    if (!rest || !rest.registrationPaymentReference) {
      throw new ConvexError("Restaurant or registration payment reference not found.");
    }
    const ref = rest.registrationPaymentReference.trim();
    const existing = await ctx.db
      .query("payments")
      .withIndex("by_reference", (q) => q.eq("transactionReference", ref))
      .unique();
    if (existing) {
      return { alreadyRecorded: true, paymentId: existing._id, ref };
    }

    const ts = rest.createdAt ?? Date.now();
    const channel = args.paymentChannel ?? "orange_money";
    const paymentId = await ctx.db.insert("payments", {
      transactionReference: ref,
      idempotencyKey: `reconcile-${ref}`,
      customerProfileId: rest.ownerProfileId,
      restaurantId: rest._id,
      provider: "monime",
      paymentChannel: channel,
      monimeProviderId:
        channel === "orange_money"
          ? "m17"
          : channel === "afrimoney"
            ? "m18"
            : channel === "q_money"
              ? "m13"
              : undefined,
      customerPhoneNumber: rest.phone,
      isSimulated: false,
      paymentMethodLabel: `Business Registration — ${rest.name}`,
      amountMinor: args.amountMinor,
      currencyCode: rest.currencyCode || "SLE",
      status: "succeeded",
      verifiedAt: ts,
      createdAt: ts,
      updatedAt: Date.now(),
    });

    await ctx.db.insert("transactions", {
      transactionCode: generateReference("TXN"),
      paymentId,
      paymentReference: ref,
      restaurantId: rest._id,
      customerProfileId: rest.ownerProfileId,
      provider: "monime",
      paymentMethod: channel,
      currencyCode: rest.currencyCode || "SLE",
      originalAmountMinor: args.amountMinor,
      amountPaidMinor: args.amountMinor,
      outstandingAmountMinor: 0,
      refundedAmountMinor: 0,
      status: "succeeded",
      webhookVerified: true,
      isSimulated: false,
      createdAt: ts,
      completedAt: ts,
      updatedAt: Date.now(),
    });

    return {
      reconciled: true,
      paymentId,
      ref,
      restaurantName: rest.name,
      amountMinor: args.amountMinor,
    };
  },
});

export const checkMonimePayoutStatusInternal = internalAction({
  args: { payoutId: v.string() },
  handler: async (_ctx, args): Promise<Record<string, unknown>> => {
    const monimeToken = getConfiguredEnv(process.env.MONIME_ACCESS_TOKEN);
    const monimeSpaceId = getConfiguredEnv(process.env.MONIME_SPACE_ID);
    const financialAccountId = getConfiguredEnv(
      process.env.MONIME_FINANCIAL_ACCOUNT_ID
    );
    if (!monimeToken || !monimeSpaceId) {
      return { error: "Missing Monime credentials" };
    }
    const headers = {
      Authorization: `Bearer ${monimeToken}`,
      "Monime-Space-Id": monimeSpaceId,
    };
    const [pResp, faResp] = await Promise.all([
      fetch(
        `https://api.monime.io/v1/payouts/${encodeURIComponent(args.payoutId)}`,
        { method: "GET", headers }
      ),
      financialAccountId
        ? fetch(
            `https://api.monime.io/v1/financial-accounts/${encodeURIComponent(financialAccountId)}`,
            { method: "GET", headers }
          )
        : Promise.resolve(null),
    ]);
    const payoutBody = await pResp.text();
    const accountBody = faResp ? await faResp.text() : null;
    return {
      payoutHttpStatus: pResp.status,
      payout: payoutBody.slice(0, 1000),
      accountHttpStatus: faResp?.status ?? null,
      account: accountBody ? accountBody.slice(0, 600) : null,
    };
  },
});

export const restoreFailedRefundPaymentInternal = internalMutation({
  args: { paymentId: v.id("payments") },
  handler: async (ctx, args) => {
    const payment = await ctx.db.get(args.paymentId);
    if (!payment) throw new ConvexError("Payment not found.");
    const now = Date.now();
    await ctx.db.patch(payment._id, {
      status: "succeeded",
      refundedAmountMinor: 0,
      updatedAt: now,
    });
    const txn = await ctx.db
      .query("transactions")
      .withIndex("by_payment", (q) => q.eq("paymentId", payment._id))
      .unique();
    if (txn) {
      await ctx.db.patch(txn._id, {
        status: "succeeded",
        refundedAmountMinor: 0,
        updatedAt: now,
      });
    }
    const refunds = await ctx.db
      .query("refunds")
      .withIndex("by_payment", (q) => q.eq("paymentId", payment._id))
      .collect();
    for (const r of refunds) {
      if (!r.providerRefundId || r.status === "failed") {
        await ctx.db.delete(r._id);
      }
    }
    return {
      restored: true,
      transactionReference: payment.transactionReference,
      amountMinor: payment.amountMinor,
      status: "succeeded",
    };
  },
});
