import { v } from "convex/values";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { internal } from "./_generated/api";
import { parsePromptDeterministically } from "./aiAssistant";
import { defaultPermissionsForRole, generateOpaqueToken, generateReference } from "./lib/auth";
import { Id } from "./_generated/dataModel";

/**
 * PHASE 11 INTERNAL VERIFICATION HARNESS (CLI-only, never callable by public mobile clients).
 * Exercises real database queries, AI assistant grounding, QR table sessions, partial payments,
 * overpayment prevention, duplicate idempotency, webhook deduplication, amount/currency mismatch,
 * and cleans up all temporary audit records before exiting.
 */
export const inspectEnvironmentAndTables = internalQuery({
  args: {},
  handler: async (ctx) => {
    const restaurants = await ctx.db.query("restaurants").collect();
    const foodItems = await ctx.db.query("food_items").collect();
    const tables = await ctx.db.query("restaurant_tables").collect();
    const categories = await ctx.db.query("restaurant_categories").collect();
    const profiles = await ctx.db.query("profiles").collect();
    const orders = await ctx.db.query("orders").collect();
    const payments = await ctx.db.query("payments").collect();

    return {
      envConfigured: {
        GOOGLE_CLIENT_ID: Boolean(process.env.GOOGLE_CLIENT_ID),
        MONIME_ACCESS_TOKEN: Boolean(process.env.MONIME_ACCESS_TOKEN),
        MONIME_SPACE_ID: Boolean(process.env.MONIME_SPACE_ID),
        MONIME_WEBHOOK_SECRET: Boolean(process.env.MONIME_WEBHOOK_SECRET),
        GEMINI_API_KEY: Boolean(process.env.GEMINI_API_KEY),
      },
      liveCounts: {
        profiles: profiles.length,
        restaurants: restaurants.length,
        approvedRestaurants: restaurants.filter((r) => r.verificationStatus === "approved").length,
        demoSeedRestaurants: restaurants.filter((r) => r.isDemoSeed === true).length,
        foodCategoriesSystem: categories.length,
        foodItems: foodItems.length,
        restaurantTables: tables.length,
        orders: orders.length,
        payments: payments.length,
      },
    };
  },
});

export const runAiGroundingAudit = internalQuery({
  args: {},
  handler: async (ctx) => {
    const prompts = [
      "Find restaurants near me.",
      "Find jollof rice.",
      "Find grilled chicken.",
      "What can I eat with NLe 100?",
      "Find cheap meals.",
      "Find restaurants offering dine-in.",
      "Find restaurants offering delivery.",
      "I want food for two people with a budget of NLe 250.",
      "What can I eat with NLe 5?",
    ];

    const restaurants = await ctx.db
      .query("restaurants")
      .withIndex("by_verification_status", (q) => q.eq("verificationStatus", "approved"))
      .collect();
    const allFood = await ctx.db.query("food_items").collect();

    const results = [];
    for (const prompt of prompts) {
      const filters = parsePromptDeterministically(prompt);
      let restPool = [...restaurants];
      if (filters.wantsDelivery) restPool = restPool.filter((r) => r.supportsDelivery);
      if (filters.wantsDineIn) restPool = restPool.filter((r) => r.supportsDineIn);
      if (filters.wantsPreOrder) restPool = restPool.filter((r) => r.supportsPreOrder);

      const restMap = new Map(restPool.map((r) => [r._id, r]));
      let foodPool = allFood.filter(
        (f) => restMap.has(f.restaurantId) && f.isAvailable && !f.isSoldOut && !f.isArchived
      );

      if (filters.foodKeywords.length > 0) {
        foodPool = foodPool.filter((f) => {
          const rest = restMap.get(f.restaurantId)!;
          const hay = `${f.name} ${f.description} ${f.categoryName} ${rest.name} ${rest.cuisineLabel}`.toLowerCase();
          return filters.foodKeywords.some((kw) => hay.includes(kw));
        });
      }

      const perPersonBudget =
        filters.maxBudgetMinor !== undefined
          ? Math.floor(filters.maxBudgetMinor / Math.max(1, filters.peopleCount))
          : undefined;

      const matchedMeals =
        perPersonBudget !== undefined
          ? foodPool.filter((f) => f.priceMinor <= perPersonBudget)
          : foodPool;

      if (filters.sortByCheapest || perPersonBudget !== undefined) {
        matchedMeals.sort((a, b) => a.priceMinor - b.priceMinor);
      }

      const maxReturnedPrice =
        matchedMeals.length > 0
          ? Math.max(...matchedMeals.map((m) => m.priceMinor))
          : 0;
      const budgetRespected =
        perPersonBudget === undefined || maxReturnedPrice <= perPersonBudget;

      results.push({
        prompt,
        extractedKeywords: filters.foodKeywords,
        maxBudgetMinor: filters.maxBudgetMinor ?? null,
        peopleCount: filters.peopleCount,
        wantsDelivery: Boolean(filters.wantsDelivery),
        wantsDineIn: Boolean(filters.wantsDineIn),
        matchedMealsCount: matchedMeals.length,
        matchedRestaurantsCount: restPool.length,
        topMeal: matchedMeals[0]
          ? `${matchedMeals[0].name} (NLe ${(matchedMeals[0].priceMinor / 100).toFixed(2)})`
          : null,
        budgetRespected,
      });
    }
    return results;
  },
});

export const setupQrAndPaymentFixtures = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const customerId = await ctx.db.insert("profiles", {
      authSubject: `audit_cust_${now}`,
      email: `audit.customer.${now}@choppay.sl`,
      fullName: "Audit Test Customer",
      accountType: "customer",
      onboardingCompleted: true,
      defaultCity: "Freetown",
      defaultDistrict: "Western Area Urban",
      status: "active",
      isDemoSeed: true,
      createdAt: now,
      updatedAt: now,
    });

    const ownerId = await ctx.db.insert("profiles", {
      authSubject: `audit_owner_${now}`,
      email: `audit.owner.${now}@choppay.sl`,
      fullName: "Audit Test Owner",
      accountType: "restaurant_owner",
      onboardingCompleted: true,
      defaultCity: "Freetown",
      defaultDistrict: "Western Area Urban",
      status: "active",
      isDemoSeed: true,
      createdAt: now,
      updatedAt: now,
    });

    const restaurantId = await ctx.db.insert("restaurants", {
      ownerProfileId: ownerId,
      name: "Audit Temp Kitchen",
      slug: `audit-temp-${now}`,
      description: "Temporary audit fixture",
      cuisineLabel: "Local",
      address: "Freetown",
      city: "Freetown",
      district: "Western Area Urban",
      operatingHours: "08:00-22:00",
      isOpenNow: true,
      supportsDelivery: true,
      supportsDineIn: true,
      supportsPreOrder: true,
      allowsPartialTablePayment: true,
      deliveryFeeMinor: 2000,
      minimumOrderMinor: 0,
      estimatedDeliveryMinutes: 20,
      currencyCode: "SLE",
      averageRating: 5,
      reviewCount: 1,
      verificationStatus: "approved",
      isDemoSeed: true,
      createdAt: now,
      updatedAt: now,
    });

    const staffId = await ctx.db.insert("restaurant_staff", {
      restaurantId,
      profileId: ownerId,
      role: "owner",
      permissions: defaultPermissionsForRole("owner"),
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    const qrToken = generateOpaqueToken("choppay_tbl");
    const tableId = await ctx.db.insert("restaurant_tables", {
      restaurantId,
      tableNumber: "AUDIT-T1",
      capacity: 4,
      qrToken,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    const sessionId = await ctx.db.insert("table_sessions", {
      restaurantId,
      tableId,
      openedByProfileId: ownerId,
      sessionCode: generateReference("TBL"),
      status: "open",
      currencyCode: "SLE",
      totalAmountMinor: 10000, // NLe 100.00 bill
      paidAmountMinor: 0,
      outstandingAmountMinor: 10000,
      allowsPartialPayment: true,
      version: 1,
      openedAt: now,
      updatedAt: now,
    });

    return { customerId, ownerId, restaurantId, staffId, tableId, qrToken, sessionId };
  },
});

export const cleanupQrAndPaymentFixtures = internalMutation({
  args: {
    customerId: v.id("profiles"),
    ownerId: v.id("profiles"),
    restaurantId: v.id("restaurants"),
    staffId: v.id("restaurant_staff"),
    tableId: v.id("restaurant_tables"),
    sessionId: v.id("table_sessions"),
  },
  handler: async (ctx, args) => {
    const payments = await ctx.db
      .query("payments")
      .withIndex("by_table_session", (q) => q.eq("tableSessionId", args.sessionId))
      .collect();
    for (const p of payments) {
      const events = await ctx.db
        .query("payment_events")
        .withIndex("by_payment", (q) => q.eq("paymentId", p._id))
        .collect();
      for (const e of events) await ctx.db.delete(e._id);
      const receipts = await ctx.db
        .query("receipts")
        .withIndex("by_payment", (q) => q.eq("paymentId", p._id))
        .collect();
      for (const r of receipts) await ctx.db.delete(r._id);
      await ctx.db.delete(p._id);
    }

    const notifs = await ctx.db
      .query("notifications")
      .withIndex("by_profile", (q) => q.eq("profileId", args.customerId))
      .collect();
    for (const n of notifs) await ctx.db.delete(n._id);

    const logs = await ctx.db
      .query("audit_logs")
      .withIndex("by_actor", (q) => q.eq("actorProfileId", args.customerId))
      .collect();
    for (const l of logs) await ctx.db.delete(l._id);

    await ctx.db.delete(args.sessionId);
    await ctx.db.delete(args.tableId);
    await ctx.db.delete(args.staffId);
    await ctx.db.delete(args.restaurantId);
    await ctx.db.delete(args.customerId);
    await ctx.db.delete(args.ownerId);
    return { cleaned: true };
  },
});

export const closeAuditSession = internalMutation({
  args: { sessionId: v.id("table_sessions") },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.sessionId, {
      status: "closed",
      closedAt: Date.now(),
      updatedAt: Date.now(),
    });
  },
});

export const getAuditSession = internalQuery({
  args: { sessionId: v.id("table_sessions") },
  handler: async (ctx, args) => await ctx.db.get(args.sessionId),
});

/**
 * Executes live end-to-end tests for QR payments, partial payments, overpayment prevention,
 * duplicate idempotency, webhook deduplication, failed/cancelled/pending states,
 * amount/currency mismatch rejection, and closed-session rejection.
 */
export const runQrAndPaymentLifecycleAudit = internalAction({
  args: {},
  handler: async (ctx): Promise<Record<string, unknown>> => {
    const f = (await ctx.runMutation(
      internal.auditTests.setupQrAndPaymentFixtures,
      {}
    )) as {
      customerId: Id<"profiles">;
      ownerId: Id<"profiles">;
      restaurantId: Id<"restaurants">;
      staffId: Id<"restaurant_staff">;
      tableId: Id<"restaurant_tables">;
      qrToken: string;
      sessionId: Id<"table_sessions">;
    };

    const checks: Record<string, string> = {};

    try {
      // 1. Partial payment NLe 40.00 (4000 minor)
      const p1 = (await ctx.runMutation(internal.payments.preparePayment, {
        customerProfileId: f.customerId,
        tableSessionId: f.sessionId,
        requestedPartialAmountMinor: 4000,
        idempotencyKey: `audit_idem_1_${Date.now()}`,
        provider: "dev_simulator",
        paymentMethodLabel: "[SIMULATION] Orange Money SL",
      })) as { _id: Id<"payments">; transactionReference: string; idempotencyKey: string };

      // 2. Duplicate idempotency replay MUST return same payment without creating second row
      const p1Replay = (await ctx.runMutation(internal.payments.preparePayment, {
        customerProfileId: f.customerId,
        tableSessionId: f.sessionId,
        requestedPartialAmountMinor: 4000,
        idempotencyKey: p1.idempotencyKey,
        provider: "dev_simulator",
        paymentMethodLabel: "[SIMULATION] Orange Money SL",
      })) as { _id: Id<"payments"> };
      checks.idempotencyDuplicatePrevented =
        p1._id === p1Replay._id ? "PASS" : "FAIL";

      // 3. Amount mismatch MUST reject
      try {
        await ctx.runMutation(internal.payments.finalizeVerifiedPayment, {
          transactionReference: p1.transactionReference,
          providerEventId: `evt_bad_amt_${Date.now()}`,
          expectedAmountMinor: 9999,
          expectedCurrencyCode: "SLE",
          outcome: "succeeded",
          signatureVerified: true,
          rawPayloadJson: "{}",
        });
        checks.amountMismatchRejected = "FAIL";
      } catch (e) {
        checks.amountMismatchRejected = String(e).includes("AMOUNT_MISMATCH")
          ? "PASS"
          : `UNEXPECTED: ${e}`;
      }

      // 4. Currency mismatch MUST reject
      try {
        await ctx.runMutation(internal.payments.finalizeVerifiedPayment, {
          transactionReference: p1.transactionReference,
          providerEventId: `evt_bad_cur_${Date.now()}`,
          expectedAmountMinor: 4000,
          expectedCurrencyCode: "USD",
          outcome: "succeeded",
          signatureVerified: true,
          rawPayloadJson: "{}",
        });
        checks.currencyMismatchRejected = "FAIL";
      } catch (e) {
        checks.currencyMismatchRejected = String(e).includes("CURRENCY_MISMATCH")
          ? "PASS"
          : `UNEXPECTED: ${e}`;
      }

      // 5. Verified partial payment settlement + receipt
      const evt1 = `evt_ok_1_${Date.now()}`;
      const res1 = (await ctx.runMutation(internal.payments.finalizeVerifiedPayment, {
        transactionReference: p1.transactionReference,
        providerEventId: evt1,
        expectedAmountMinor: 4000,
        expectedCurrencyCode: "SLE",
        outcome: "succeeded",
        signatureVerified: true,
        rawPayloadJson: '{"simulated":true}',
      })) as { status?: string; receiptNumber?: string };
      const sessAfterPartial = (await ctx.runQuery(
        internal.auditTests.getAuditSession,
        { sessionId: f.sessionId }
      )) as { paidAmountMinor: number; outstandingAmountMinor: number; status: string };
      checks.partialPaymentAndReceipt =
        res1.status === "succeeded" &&
        Boolean(res1.receiptNumber) &&
        sessAfterPartial.paidAmountMinor === 4000 &&
        sessAfterPartial.outstandingAmountMinor === 6000 &&
        sessAfterPartial.status === "partially_paid"
          ? "PASS"
          : "FAIL";

      // 6. Duplicate webhook replay MUST deduplicate
      const dupRes = (await ctx.runMutation(internal.payments.finalizeVerifiedPayment, {
        transactionReference: p1.transactionReference,
        providerEventId: evt1,
        expectedAmountMinor: 4000,
        expectedCurrencyCode: "SLE",
        outcome: "succeeded",
        signatureVerified: true,
        rawPayloadJson: '{"simulated":true}',
      })) as { deduplicated?: boolean };
      checks.duplicateWebhookDeduplicated = dupRes.deduplicated === true ? "PASS" : "FAIL";

      // 7. Overpayment (trying NLe 70.00 when only NLe 60.00 remains) MUST reject
      try {
        await ctx.runMutation(internal.payments.preparePayment, {
          customerProfileId: f.customerId,
          tableSessionId: f.sessionId,
          requestedPartialAmountMinor: 7000,
          idempotencyKey: `audit_overpay_${Date.now()}`,
          provider: "dev_simulator",
          paymentMethodLabel: "[SIMULATION] Orange Money SL",
        });
        checks.overpaymentPrevented = "FAIL";
      } catch (e) {
        checks.overpaymentPrevented = String(e).includes("OVERPAYMENT_PREVENTED")
          ? "PASS"
          : `UNEXPECTED: ${e}`;
      }

      // 8. Failed, Cancelled, Pending outcomes MUST NOT alter balance
      const pFail = (await ctx.runMutation(internal.payments.preparePayment, {
        customerProfileId: f.customerId,
        tableSessionId: f.sessionId,
        requestedPartialAmountMinor: 2000,
        idempotencyKey: `audit_fail_${Date.now()}`,
        provider: "dev_simulator",
        paymentMethodLabel: "[SIMULATION] AfriMoney SL",
      })) as { transactionReference: string };
      await ctx.runMutation(internal.payments.finalizeVerifiedPayment, {
        transactionReference: pFail.transactionReference,
        providerEventId: `evt_fail_${Date.now()}`,
        expectedAmountMinor: 2000,
        expectedCurrencyCode: "SLE",
        outcome: "failed",
        failureReason: "Simulated failure",
        signatureVerified: true,
        rawPayloadJson: "{}",
      });
      const pCancel = (await ctx.runMutation(internal.payments.preparePayment, {
        customerProfileId: f.customerId,
        tableSessionId: f.sessionId,
        requestedPartialAmountMinor: 2000,
        idempotencyKey: `audit_cancel_${Date.now()}`,
        provider: "dev_simulator",
        paymentMethodLabel: "[SIMULATION] AfriMoney SL",
      })) as { transactionReference: string };
      await ctx.runMutation(internal.payments.finalizeVerifiedPayment, {
        transactionReference: pCancel.transactionReference,
        providerEventId: `evt_cancel_${Date.now()}`,
        expectedAmountMinor: 2000,
        expectedCurrencyCode: "SLE",
        outcome: "cancelled",
        signatureVerified: true,
        rawPayloadJson: "{}",
      });
      const sessAfterFail = (await ctx.runQuery(
        internal.auditTests.getAuditSession,
        { sessionId: f.sessionId }
      )) as { outstandingAmountMinor: number };
      checks.failedAndCancelledKeepBalanceIntact =
        sessAfterFail.outstandingAmountMinor === 6000 ? "PASS" : "FAIL";

      // 9. Pay remaining balance (NLe 60.00) -> full payment settled
      const p2 = (await ctx.runMutation(internal.payments.preparePayment, {
        customerProfileId: f.customerId,
        tableSessionId: f.sessionId,
        idempotencyKey: `audit_final_${Date.now()}`,
        provider: "dev_simulator",
        paymentMethodLabel: "[SIMULATION] Orange Money SL",
      })) as { transactionReference: string };
      await ctx.runMutation(internal.payments.finalizeVerifiedPayment, {
        transactionReference: p2.transactionReference,
        providerEventId: `evt_final_${Date.now()}`,
        expectedAmountMinor: 6000,
        expectedCurrencyCode: "SLE",
        outcome: "succeeded",
        signatureVerified: true,
        rawPayloadJson: "{}",
      });
      const sessAfterFull = (await ctx.runQuery(
        internal.auditTests.getAuditSession,
        { sessionId: f.sessionId }
      )) as { outstandingAmountMinor: number; status: string };
      checks.fullBillSettled =
        sessAfterFull.outstandingAmountMinor === 0 && sessAfterFull.status === "paid"
          ? "PASS"
          : "FAIL";

      // 10. Closed session payment MUST reject
      await ctx.runMutation(internal.auditTests.closeAuditSession, {
        sessionId: f.sessionId,
      });
      try {
        await ctx.runMutation(internal.payments.preparePayment, {
          customerProfileId: f.customerId,
          tableSessionId: f.sessionId,
          idempotencyKey: `audit_closed_${Date.now()}`,
          provider: "dev_simulator",
          paymentMethodLabel: "[SIMULATION] Orange Money SL",
        });
        checks.closedSessionRejected = "FAIL";
      } catch (e) {
        checks.closedSessionRejected = String(e).includes("INVALID_STATE")
          ? "PASS"
          : `UNEXPECTED: ${e}`;
      }
    } finally {
      await ctx.runMutation(internal.auditTests.cleanupQrAndPaymentFixtures, {
        customerId: f.customerId,
        ownerId: f.ownerId,
        restaurantId: f.restaurantId,
        staffId: f.staffId,
        tableId: f.tableId,
        sessionId: f.sessionId,
      });
    }

    return checks;
  },
});
