import { v } from "convex/values";
import { internalMutation, internalQuery, query } from "./_generated/server";
import { internal } from "./_generated/api";
import { requireAdmin } from "./lib/auth";
import { getConfiguredEnv } from "./lib/env";

export const EMAIL_TEMPLATE_UNION = v.union(
  v.literal("registration"),
  v.literal("email_verification"),
  v.literal("password_recovery"),
  v.literal("order_confirmation"),
  v.literal("order_status_update"),
  v.literal("payment_success"),
  v.literal("payment_failed"),
  v.literal("payment_receipt"),
  v.literal("refund_notification"),
  v.literal("restaurant_onboarding"),
  v.literal("restaurant_approval"),
  v.literal("escrow_released"),
  v.literal("escrow_dispute"),
  v.literal("staff_invitation"),
  v.literal("account_alert"),
  v.literal("admin_login_otp")
);

/**
 * Deduplicated transactional email queue entry.
 * Schedules immediate asynchronous SMTP delivery via `emailSender:sendQueuedEmail`.
 */
export const enqueueEmail = internalMutation({
  args: {
    dedupeKey: v.string(),
    toEmail: v.string(),
    templateType: EMAIL_TEMPLATE_UNION,
    subject: v.string(),
    htmlBody: v.string(),
    textBody: v.string(),
  },
  handler: async (ctx, args) => {
    const cleanEmail = args.toEmail.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      return { queued: false, reason: "invalid_email" };
    }

    // Strict deduplication prevents duplicate transactional emails on retries/webhooks
    const existing = await ctx.db
      .query("email_outbox")
      .withIndex("by_dedupe_key", (q) => q.eq("dedupeKey", args.dedupeKey))
      .unique();
    if (existing) {
      return { queued: false, deduplicated: true, emailId: existing._id };
    }

    const now = Date.now();
    const emailId = await ctx.db.insert("email_outbox", {
      dedupeKey: args.dedupeKey,
      toEmail: cleanEmail,
      templateType: args.templateType,
      subject: args.subject,
      htmlBody: args.htmlBody,
      textBody: args.textBody,
      status: "queued",
      attempts: 0,
      maxAttempts: 3,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.scheduler.runAfter(0, internal.emailSender.sendQueuedEmail, {
      emailId,
    });

    return { queued: true, deduplicated: false, emailId };
  },
});

/**
 * Records a redacted audit entry in `email_outbox` for direct security emails
 * (such as Admin Login 2FA OTPs) WITHOUT ever persisting secret OTP digits in DB.
 */
export const recordRedactedEmailLog = internalMutation({
  args: {
    dedupeKey: v.string(),
    toEmail: v.string(),
    templateType: EMAIL_TEMPLATE_UNION,
    subject: v.string(),
    status: v.union(
      v.literal("sent"),
      v.literal("failed"),
      v.literal("skipped_unconfigured")
    ),
    providerMessageId: v.optional(v.string()),
    lastError: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    await ctx.db.insert("email_outbox", {
      dedupeKey: args.dedupeKey,
      toEmail: args.toEmail.trim().toLowerCase(),
      templateType: args.templateType,
      subject: args.subject,
      htmlBody: "[REDACTED SECURITY OTP]",
      textBody: "[REDACTED SECURITY OTP]",
      status: args.status,
      attempts: 1,
      maxAttempts: 1,
      providerMessageId: args.providerMessageId,
      lastError: args.lastError,
      sentAt: args.status === "sent" ? now : undefined,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const getEmailForDelivery = internalQuery({
  args: { emailId: v.id("email_outbox") },
  handler: async (ctx, args) => {
    return await ctx.db.get(args.emailId);
  },
});

export const recordEmailDeliveryAttempt = internalMutation({
  args: {
    emailId: v.id("email_outbox"),
    status: v.union(
      v.literal("sent"),
      v.literal("failed"),
      v.literal("skipped_unconfigured")
    ),
    providerMessageId: v.optional(v.string()),
    lastError: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.emailId);
    if (!row) return;

    const now = Date.now();
    const attempts = row.attempts + 1;
    // Exponential retry backoff (5 min, 15 min) for transient SMTP errors
    const nextRetryAt =
      args.status === "failed" && attempts < row.maxAttempts
        ? now + attempts * 5 * 60 * 1000
        : undefined;

    await ctx.db.patch(args.emailId, {
      status: args.status,
      attempts,
      nextRetryAt,
      providerMessageId: args.providerMessageId,
      lastError: args.lastError,
      sentAt: args.status === "sent" ? now : row.sentAt,
      updatedAt: now,
    });
  },
});

/**
 * Scheduled job: retries failed transient SMTP emails whose backoff window elapsed.
 */
export const dispatchRetryableEmails = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const failedRows = await ctx.db
      .query("email_outbox")
      .withIndex("by_status", (q) => q.eq("status", "failed"))
      .take(25);

    let scheduled = 0;
    for (const row of failedRows) {
      if (
        row.attempts < row.maxAttempts &&
        row.nextRetryAt !== undefined &&
        row.nextRetryAt <= now
      ) {
        await ctx.db.patch(row._id, { status: "queued", updatedAt: now });
        await ctx.scheduler.runAfter(0, internal.emailSender.sendQueuedEmail, {
          emailId: row._id,
        });
        scheduled++;
      }
    }
    return { retriedCount: scheduled };
  },
});

/**
 * Admin-only email delivery monitor (NEVER returns SMTP secrets).
 */
export const listRecentEmailDeliveriesForAdmin = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    return await ctx.db.query("email_outbox").order("desc").take(50);
  },
});

/**
 * Reports whether SMTP env vars are configured on the server without exposing values.
 */
export const getSmtpConfigStatusForAdmin = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const hasHost = Boolean(getConfiguredEnv(process.env.SMTP_HOST));
    const hasPort = Boolean(getConfiguredEnv(process.env.SMTP_PORT));
    const hasUser = Boolean(getConfiguredEnv(process.env.SMTP_USER));
    const hasPass = Boolean(
      getConfiguredEnv(process.env.SMTP_PASS) ||
        getConfiguredEnv(process.env.SMTP_PASSWORD)
    );
    return {
      configured: Boolean(hasHost && hasPort && hasUser && hasPass),
      hasHost,
      hasPort,
      hasUser,
      hasPass,
      hasFrom: Boolean(getConfiguredEnv(process.env.SMTP_FROM)),
    };
  },
});
