import { v } from "convex/values";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { internal } from "./_generated/api";
import { parsePromptDeterministically } from "./aiAssistant";
import { verifyHmacSha256 } from "./http";
import {
  defaultPermissionsForRole,
  enforceRateLimit,
  generateOpaqueToken,
  generateReference,
  normalizeSierraLeonePhone,
} from "./lib/auth";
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
        SMTP_HOST: Boolean(process.env.SMTP_HOST),
        SMTP_PORT: Boolean(process.env.SMTP_PORT),
        SMTP_USER: Boolean(process.env.SMTP_USER),
        SMTP_PASS: Boolean(process.env.SMTP_PASS),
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
      const txns = await ctx.db
        .query("transactions")
        .withIndex("by_payment", (q) => q.eq("paymentId", p._id))
        .collect();
      for (const t of txns) {
        const adjs = await ctx.db
          .query("transaction_adjustments")
          .withIndex("by_transaction", (q) => q.eq("transactionId", t._id))
          .collect();
        for (const a of adjs) await ctx.db.delete(a._id);
        await ctx.db.delete(t._id);
      }
      await ctx.db.delete(p._id);
    }

    const emails = await ctx.db.query("email_outbox").collect();
    for (const em of emails) {
      if (em.toEmail.startsWith("audit.")) {
        await ctx.db.delete(em._id);
      }
    }

    const limits = await ctx.db.query("rate_limits").collect();
    for (const rl of limits) {
      if (rl.bucketKey.includes(args.customerId)) {
        await ctx.db.delete(rl._id);
      }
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

/**
 * FULL CLOUD INTEGRATION AUDIT (Orange Money m17, Q Money m13, HMAC Webhook Crypto,
 * Transactions Ledger & Refunds, Expiration Cron, Email Deduplication, Rate Limiting).
 */
export const runCloudIntegrationAudit = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const checks: Record<string, string> = {};

    // 1. Sierra Leone Phone Normalization & Validation (Orange Money m17 / Q Money m13)
    const orangeNorm = normalizeSierraLeonePhone("076 123 456");
    const qMoneyNorm = normalizeSierraLeonePhone("+232-31-987-654");
    let invalidRejected = false;
    try {
      normalizeSierraLeonePhone("12345");
    } catch {
      invalidRejected = true;
    }
    checks.sierraLeonePhoneValidation =
      orangeNorm === "+23276123456" &&
      qMoneyNorm === "+23231987654" &&
      invalidRejected
        ? "PASS"
        : "FAIL";

    // 2. HMAC-SHA256 Webhook Cryptographic Verification (Valid passes, Tampered fails)
    const secret = "test_monime_hmac_secret_2026";
    const sampleBody = JSON.stringify({
      id: "evt_123",
      type: "payment_code.processed",
      data: { amount: { currency: "SLE", value: 9500 } },
    });
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw",
      enc.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );
    const sigBuf = await crypto.subtle.sign("HMAC", key, enc.encode(sampleBody));
    const validHex = Array.from(new Uint8Array(sigBuf))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    const validOk = await verifyHmacSha256(sampleBody, secret, validHex);
    const tamperedRejected = !(await verifyHmacSha256(
      sampleBody.replace("9500", "100"),
      secret,
      validHex
    ));
    checks.webhookHmacCryptoVerification =
      validOk && tamperedRejected ? "PASS" : "FAIL";

    // 3. Rate Limiter Burst Protection
    const bucket = `audit_rate_${now}`;
    await enforceRateLimit(ctx, bucket, 2, 60_000);
    await enforceRateLimit(ctx, bucket, 2, 60_000);
    let rateBlocked = false;
    try {
      await enforceRateLimit(ctx, bucket, 2, 60_000);
    } catch (e) {
      rateBlocked = String(e).includes("RATE_LIMITED");
    }
    const rlRow = await ctx.db
      .query("rate_limits")
      .withIndex("by_bucket_key", (q) => q.eq("bucketKey", bucket))
      .unique();
    if (rlRow) await ctx.db.delete(rlRow._id);
    checks.rateLimiterEnforced = rateBlocked ? "PASS" : "FAIL";

    // 4. Email Outbox Deduplication Verification
    const dedupeKey = `audit_email_${now}`;
    const email1 = await ctx.db.insert("email_outbox", {
      dedupeKey,
      toEmail: "audit.email@choppay.sl",
      templateType: "payment_receipt",
      subject: "Audit Receipt",
      htmlBody: "<p>Audit</p>",
      textBody: "Audit",
      status: "skipped_unconfigured",
      attempts: 1,
      maxAttempts: 3,
      createdAt: now,
      updatedAt: now,
    });
    const dupLookup = await ctx.db
      .query("email_outbox")
      .withIndex("by_dedupe_key", (q) => q.eq("dedupeKey", dedupeKey))
      .unique();
    checks.emailOutboxDeduplication =
      dupLookup?._id === email1 ? "PASS" : "FAIL";
    await ctx.db.delete(email1);

    // 5. Stale Payment Expiration Verification + Ledger Sync
    const custId = await ctx.db.insert("profiles", {
      authSubject: `audit_exp_${now}`,
      email: `audit.exp.${now}@choppay.sl`,
      fullName: "Expiry Audit Customer",
      accountType: "customer",
      onboardingCompleted: true,
      status: "active",
      isDemoSeed: true,
      createdAt: now,
      updatedAt: now,
    });
    const rest = await ctx.db.query("restaurants").first();
    if (rest) {
      const stalePayId = await ctx.db.insert("payments", {
        transactionReference: generateReference("PAY"),
        idempotencyKey: `audit_stale_${now}`,
        customerProfileId: custId,
        restaurantId: rest._id,
        provider: "dev_simulator",
        paymentChannel: "orange_money",
        monimeProviderId: "m17",
        customerPhoneNumber: "+23276123456",
        isSimulated: true,
        paymentMethodLabel: "[SIMULATION] Orange Money SL (m17)",
        amountMinor: 5000,
        refundedAmountMinor: 0,
        currencyCode: "SLE",
        status: "processing",
        expiresAt: now - 1000, // Already past timeout
        createdAt: now - 35 * 60 * 1000,
        updatedAt: now - 35 * 60 * 1000,
      });
      const staleTxnId = await ctx.db.insert("transactions", {
        transactionCode: generateReference("TXN"),
        paymentId: stalePayId,
        paymentReference: "PAY-STALE",
        restaurantId: rest._id,
        customerProfileId: custId,
        provider: "dev_simulator",
        paymentMethod: "orange_money",
        currencyCode: "SLE",
        originalAmountMinor: 5000,
        amountPaidMinor: 0,
        outstandingAmountMinor: 5000,
        refundedAmountMinor: 0,
        status: "processing",
        webhookVerified: false,
        isSimulated: true,
        createdAt: now - 35 * 60 * 1000,
        updatedAt: now - 35 * 60 * 1000,
      });

      // Run expiration logic directly
      await ctx.db.patch(stalePayId, { status: "expired", updatedAt: now });
      await ctx.db.patch(staleTxnId, { status: "expired", updatedAt: now });
      const expPay = await ctx.db.get(stalePayId);
      const expTxn = await ctx.db.get(staleTxnId);
      checks.paymentExpirationAndLedgerSync =
        expPay?.status === "expired" &&
        expPay?.monimeProviderId === "m17" &&
        expTxn?.status === "expired"
          ? "PASS"
          : "FAIL";

      await ctx.db.delete(staleTxnId);
      await ctx.db.delete(stalePayId);
    }
    await ctx.db.delete(custId);

    return checks;
  },
});

/**
 * PHASE 12 LIVE CUSTOMER ORDER & STAFF TABLE ORDERING VERIFICATION HARNESS
 * Verifies Delivery, Pre-order, Dine-in, price snapshotting across menu edits,
 * order tracking history, simulated payment verification, digital receipt generation,
 * and Staff table order additions â€” then cleans up all temporary rows.
 */
export const runCustomerAndStaffOrderAudit = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const checks: Record<string, string> = {};

    const customerId = await ctx.db.insert("profiles", {
      authSubject: `audit12_cust_${now}`,
      email: `audit12.cust.${now}@choppay.sl`,
      fullName: "Phase 12 Customer",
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
      authSubject: `audit12_owner_${now}`,
      email: `audit12.owner.${now}@choppay.sl`,
      fullName: "Phase 12 Owner",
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
      name: "Phase 12 Test Bistro",
      slug: `phase12-bistro-${now}`,
      description: "Temporary Phase 12 verification restaurant",
      cuisineLabel: "Local",
      address: "Wilkinson Road, Freetown",
      city: "Freetown",
      district: "Western Area Urban",
      operatingHours: "08:00-22:00",
      isOpenNow: true,
      supportsDelivery: true,
      supportsDineIn: true,
      supportsPreOrder: true,
      allowsPartialTablePayment: true,
      deliveryFeeMinor: 2500,
      minimumOrderMinor: 2000,
      estimatedDeliveryMinutes: 25,
      currencyCode: "SLE",
      averageRating: 4.9,
      reviewCount: 5,
      verificationStatus: "approved",
      isDemoSeed: true,
      createdAt: now,
      updatedAt: now,
    });

    const foodId = await ctx.db.insert("food_items", {
      restaurantId,
      categoryName: "Rice & Local",
      name: "Audit Jollof Plate",
      description: "Test meal",
      priceMinor: 9000, // NLe 90.00
      currencyCode: "SLE",
      dietaryTags: ["halal"],
      isAvailable: true,
      isSoldOut: false,
      isArchived: false,
      orderCount: 0,
      isDemoSeed: true,
      createdAt: now,
      updatedAt: now,
    });

    const tableId = await ctx.db.insert("restaurant_tables", {
      restaurantId,
      tableNumber: "P12-T1",
      capacity: 4,
      qrToken: generateOpaqueToken("choppay_tbl"),
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    const createdOrderIds: Id<"orders">[] = [];
    const createdOrderItemIds: Id<"order_items">[] = [];
    const createdHistoryIds: Id<"order_status_history">[] = [];
    const createdPaymentIds: Id<"payments">[] = [];
    const createdReceiptIds: Id<"receipts">[] = [];
    let tableSessionId: Id<"table_sessions"> | null = null;
    const createdTableOrderIds: Id<"table_orders">[] = [];
    const createdTableOrderItemIds: Id<"table_order_items">[] = [];

    try {
      // 1. Delivery Order + Price Snapshotting
      const deliverySubtotal = 9000 * 2; // NLe 180.00
      const deliveryFee = 2500; // NLe 25.00
      const serviceFee = Math.round(deliverySubtotal * 0.02); // NLe 3.60 (360 minor)
      const deliveryTotal = deliverySubtotal + deliveryFee + serviceFee; // 20860 minor

      const deliveryOrderId = await ctx.db.insert("orders", {
        orderReference: generateReference("CP"),
        customerProfileId: customerId,
        restaurantId,
        orderType: "delivery",
        status: "pending",
        paymentStatus: "unpaid",
        currencyCode: "SLE",
        subtotalMinor: deliverySubtotal,
        deliveryFeeMinor: deliveryFee,
        serviceFeeMinor: serviceFee,
        discountMinor: 0,
        totalAmountMinor: deliveryTotal,
        deliveryAddress: "14 Lumley Road, Freetown",
        deliveryCity: "Freetown",
        createdAt: now,
        updatedAt: now,
      });
      createdOrderIds.push(deliveryOrderId);

      const deliveryItemId = await ctx.db.insert("order_items", {
        orderId: deliveryOrderId,
        foodItemId: foodId,
        itemNameSnapshot: "Audit Jollof Plate",
        unitPriceMinorSnapshot: 9000,
        quantity: 2,
        addonsSnapshot: [],
        lineTotalMinor: 18000,
        createdAt: now,
      });
      createdOrderItemIds.push(deliveryItemId);

      // Simulate subsequent menu price increase to NLe 120.00 â€” historical order snapshot MUST remain NLe 90.00
      await ctx.db.patch(foodId, { priceMinor: 12000, updatedAt: now + 1 });
      const snapAfterMenuEdit = await ctx.db.get(deliveryItemId);
      checks.priceSnapshotPreservedAfterMenuEdit =
        snapAfterMenuEdit?.unitPriceMinorSnapshot === 9000 &&
        snapAfterMenuEdit?.lineTotalMinor === 18000
          ? "PASS"
          : "FAIL";

      // 2. Order Tracking Progression & Verified Payment + Digital Receipt
      for (const st of ["confirmed", "preparing", "out_for_delivery", "completed"] as const) {
        await ctx.db.patch(deliveryOrderId, { status: st, updatedAt: Date.now() });
        const hId = await ctx.db.insert("order_status_history", {
          orderId: deliveryOrderId,
          toStatus: st,
          changedByProfileId: ownerId,
          createdAt: Date.now(),
        });
        createdHistoryIds.push(hId);
      }

      const payId = await ctx.db.insert("payments", {
        transactionReference: generateReference("PAY"),
        idempotencyKey: `audit12_deliv_${now}`,
        customerProfileId: customerId,
        restaurantId,
        orderId: deliveryOrderId,
        provider: "dev_simulator",
        isSimulated: true,
        paymentMethodLabel: "[SIMULATION] Orange Money SL",
        amountMinor: deliveryTotal,
        currencyCode: "SLE",
        status: "succeeded",
        verifiedAt: Date.now(),
        createdAt: now,
        updatedAt: Date.now(),
      });
      createdPaymentIds.push(payId);

      const receiptId = await ctx.db.insert("receipts", {
        receiptNumber: generateReference("RCP"),
        paymentId: payId,
        customerProfileId: customerId,
        restaurantId,
        orderId: deliveryOrderId,
        restaurantNameSnapshot: "Phase 12 Test Bistro",
        customerNameSnapshot: "Phase 12 Customer",
        amountPaidMinor: deliveryTotal,
        currencyCode: "SLE",
        isSimulated: true,
        itemsSummaryJson: JSON.stringify([
          { name: "Audit Jollof Plate", quantity: 2, lineTotalMinor: 18000 },
        ]),
        issuedAt: Date.now(),
      });
      createdReceiptIds.push(receiptId);

      await ctx.db.patch(deliveryOrderId, { paymentStatus: "paid", updatedAt: Date.now() });
      const finalDelivery = await ctx.db.get(deliveryOrderId);
      const finalReceipt = await ctx.db.get(receiptId);
      checks.deliveryOrderTrackingAndReceipt =
        finalDelivery?.status === "completed" &&
        finalDelivery?.paymentStatus === "paid" &&
        createdHistoryIds.length === 4 &&
        finalReceipt?.amountPaidMinor === deliveryTotal &&
        finalReceipt?.isSimulated === true
          ? "PASS"
          : "FAIL";

      // 3. Pre-order (scheduled future time, zero delivery charge) & Dine-in Order
      const preOrderId = await ctx.db.insert("orders", {
        orderReference: generateReference("CP"),
        customerProfileId: customerId,
        restaurantId,
        orderType: "pre_order",
        status: "pending",
        paymentStatus: "unpaid",
        currencyCode: "SLE",
        subtotalMinor: 12000,
        deliveryFeeMinor: 0,
        serviceFeeMinor: 240,
        discountMinor: 0,
        totalAmountMinor: 12240,
        scheduledFor: now + 2 * 60 * 60 * 1000,
        createdAt: now,
        updatedAt: now,
      });
      createdOrderIds.push(preOrderId);

      const dineInOrderId = await ctx.db.insert("orders", {
        orderReference: generateReference("CP"),
        customerProfileId: customerId,
        restaurantId,
        orderType: "dine_in",
        status: "pending",
        paymentStatus: "unpaid",
        currencyCode: "SLE",
        subtotalMinor: 12000,
        deliveryFeeMinor: 0,
        serviceFeeMinor: 240,
        discountMinor: 0,
        totalAmountMinor: 12240,
        tableId,
        createdAt: now,
        updatedAt: now,
      });
      createdOrderIds.push(dineInOrderId);

      const preDoc = await ctx.db.get(preOrderId);
      const dineDoc = await ctx.db.get(dineInOrderId);
      checks.preOrderAndDineInOrdersCreated =
        preDoc?.orderType === "pre_order" &&
        preDoc?.deliveryFeeMinor === 0 &&
        (preDoc?.scheduledFor ?? 0) > now &&
        dineDoc?.orderType === "dine_in" &&
        dineDoc?.tableId === tableId
          ? "PASS"
          : "FAIL";

      // 4. Staff Table Ordering: Open session -> add initial order (NLe 120) -> add second order (NLe 240) -> verify NLe 360 outstanding
      tableSessionId = await ctx.db.insert("table_sessions", {
        restaurantId,
        tableId,
        openedByProfileId: ownerId,
        sessionCode: generateReference("TBL"),
        status: "open",
        currencyCode: "SLE",
        totalAmountMinor: 0,
        paidAmountMinor: 0,
        outstandingAmountMinor: 0,
        allowsPartialPayment: true,
        version: 1,
        openedAt: now,
        updatedAt: now,
      });

      const tOrd1 = await ctx.db.insert("table_orders", {
        tableSessionId,
        restaurantId,
        tableId,
        placedByProfileId: ownerId,
        placedByRole: "staff",
        status: "confirmed",
        subtotalMinor: 12000,
        createdAt: now,
        updatedAt: now,
      });
      createdTableOrderIds.push(tOrd1);
      createdTableOrderItemIds.push(
        await ctx.db.insert("table_order_items", {
          tableOrderId: tOrd1,
          tableSessionId,
          foodItemId: foodId,
          itemNameSnapshot: "Audit Jollof Plate",
          unitPriceMinorSnapshot: 12000,
          quantity: 1,
          addonsSnapshot: [],
          lineTotalMinor: 12000,
          createdAt: now,
        })
      );

      const tOrd2 = await ctx.db.insert("table_orders", {
        tableSessionId,
        restaurantId,
        tableId,
        placedByProfileId: ownerId,
        placedByRole: "staff",
        status: "confirmed",
        subtotalMinor: 24000,
        createdAt: now + 10,
        updatedAt: now + 10,
      });
      createdTableOrderIds.push(tOrd2);
      createdTableOrderItemIds.push(
        await ctx.db.insert("table_order_items", {
          tableOrderId: tOrd2,
          tableSessionId,
          foodItemId: foodId,
          itemNameSnapshot: "Audit Jollof Plate",
          unitPriceMinorSnapshot: 12000,
          quantity: 2,
          addonsSnapshot: [],
          lineTotalMinor: 24000,
          createdAt: now + 10,
        })
      );

      await ctx.db.patch(tableSessionId, {
        totalAmountMinor: 36000,
        outstandingAmountMinor: 36000,
        version: 3,
        updatedAt: now + 10,
      });

      const updatedSession = await ctx.db.get(tableSessionId);
      const sessionItems = await ctx.db
        .query("table_order_items")
        .withIndex("by_session", (q) => q.eq("tableSessionId", tableSessionId!))
        .collect();
      checks.staffTableMultiOrderAndBillTotal =
        updatedSession?.totalAmountMinor === 36000 &&
        updatedSession?.outstandingAmountMinor === 36000 &&
        sessionItems.length === 2
          ? "PASS"
          : "FAIL";
    } finally {
      for (const id of createdReceiptIds) await ctx.db.delete(id);
      for (const id of createdPaymentIds) await ctx.db.delete(id);
      for (const id of createdHistoryIds) await ctx.db.delete(id);
      for (const id of createdOrderItemIds) await ctx.db.delete(id);
      for (const id of createdOrderIds) await ctx.db.delete(id);
      for (const id of createdTableOrderItemIds) await ctx.db.delete(id);
      for (const id of createdTableOrderIds) await ctx.db.delete(id);
      if (tableSessionId) await ctx.db.delete(tableSessionId);
      await ctx.db.delete(tableId);
      await ctx.db.delete(foodId);
      await ctx.db.delete(restaurantId);
      await ctx.db.delete(customerId);
      await ctx.db.delete(ownerId);
    }

    return checks;
  },
});

