import { ConvexError, v } from "convex/values";
import { action, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import {
  generateReference,
  requireProfile,
  requireRestaurantPermission,
  writeAuditLog,
} from "./lib/auth";
import { Id } from "./_generated/dataModel";

/**
 * Returns the configured payment provider mode so the UI never displays
 * unsupported methods and always clearly labels development simulation mode.
 */
export const getPaymentProviderConfig = query({
  args: {},
  handler: async () => {
    const hasMonime = Boolean(
      process.env.MONIME_ACCESS_TOKEN && process.env.MONIME_SPACE_ID
    );

    if (hasMonime) {
      return {
        provider: "monime" as const,
        isSimulated: false,
        displayName: "Monime (Orange Money, AfriMoney, QMoney & SL Banks)",
        currencyCode: "SLE",
        currencyDisplay: "NLe",
        methods: [
          {
            id: "monime_checkout",
            label: "Monime Hosted Checkout",
            subtitle: "Orange Money, AfriMoney, QMoney, SLCB, Rokel, GTBank",
            isSimulated: false,
          },
        ],
      };
    }

    return {
      provider: "dev_simulator" as const,
      isSimulated: true,
      displayName: "Development Payment Simulator (No Real Money Transferred)",
      currencyCode: "SLE",
      currencyDisplay: "NLe",
      methods: [
        {
          id: "dev_sim_orange_money",
          label: "[SIMULATION] Orange Money SL",
          subtitle: "Development test mode — clearly labelled simulated payment",
          isSimulated: true,
        },
        {
          id: "dev_sim_afrimoney",
          label: "[SIMULATION] AfriMoney SL",
          subtitle: "Development test mode — clearly labelled simulated payment",
          isSimulated: true,
        },
      ],
    };
  },
});

/**
 * Step 1-4 of Payment Lifecycle:
 * Authoritatively computes the payable amount on the backend, enforces idempotency,
 * prevents overpayment and concurrent duplicate payments, and creates a pending payment record.
 */
export const preparePayment = internalMutation({
  args: {
    customerProfileId: v.id("profiles"),
    orderId: v.optional(v.id("orders")),
    tableSessionId: v.optional(v.id("table_sessions")),
    requestedPartialAmountMinor: v.optional(v.number()),
    idempotencyKey: v.string(),
    provider: v.union(v.literal("monime"), v.literal("dev_simulator")),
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

    let restaurantId: Id<"restaurants">;
    let authoritativeAmountMinor: number;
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

      // Check for active in-flight payment to prevent accidental double-charge
      const inFlight = await ctx.db
        .query("payments")
        .withIndex("by_order", (q) => q.eq("orderId", order._id))
        .filter((q) => q.eq(q.field("status"), "processing"))
        .first();
      if (inFlight) {
        throw new ConvexError(
          "PAYMENT_IN_PROGRESS: A payment is already processing for this order."
        );
      }

      restaurantId = order.restaurantId;
      authoritativeAmountMinor = order.totalAmountMinor;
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

      // Concurrency check: sum of currently processing payments must not exceed outstanding balance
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
      isSimulated: args.provider === "dev_simulator",
      paymentMethodLabel: args.paymentMethodLabel,
      amountMinor: authoritativeAmountMinor,
      currencyCode,
      status: "pending",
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
    status: v.union(v.literal("processing"), v.literal("failed")),
    failureReason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.paymentId, {
      providerSessionId: args.providerSessionId,
      providerCheckoutUrl: args.providerCheckoutUrl,
      status: args.status,
      failureReason: args.failureReason,
      updatedAt: Date.now(),
    });
    return await ctx.db.get(args.paymentId);
  },
});

/**
 * Backend authoritative settlement mutation (ACID serializable transaction).
 * Called ONLY by verified webhook handler or clearly-labelled dev simulator action.
 * Validates reference, amount, currency, and prevents duplicate settlement / overpayment.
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

    // Strict verification of amount and currency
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

    // Idempotent guard if already settled
    if (payment.status === "succeeded") {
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

    if (args.outcome === "pending") {
      await ctx.db.patch(payment._id, { status: "processing", updatedAt: now });
      await ctx.db.patch(eventId, { processed: true });
      return { deduplicated: false, paymentId: payment._id, status: "processing" };
    }

    if (args.outcome === "failed" || args.outcome === "cancelled") {
      await ctx.db.patch(payment._id, {
        status: args.outcome,
        failureReason: args.failureReason,
        updatedAt: now,
      });
      if (payment.orderId) {
        await ctx.db.patch(payment.orderId, {
          paymentStatus: "failed",
          updatedAt: now,
        });
      }
      await ctx.db.patch(eventId, { processed: true });
      return { deduplicated: false, paymentId: payment._id, status: args.outcome };
    }

    // === SUCCEEDED: Atomically settle order or table session and issue immutable receipt ===
    const restaurant = await ctx.db.get(payment.restaurantId);
    const customer = await ctx.db.get(payment.customerProfileId);

    let itemsSummary: Array<Record<string, unknown>> = [];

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
            ? "Payment verified (Development Simulator)"
            : "Payment verified via Monime",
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

    const receiptNumber = generateReference("RCP");
    const receiptId = await ctx.db.insert("receipts", {
      receiptNumber,
      paymentId: payment._id,
      customerProfileId: payment.customerProfileId,
      restaurantId: payment.restaurantId,
      orderId: payment.orderId,
      tableSessionId: payment.tableSessionId,
      restaurantNameSnapshot: restaurant?.name ?? "ChopPay Restaurant",
      customerNameSnapshot: customer?.fullName ?? "Customer",
      amountPaidMinor: payment.amountMinor,
      currencyCode: payment.currencyCode,
      isSimulated: payment.isSimulated,
      itemsSummaryJson: JSON.stringify(itemsSummary),
      issuedAt: now,
    });

    await ctx.db.insert("notifications", {
      profileId: payment.customerProfileId,
      type: "payment",
      title: payment.isSimulated
        ? "[SIMULATION] Payment Confirmed"
        : "Payment Confirmed",
      body: `Receipt ${receiptNumber} issued for NLe ${(
        payment.amountMinor / 100
      ).toFixed(2)} at ${restaurant?.name ?? "restaurant"}.`,
      relatedId: receiptId,
      isRead: false,
      createdAt: now,
    });

    await writeAuditLog(ctx, {
      actorProfileId: payment.customerProfileId,
      action: "payment.verified_succeeded",
      entityType: "payments",
      entityId: payment._id,
      metadata: {
        transactionReference: payment.transactionReference,
        receiptNumber,
        amountMinor: payment.amountMinor,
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

export const getProfileBySubjectInternal = internalQuery({
  args: { authSubject: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("profiles")
      .withIndex("by_auth_subject", (q) => q.eq("authSubject", args.authSubject))
      .unique();
  },
});

/**
 * Initiates a payment via Monime Checkout Sessions API (https://api.monime.io/v1/checkout-sessions)
 * when configured, or creates a clearly-labelled Development Payment Simulator session.
 */
export const initiatePayment = action({
  args: {
    orderId: v.optional(v.id("orders")),
    tableSessionId: v.optional(v.id("table_sessions")),
    requestedPartialAmountMinor: v.optional(v.number()),
    idempotencyKey: v.string(),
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

    const monimeToken = process.env.MONIME_ACCESS_TOKEN;
    const monimeSpaceId = process.env.MONIME_SPACE_ID;
    const useMonime = Boolean(monimeToken && monimeSpaceId);

    const payment = await ctx.runMutation(internal.payments.preparePayment, {
      customerProfileId: profile._id,
      orderId: args.orderId,
      tableSessionId: args.tableSessionId,
      requestedPartialAmountMinor: args.requestedPartialAmountMinor,
      idempotencyKey: args.idempotencyKey,
      provider: useMonime ? "monime" : "dev_simulator",
      paymentMethodLabel: useMonime
        ? args.paymentMethodLabel
        : `[SIMULATION] ${args.paymentMethodLabel}`,
    });

    if (!useMonime) {
      // Development simulator mode: clearly marked as simulated; awaits explicit test outcome trigger
      const updated = await ctx.runMutation(
        internal.payments.attachProviderSession,
        {
          paymentId: payment._id,
          providerSessionId: `sim_${payment.transactionReference}`,
          status: "processing",
        }
      );
      return {
        payment: updated,
        mode: "dev_simulator",
        notice:
          "DEVELOPMENT PAYMENT SIMULATOR: Monime credentials are not configured. No real money is transferred.",
      };
    }

    // Verified Monime Checkout Session API call (docs.monime.io)
    const response = await fetch("https://api.monime.io/v1/checkout-sessions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${monimeToken}`,
        "Monime-Space-Id": monimeSpaceId!,
        "Idempotency-Key": args.idempotencyKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: `ChopPay Payment ${payment.transactionReference}`,
        successUrl:
          args.successReturnUrl ?? "https://choppay.sl/payments/success",
        cancelUrl: args.cancelReturnUrl ?? "https://choppay.sl/payments/cancel",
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
            amount: payment.amountMinor,
          },
        ],
      }),
    });

    if (!response.ok) {
      const errBody = await response.text();
      await ctx.runMutation(internal.payments.attachProviderSession, {
        paymentId: payment._id,
        status: "failed",
        failureReason: `Monime API error (${response.status}): ${errBody.slice(0, 200)}`,
      });
      throw new ConvexError(
        `PAYMENT_PROVIDER_ERROR: Could not initiate Monime checkout (${response.status}).`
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
      checkoutUrl: providerCheckoutUrl,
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
          ? "Simulated insufficient balance / network timeout"
          : args.simulatedOutcome === "cancelled"
          ? "Simulated customer cancellation"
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
    // Strictly enforce financial permission!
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
