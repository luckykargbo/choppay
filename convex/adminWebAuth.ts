import { ConvexError, v } from "convex/values";
import {
  internalAction,
  internalMutation,
  internalQuery,
} from "./_generated/server";
import { internal } from "./_generated/api";

const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes
const PBKDF2_ITERATIONS = 100_000;
export const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const OTP_RESEND_COOLDOWN_MS = 30 * 1000; // 30 seconds
export const MAX_OTP_ATTEMPTS = 5;
export const MAX_OTP_RESENDS = 3;

export function isValidEmailAddress(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function maskEmailAddress(email: string): string {
  const clean = email.trim().toLowerCase();
  const at = clean.indexOf("@");
  if (at <= 1) return "***@***";
  const local = clean.slice(0, at);
  const domain = clean.slice(at + 1);
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}${"*".repeat(Math.max(3, local.length - visible.length))}@${domain}`;
}

export function generateSixDigitOtp(): string {
  // Rejection sampling prevents modulo bias across 000000-999999
  const maxUnbiased = Math.floor(0x100000000 / 1_000_000) * 1_000_000;
  const buf = new Uint32Array(1);
  while (true) {
    crypto.getRandomValues(buf);
    if (buf[0] < maxUnbiased) {
      return String(buf[0] % 1_000_000).padStart(6, "0");
    }
  }
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function randomHex(byteLength: number): string {
  const buf = new Uint8Array(byteLength);
  crypto.getRandomValues(buf);
  return bytesToHex(buf);
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return bytesToHex(new Uint8Array(digest));
}

export async function pbkdf2HashHex(
  password: string,
  saltHex: string
): Promise<string> {
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: new TextEncoder().encode(saltHex),
      iterations: PBKDF2_ITERATIONS,
    },
    keyMaterial,
    256
  );
  return bytesToHex(new Uint8Array(derived));
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

// ================= CREDENTIAL & SESSION MANAGEMENT (INTERNAL ONLY) =================

export const upsertAdminAccountRecord = internalMutation({
  args: {
    username: v.string(),
    displayName: v.string(),
    role: v.optional(
      v.union(
        v.literal("super_admin"),
        v.literal("support_admin"),
        v.literal("finance_admin")
      )
    ),
    passwordSalt: v.string(),
    passwordHash: v.string(),
    createdByUsername: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const cleanUser = args.username.trim().toLowerCase();
    const now = Date.now();
    const role = args.role ?? "super_admin";
    const existing = await ctx.db
      .query("admin_web_accounts")
      .withIndex("by_username", (q) => q.eq("username", cleanUser))
      .unique();

    if (existing) {
      await ctx.db.patch(existing._id, {
        email: isValidEmailAddress(cleanUser) ? cleanUser : existing.email,
        displayName: args.displayName.trim(),
        role,
        passwordSalt: args.passwordSalt,
        passwordHash: args.passwordHash,
        failedAttempts: 0,
        lockedUntil: undefined,
        isActive: true,
        updatedAt: now,
      });
      return { accountId: existing._id, username: cleanUser, role, created: false };
    }

    const accountId = await ctx.db.insert("admin_web_accounts", {
      username: cleanUser,
      email: isValidEmailAddress(cleanUser) ? cleanUser : undefined,
      displayName: args.displayName.trim(),
      role,
      passwordSalt: args.passwordSalt,
      passwordHash: args.passwordHash,
      failedAttempts: 0,
      isActive: true,
      createdByUsername: args.createdByUsername,
      createdAt: now,
      updatedAt: now,
    });
    return { accountId, username: cleanUser, role, created: true };
  },
});

/**
 * Owner CLI / Convex Dashboard action to create or reset a Web Admin account.
 * Hashes password with PBKDF2-SHA256 (100,000 iterations + random salt).
 */
export const setWebAdminCredentials = internalAction({
  args: {
    username: v.string(),
    password: v.string(),
    displayName: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<{ username: string; created: boolean }> => {
    const cleanUser = args.username.trim().toLowerCase();
    if (cleanUser.length < 3) {
      throw new ConvexError("VALIDATION_ERROR: Username must be at least 3 characters.");
    }
    if (args.password.length < 8) {
      throw new ConvexError("VALIDATION_ERROR: Password must be at least 8 characters.");
    }
    const salt = randomHex(16);
    const hash = await pbkdf2HashHex(args.password, salt);
    const res = (await ctx.runMutation(
      internal.adminWebAuth.upsertAdminAccountRecord,
      {
        username: cleanUser,
        displayName: args.displayName?.trim() || "ChopPay Administrator",
        passwordSalt: salt,
        passwordHash: hash,
      }
    )) as { username: string; created: boolean };
    return { username: res.username, created: res.created };
  },
});

export const deactivateAdminAccount = internalMutation({
  args: { username: v.string() },
  handler: async (ctx, args) => {
    const clean = args.username.trim().toLowerCase();
    const acc = await ctx.db
      .query("admin_web_accounts")
      .withIndex("by_username", (q) => q.eq("username", clean))
      .unique();
    if (!acc) return { deactivated: false };
    const now = Date.now();
    await ctx.db.patch(acc._id, { isActive: false, updatedAt: now });
    const sessions = await ctx.db
      .query("admin_web_sessions")
      .withIndex("by_account", (q) => q.eq("accountId", acc._id))
      .collect();
    for (const s of sessions) {
      if (!s.revokedAt) await ctx.db.patch(s._id, { revokedAt: now });
    }
    return { deactivated: true, username: clean };
  },
});

export const getAccountByUsernameInternal = internalQuery({
  args: { username: v.string() },
  handler: async (ctx, args) => {
    const clean = args.username.trim().toLowerCase();
    return await ctx.db
      .query("admin_web_accounts")
      .withIndex("by_username", (q) => q.eq("username", clean))
      .unique();
  },
});

export const recordFailedLoginInternal = internalMutation({
  args: { accountId: v.id("admin_web_accounts") },
  handler: async (ctx, args) => {
    const acc = await ctx.db.get(args.accountId);
    if (!acc) return;
    const nextAttempts = acc.failedAttempts + 1;
    const now = Date.now();
    await ctx.db.patch(acc._id, {
      failedAttempts: nextAttempts,
      lockedUntil:
        nextAttempts >= MAX_FAILED_ATTEMPTS ? now + LOCKOUT_DURATION_MS : acc.lockedUntil,
      updatedAt: now,
    });
  },
});

export const createWebSessionInternal = internalMutation({
  args: {
    accountId: v.id("admin_web_accounts"),
    tokenHash: v.string(),
  },
  handler: async (ctx, args) => {
    const acc = await ctx.db.get(args.accountId);
    if (!acc || !acc.isActive) {
      throw new ConvexError("FORBIDDEN: Admin account inactive.");
    }
    const now = Date.now();
    await ctx.db.patch(acc._id, {
      failedAttempts: 0,
      lockedUntil: undefined,
      updatedAt: now,
    });
    const expiresAt = now + SESSION_TTL_MS;
    await ctx.db.insert("admin_web_sessions", {
      tokenHash: args.tokenHash,
      accountId: acc._id,
      username: acc.username,
      displayName: acc.displayName,
      createdAt: now,
      expiresAt,
    });
    return {
      username: acc.username,
      displayName: acc.displayName,
      role: acc.role ?? "super_admin",
      expiresAt,
    };
  },
});

export const createOtpChallengeInternal = internalMutation({
  args: {
    accountId: v.id("admin_web_accounts"),
    challengeTokenHash: v.string(),
    destinationEmail: v.string(),
    otpSalt: v.string(),
    otpCodeHash: v.string(),
  },
  handler: async (ctx, args) => {
    const acc = await ctx.db.get(args.accountId);
    if (!acc || !acc.isActive) {
      throw new ConvexError("FORBIDDEN: Admin account inactive.");
    }
    const now = Date.now();
    // Invalidate any prior active OTP challenges for this admin account
    const existing = await ctx.db
      .query("admin_web_otp_challenges")
      .withIndex("by_account", (q) => q.eq("accountId", acc._id))
      .collect();
    for (const row of existing) {
      if (!row.consumedAt) {
        await ctx.db.patch(row._id, { consumedAt: now });
      }
    }
    // Password succeeded, so clear password failure counter
    await ctx.db.patch(acc._id, {
      failedAttempts: 0,
      lockedUntil: undefined,
      updatedAt: now,
    });
    const expiresAt = now + OTP_TTL_MS;
    await ctx.db.insert("admin_web_otp_challenges", {
      challengeTokenHash: args.challengeTokenHash,
      accountId: acc._id,
      username: acc.username,
      destinationEmail: args.destinationEmail.trim().toLowerCase(),
      otpSalt: args.otpSalt,
      otpCodeHash: args.otpCodeHash,
      failedAttempts: 0,
      resendCount: 0,
      lastSentAt: now,
      expiresAt,
      createdAt: now,
    });
    return { expiresAt };
  },
});

export const getOtpChallengeByHashInternal = internalQuery({
  args: { challengeTokenHash: v.string() },
  handler: async (ctx, args) => {
    const challenge = await ctx.db
      .query("admin_web_otp_challenges")
      .withIndex("by_challenge_hash", (q) =>
        q.eq("challengeTokenHash", args.challengeTokenHash)
      )
      .unique();
    if (!challenge) return null;
    const acc = await ctx.db.get(challenge.accountId);
    if (!acc || !acc.isActive) return null;
    return {
      _id: challenge._id,
      accountId: challenge.accountId,
      username: acc.username,
      displayName: acc.displayName,
      role: acc.role ?? "super_admin",
      destinationEmail: challenge.destinationEmail,
      otpSalt: challenge.otpSalt,
      otpCodeHash: challenge.otpCodeHash,
      failedAttempts: challenge.failedAttempts,
      resendCount: challenge.resendCount,
      lastSentAt: challenge.lastSentAt,
      expiresAt: challenge.expiresAt,
      consumedAt: challenge.consumedAt,
      accountLockedUntil: acc.lockedUntil,
    };
  },
});

export const recordFailedOtpAttemptInternal = internalMutation({
  args: { challengeId: v.id("admin_web_otp_challenges") },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.challengeId);
    if (!row || row.consumedAt) {
      return { remainingAttempts: 0, burned: true };
    }
    const nextAttempts = row.failedAttempts + 1;
    const burned = nextAttempts >= MAX_OTP_ATTEMPTS;
    await ctx.db.patch(row._id, {
      failedAttempts: nextAttempts,
      consumedAt: burned ? Date.now() : undefined,
    });
    return {
      remainingAttempts: Math.max(0, MAX_OTP_ATTEMPTS - nextAttempts),
      burned,
    };
  },
});

export const rotateOtpChallengeInternal = internalMutation({
  args: {
    challengeId: v.id("admin_web_otp_challenges"),
    otpSalt: v.string(),
    otpCodeHash: v.string(),
  },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.challengeId);
    const now = Date.now();
    if (!row || row.consumedAt || row.expiresAt <= now) {
      throw new ConvexError("EXPIRED: OTP session expired. Please sign in again.");
    }
    if (row.resendCount >= MAX_OTP_RESENDS) {
      throw new ConvexError(
        "RATE_LIMITED: Maximum resend limit reached. Please restart sign-in."
      );
    }
    if (now - row.lastSentAt < OTP_RESEND_COOLDOWN_MS) {
      const waitSec = Math.ceil(
        (OTP_RESEND_COOLDOWN_MS - (now - row.lastSentAt)) / 1000
      );
      throw new ConvexError(
        `RATE_LIMITED: Please wait ${waitSec}s before requesting a new code.`
      );
    }
    const expiresAt = now + OTP_TTL_MS;
    await ctx.db.patch(row._id, {
      otpSalt: args.otpSalt,
      otpCodeHash: args.otpCodeHash,
      failedAttempts: 0,
      resendCount: row.resendCount + 1,
      lastSentAt: now,
      expiresAt,
    });
    return { expiresAt };
  },
});

/**
 * Atomically consumes a verified single-use OTP challenge and issues an
 * 8-hour HttpOnly session (immune to concurrent OTP replay races).
 */
export const consumeOtpAndCreateSessionInternal = internalMutation({
  args: {
    challengeId: v.id("admin_web_otp_challenges"),
    tokenHash: v.string(),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const challenge = await ctx.db.get(args.challengeId);
    if (
      !challenge ||
      challenge.consumedAt !== undefined ||
      challenge.expiresAt <= now ||
      challenge.failedAttempts >= MAX_OTP_ATTEMPTS
    ) {
      throw new ConvexError("INVALID_OTP: Verification code expired or already used.");
    }
    const acc = await ctx.db.get(challenge.accountId);
    if (!acc || !acc.isActive) {
      throw new ConvexError("FORBIDDEN: Admin account inactive.");
    }

    await ctx.db.patch(challenge._id, { consumedAt: now });
    await ctx.db.patch(acc._id, {
      failedAttempts: 0,
      lockedUntil: undefined,
      updatedAt: now,
    });

    const expiresAt = now + SESSION_TTL_MS;
    await ctx.db.insert("admin_web_sessions", {
      tokenHash: args.tokenHash,
      accountId: acc._id,
      username: acc.username,
      displayName: acc.displayName,
      createdAt: now,
      expiresAt,
    });

    return {
      username: acc.username,
      displayName: acc.displayName,
      role: acc.role ?? "super_admin",
      expiresAt,
    };
  },
});

export const validateWebSessionInternal = internalQuery({
  args: { tokenHash: v.string() },
  handler: async (ctx, args) => {
    const session = await ctx.db
      .query("admin_web_sessions")
      .withIndex("by_token_hash", (q) => q.eq("tokenHash", args.tokenHash))
      .unique();
    if (!session || session.revokedAt || session.expiresAt < Date.now()) {
      return null;
    }
    const acc = await ctx.db.get(session.accountId);
    if (!acc || !acc.isActive) return null;
    return {
      sessionId: session._id,
      accountId: acc._id,
      username: acc.username,
      displayName: acc.displayName,
      role: acc.role ?? "super_admin",
      expiresAt: session.expiresAt,
    };
  },
});

export const listWebAdminStaffInternal = internalQuery({
  args: {},
  handler: async (ctx) => {
    const accounts = await ctx.db.query("admin_web_accounts").order("desc").collect();
    // STRICT SECURITY: NEVER project passwordHash or passwordSalt!
    return accounts.map((a) => ({
      _id: a._id,
      username: a.username,
      displayName: a.displayName,
      role: a.role ?? "super_admin",
      isActive: a.isActive,
      createdByUsername: a.createdByUsername ?? "owner",
      createdAt: a.createdAt,
    }));
  },
});

export const toggleWebAdminStaffStatusInternal = internalMutation({
  args: {
    targetAccountId: v.id("admin_web_accounts"),
    actorAccountId: v.id("admin_web_accounts"),
    isActive: v.boolean(),
  },
  handler: async (ctx, args) => {
    if (args.targetAccountId === args.actorAccountId) {
      throw new ConvexError("FORBIDDEN: You cannot deactivate your own admin login.");
    }
    const acc = await ctx.db.get(args.targetAccountId);
    if (!acc) throw new ConvexError("NOT_FOUND: Admin staff account not found.");
    const now = Date.now();
    await ctx.db.patch(acc._id, {
      isActive: args.isActive,
      failedAttempts: 0,
      lockedUntil: undefined,
      updatedAt: now,
    });
    if (!args.isActive) {
      const sessions = await ctx.db
        .query("admin_web_sessions")
        .withIndex("by_account", (q) => q.eq("accountId", acc._id))
        .collect();
      for (const s of sessions) {
        if (!s.revokedAt) await ctx.db.patch(s._id, { revokedAt: now });
      }
    }
    return { accountId: acc._id, username: acc.username, isActive: args.isActive };
  },
});

export const revokeWebSessionInternal = internalMutation({
  args: { tokenHash: v.string() },
  handler: async (ctx, args) => {
    const session = await ctx.db
      .query("admin_web_sessions")
      .withIndex("by_token_hash", (q) => q.eq("tokenHash", args.tokenHash))
      .unique();
    if (session && !session.revokedAt) {
      await ctx.db.patch(session._id, { revokedAt: Date.now() });
    }
  },
});

export const updateAdminPasswordInternal = internalMutation({
  args: {
    accountId: v.id("admin_web_accounts"),
    newUsername: v.optional(v.string()),
    newDisplayName: v.optional(v.string()),
    newSalt: v.string(),
    newHash: v.string(),
  },
  handler: async (ctx, args) => {
    const acc = await ctx.db.get(args.accountId);
    if (!acc) throw new ConvexError("NOT_FOUND: Admin account not found.");
    const nextUsername = args.newUsername?.trim().toLowerCase() || acc.username;
    if (nextUsername !== acc.username) {
      const collision = await ctx.db
        .query("admin_web_accounts")
        .withIndex("by_username", (q) => q.eq("username", nextUsername))
        .unique();
      if (collision) {
        throw new ConvexError("VALIDATION_ERROR: That admin username is already taken.");
      }
    }
    await ctx.db.patch(acc._id, {
      username: nextUsername,
      email: isValidEmailAddress(nextUsername) ? nextUsername : acc.email,
      displayName: args.newDisplayName?.trim() || acc.displayName,
      passwordSalt: args.newSalt,
      passwordHash: args.newHash,
      failedAttempts: 0,
      lockedUntil: undefined,
      updatedAt: Date.now(),
    });
    return { username: nextUsername, displayName: args.newDisplayName?.trim() || acc.displayName };
  },
});

// ================= INTERNAL ADMIN DASHBOARD QUERIES & MUTATIONS =================

export const getWebAdminOverviewInternal = internalQuery({
  args: {},
  handler: async (ctx) => {
    const [profiles, restaurants, orders, payments, holds] = await Promise.all([
      ctx.db.query("profiles").collect(),
      ctx.db.query("restaurants").collect(),
      ctx.db.query("orders").collect(),
      ctx.db.query("payments").collect(),
      ctx.db.query("escrow_holds").collect(),
    ]);

    const succeededPayments = payments.filter((p) => p.status === "succeeded");
    const totalVolumeMinor = succeededPayments.reduce(
      (sum, p) => sum + p.amountMinor,
      0
    );
    const totalHeldMinor = holds
      .filter((h) => h.status === "held" || h.status === "delivery_proof_submitted")
      .reduce((sum, h) => sum + h.grossAmountMinor, 0);
    const totalReleasedMinor = holds
      .filter((h) => h.status === "released")
      .reduce((sum, h) => sum + h.merchantNetMinor, 0);
    const totalRefundedMinor = holds
      .filter((h) => h.status === "refunded")
      .reduce((sum, h) => sum + (h.customerRefundedMinor ?? h.grossAmountMinor), 0);
    const totalPlatformFeeMinor = holds.reduce(
      (sum, h) => sum + (h.platformFeeMinor ?? 0),
      0
    );

    return {
      totalUsers: profiles.filter((p) => !p.isDemoSeed).length,
      totalRestaurants: restaurants.length,
      demoRestaurantsCount: restaurants.filter((r) => r.isDemoSeed === true).length,
      pendingRestaurants: restaurants.filter((r) => r.verificationStatus === "pending").length,
      approvedRestaurants: restaurants.filter((r) => r.verificationStatus === "approved").length,
      totalOrders: orders.length,
      paidOrdersCount: orders.filter((o) => o.paymentStatus === "paid").length,
      totalRevenueMinor: totalVolumeMinor,
      totalPlatformFeeMinor,
      totalHeldMinor,
      totalReleasedMinor,
      totalRefundedMinor,
      openDisputesCount: holds.filter((h) => h.status === "disputed").length,
    };
  },
});

export const listWebAdminRestaurantsInternal = internalQuery({
  args: {},
  handler: async (ctx) => {
    return await ctx.db.query("restaurants").order("desc").take(200);
  },
});

export const reviewWebAdminRestaurantInternal = internalMutation({
  args: {
    restaurantId: v.id("restaurants"),
    decision: v.union(
      v.literal("approved"),
      v.literal("rejected"),
      v.literal("suspended"),
      v.literal("pending")
    ),
    notes: v.optional(v.string()),
    adminUsername: v.string(),
  },
  handler: async (ctx, args) => {
    const restaurant = await ctx.db.get(args.restaurantId);
    if (!restaurant) throw new ConvexError("NOT_FOUND: Restaurant not found.");

    const now = Date.now();
    await ctx.db.patch(args.restaurantId, {
      verificationStatus: args.decision,
      verificationNotes: args.notes?.trim(),
      verifiedAt: now,
      updatedAt: now,
    });

    if (restaurant.businessId) {
      await ctx.db.patch(restaurant.businessId, {
        verificationStatus: args.decision,
        verificationNotes: args.notes?.trim(),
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

    await ctx.db.insert("audit_logs", {
      actorProfileId: restaurant.ownerProfileId,
      action: `web_admin.restaurant_${args.decision}`,
      entityType: "restaurants",
      entityId: String(restaurant._id),
      metadataJson: JSON.stringify({
        adminUsername: args.adminUsername,
        notes: args.notes,
      }),
      createdAt: now,
    });

    return await ctx.db.get(args.restaurantId);
  },
});

export const getWebAdminEscrowInternal = internalQuery({
  args: {},
  handler: async (ctx) => {
    const holds = await ctx.db.query("escrow_holds").order("desc").take(150);
    const enriched = await Promise.all(
      holds.map(async (h) => {
        const rest = await ctx.db.get(h.restaurantId);
        return {
          ...h,
          deliveryConfirmationCode: undefined,
          restaurantName: rest?.name ?? "Restaurant",
        };
      })
    );
    return {
      holds: enriched,
      totalHeldMinor: holds
        .filter((h) => h.status === "held" || h.status === "delivery_proof_submitted")
        .reduce((s, h) => s + h.grossAmountMinor, 0),
      totalReleasedMinor: holds
        .filter((h) => h.status === "released")
        .reduce((s, h) => s + h.merchantNetMinor, 0),
      totalRefundedMinor: holds
        .filter((h) => h.status === "refunded")
        .reduce((s, h) => s + (h.customerRefundedMinor ?? h.grossAmountMinor), 0),
      openDisputesCount: holds.filter((h) => h.status === "disputed").length,
    };
  },
});

export const resolveWebAdminEscrowInternal = internalMutation({
  args: {
    escrowId: v.id("escrow_holds"),
    decision: v.union(
      v.literal("release_to_merchant"),
      v.literal("refund_customer"),
      v.literal("partial_split")
    ),
    merchantShareMinor: v.optional(v.number()),
    notes: v.string(),
    adminUsername: v.string(),
  },
  handler: async (ctx, args) => {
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
      throw new ConvexError("VALIDATION_ERROR: Resolution notes required.");
    }
    const now = Date.now();
    const wallet = await ctx.db
      .query("merchant_wallets")
      .withIndex("by_restaurant", (q) => q.eq("restaurantId", escrow.restaurantId))
      .unique();

    let nextStatus: "released" | "refunded" = "released";
    let merchantPayout = 0;
    let customerRefund = 0;

    if (args.decision === "release_to_merchant") {
      nextStatus = "released";
      merchantPayout = escrow.merchantNetMinor;
    } else if (args.decision === "refund_customer") {
      nextStatus = "refunded";
      merchantPayout = 0;
      customerRefund = escrow.grossAmountMinor;
    } else {
      nextStatus = "released";
      merchantPayout = Math.max(
        0,
        Math.min(
          escrow.merchantNetMinor,
          args.merchantShareMinor ?? Math.round(escrow.merchantNetMinor * 0.8)
        )
      );
      customerRefund = Math.max(0, escrow.grossAmountMinor - merchantPayout);
    }

    await ctx.db.patch(escrow._id, {
      status: nextStatus,
      customerRefundedMinor: customerRefund > 0 ? customerRefund : undefined,
      resolutionNotes: `[Web Admin ${args.adminUsername}] ${args.notes.trim()}`,
      releasedAt: merchantPayout > 0 ? now : undefined,
      updatedAt: now,
    });

    if (wallet) {
      await ctx.db.patch(wallet._id, {
        heldEscrowMinor: Math.max(
          0,
          wallet.heldEscrowMinor - escrow.merchantNetMinor
        ),
        availableBalanceMinor: wallet.availableBalanceMinor + merchantPayout,
        totalReleasedMinor: wallet.totalReleasedMinor + merchantPayout,
        updatedAt: now,
      });
    }

    await ctx.db.insert("audit_logs", {
      actorProfileId: escrow.customerProfileId,
      action: `web_admin.escrow_${args.decision}`,
      entityType: "escrow_holds",
      entityId: String(escrow._id),
      metadataJson: JSON.stringify({
        adminUsername: args.adminUsername,
        merchantPayout,
        notes: args.notes.trim(),
      }),
      createdAt: now,
    });

    return { escrowId: escrow._id, status: nextStatus, merchantPayout };
  },
});

export const listWebAdminOrdersInternal = internalQuery({
  args: {},
  handler: async (ctx) => {
    const orders = await ctx.db.query("orders").order("desc").take(120);
    return await Promise.all(
      orders.map(async (o) => {
        const rest = await ctx.db.get(o.restaurantId);
        return {
          ...o,
          deliveryConfirmationCode: undefined,
          restaurantName: rest?.name ?? "Restaurant",
        };
      })
    );
  },
});

export const listWebAdminUsersInternal = internalQuery({
  args: {},
  handler: async (ctx) => {
    return await ctx.db.query("profiles").order("desc").take(200);
  },
});

export const updateWebAdminUserStatusInternal = internalMutation({
  args: {
    profileId: v.id("profiles"),
    status: v.union(v.literal("active"), v.literal("suspended")),
    reason: v.optional(v.string()),
    adminUsername: v.string(),
  },
  handler: async (ctx, args) => {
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
        subject: `ChopPay Account Status Update: ${args.status.toUpperCase()}`,
        textBody: `Your ChopPay account status has been updated to ${args.status.toUpperCase()}.${args.reason ? ` Reason: ${args.reason}` : ""}`,
        htmlBody: `<h2>ChopPay Account Status Update</h2><p>Your account status is now <strong>${args.status.toUpperCase()}</strong>.</p>${args.reason ? `<p>Reason: ${args.reason}</p>` : ""}`,
      });
    }
    await ctx.db.insert("audit_logs", {
      actorProfileId: target._id,
      action: `web_admin.user_${args.status}`,
      entityType: "profiles",
      entityId: String(target._id),
      metadataJson: JSON.stringify({
        adminUsername: args.adminUsername,
        reason: args.reason,
      }),
      createdAt: now,
    });
    return { profileId: target._id, status: args.status };
  },
});

export const getWebAdminGovernanceInternal = internalQuery({
  args: {},
  handler: async (ctx) => {
    const [txns, emails, logs] = await Promise.all([
      ctx.db.query("transactions").order("desc").take(60),
      ctx.db.query("email_outbox").order("desc").take(40),
      ctx.db.query("audit_logs").withIndex("by_created_at").order("desc").take(50),
    ]);
    return { txns, emails, logs };
  },
});

export const getFinanceAnalyticsInternal = internalQuery({
  args: {
    range: v.optional(
      v.union(
        v.literal("1d"),
        v.literal("7d"),
        v.literal("30d"),
        v.literal("365d"),
        v.literal("all")
      )
    ),
  },
  handler: async (ctx, args) => {
    const range = args.range ?? "30d";
    const now = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;
    const nowDate = new Date(now);
    const todayStartMs = Date.UTC(
      nowDate.getUTCFullYear(),
      nowDate.getUTCMonth(),
      nowDate.getUTCDate()
    );
    const monthStartMs = Date.UTC(
      nowDate.getUTCFullYear(),
      nowDate.getUTCMonth(),
      1
    );
    const yearStartMs = Date.UTC(nowDate.getUTCFullYear(), 0, 1);
    const cutoff =
      range === "1d"
        ? todayStartMs
        : range === "7d"
          ? now - 7 * dayMs
          : range === "30d"
            ? monthStartMs
            : range === "365d"
              ? yearStartMs
              : 0;

    const [payments, holds, settingsRow] = await Promise.all([
      ctx.db.query("payments").collect(),
      ctx.db.query("escrow_holds").collect(),
      ctx.db
        .query("platform_settings")
        .withIndex("by_key", (q) => q.eq("key", "finance_config"))
        .unique(),
    ]);

    const succeeded = payments.filter(
      (p) => p.status === "succeeded" && p.createdAt >= cutoff
    );
    const holdsInRange = holds.filter((h) => h.createdAt >= cutoff);

    const grossVolumeMinor = succeeded.reduce((s, p) => s + p.amountMinor, 0);
    const orderFeeEarningsMinor = holdsInRange.reduce(
      (s, h) => s + (h.platformFeeMinor ?? 0),
      0
    );
    const registrationEarningsMinor = succeeded
      .filter((p) => p.transactionReference.startsWith("REG-"))
      .reduce((s, p) => s + p.amountMinor, 0);
    const totalChopPayEarningsMinor =
      orderFeeEarningsMinor + registrationEarningsMinor;

    // Channel breakdown for Pie/Donut Chart
    const channelTotals: Record<string, number> = {
      orange_money: 0,
      afrimoney: 0,
      q_money: 0,
      monime_checkout: 0,
    };
    for (const p of succeeded) {
      const ch = p.paymentChannel ?? "monime_checkout";
      if (ch in channelTotals) {
        channelTotals[ch] += p.amountMinor;
      } else {
        channelTotals.monime_checkout += p.amountMinor;
      }
    }

    // Time-series buckets for Bar Chart
    const bucketCount = range === "1d" ? 6 : range === "7d" ? 7 : range === "30d" ? 10 : 12;
    const spanMs =
      range === "1d"
        ? dayMs
        : range === "7d"
          ? 7 * dayMs
          : range === "30d"
            ? 30 * dayMs
            : 365 * dayMs;
    const startTs = now - spanMs;
    const stepMs = spanMs / bucketCount;
    const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const series = Array.from({ length: bucketCount }, (_, i) => {
      const bStart = startTs + i * stepMs;
      const bEnd = bStart + stepMs;
      const d = new Date(bEnd);
      const label =
        range === "1d"
          ? `${String(d.getUTCHours()).padStart(2, "0")}h`
          : range === "365d" || range === "all"
            ? monthNames[d.getUTCMonth()]
            : `${d.getUTCDate()} ${monthNames[d.getUTCMonth()]}`;
      const vol = succeeded
        .filter((p) => p.createdAt >= bStart && p.createdAt < bEnd)
        .reduce((s, p) => s + p.amountMinor, 0);
      const orderFee = holdsInRange
        .filter((h) => h.createdAt >= bStart && h.createdAt < bEnd)
        .reduce((s, h) => s + (h.platformFeeMinor ?? 0), 0);
      const regFee = succeeded
        .filter(
          (p) =>
            p.transactionReference.startsWith("REG-") &&
            p.createdAt >= bStart &&
            p.createdAt < bEnd
        )
        .reduce((s, p) => s + p.amountMinor, 0);
      return { label, volumeMinor: vol, earningsMinor: orderFee + regFee };
    });

    const recentPaymentsRaw = [...payments]
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 50);
    const recentPayments = await Promise.all(
      recentPaymentsRaw.map(async (p) => {
        const customer = await ctx.db.get(p.customerProfileId);
        const restaurant = p.restaurantId
          ? await ctx.db.get(p.restaurantId)
          : null;
        const refundRow =
          p.status === "refunded" || p.status === "partially_refunded"
            ? await ctx.db
                .query("refunds")
                .withIndex("by_payment", (q) => q.eq("paymentId", p._id))
                .order("desc")
                .first()
            : null;
        const isReg = p.transactionReference.startsWith("REG-");
        const subCycleMs = 30 * dayMs;
        const subExpiresAt = isReg ? p.createdAt + subCycleMs : undefined;
        const subDaysRemaining =
          isReg && p.status === "succeeded" && subExpiresAt
            ? Math.max(0, Math.ceil((subExpiresAt - now) / dayMs))
            : undefined;
        return {
          _id: p._id,
          transactionReference: p.transactionReference,
          purpose: isReg ? "Monthly Subscription" : p.tableSessionId ? "Table QR Bill" : "Food Order",
          paymentMethodLabel: p.paymentMethodLabel,
          paymentChannel: p.paymentChannel ?? "monime_checkout",
          amountMinor: p.amountMinor,
          currencyCode: p.currencyCode,
          status: p.status,
          refundId: refundRow?._id,
          refundStatus: refundRow?.status,
          providerRefundId: refundRow?.providerRefundId,
          subscriptionDaysRemaining: subDaysRemaining,
          subscriptionExpiresAt: subExpiresAt,
          customerName: customer?.fullName ?? customer?.email ?? "User",
          restaurantName: restaurant?.name ?? (isReg ? p.paymentMethodLabel.replace(/^Business Registration — /, "") : "ChopPay"),
          createdAt: p.createdAt,
        };
      })
    );

    // Quick multi-horizon summary (Today since 00:00 GMT / 7d / 30d / 1y)
    const sumSince = (since: number) => {
      const orderFeeMinor = holds
        .filter((h) => h.createdAt >= since)
        .reduce((s, h) => s + (h.platformFeeMinor ?? 0), 0);
      const registrationMinor = payments
        .filter(
          (p) =>
            p.status === "succeeded" &&
            p.createdAt >= since &&
            p.transactionReference.startsWith("REG-")
        )
        .reduce((s, p) => s + p.amountMinor, 0);
      return {
        volumeMinor: payments
          .filter((p) => p.status === "succeeded" && p.createdAt >= since)
          .reduce((s, p) => s + p.amountMinor, 0),
        orderFeeMinor,
        registrationMinor,
        earningsMinor: orderFeeMinor + registrationMinor,
      };
    };

    return {
      range,
      grossVolumeMinor,
      orderFeeEarningsMinor,
      registrationEarningsMinor,
      totalChopPayEarningsMinor,
      succeededCount: succeeded.length,
      horizons: {
        day: sumSince(todayStartMs),
        week: sumSince(now - 7 * dayMs),
        month: sumSince(monthStartMs),
        year: sumSince(yearStartMs),
      },
      channels: [
        { key: "orange_money", label: "Orange Money (m17)", amountMinor: channelTotals.orange_money, color: "#FF6B00" },
        { key: "afrimoney", label: "AfriMoney (m18)", amountMinor: channelTotals.afrimoney, color: "#7B2CBF" },
        { key: "q_money", label: "Q Money (m13)", amountMinor: channelTotals.q_money, color: "#0096C7" },
        { key: "monime_checkout", label: "Hosted Checkout", amountMinor: channelTotals.monime_checkout, color: "#1EB53A" },
      ],
      series,
      recentPayments,
      settings: {
        businessRegistrationFeeMinor: settingsRow?.businessRegistrationFeeMinor ?? 0,
        platformServiceFeeBps: settingsRow?.platformServiceFeeBps ?? 150,
        currencyCode: settingsRow?.currencyCode ?? "SLE",
        updatedByAdmin: settingsRow?.updatedByAdmin ?? "default",
        updatedAt: settingsRow?.updatedAt ?? now,
      },
    };
  },
});

export const updateFinanceSettingsInternal = internalMutation({
  args: {
    businessRegistrationFeeMinor: v.number(),
    platformServiceFeeBps: v.optional(v.number()),
    adminUsername: v.string(),
  },
  handler: async (ctx, args) => {
    const cleanRegFee = Math.round(args.businessRegistrationFeeMinor);
    if (!Number.isFinite(cleanRegFee) || cleanRegFee < 0 || cleanRegFee > 100_000_000) {
      throw new ConvexError(
        "VALIDATION_ERROR: Business registration fee must be between NLe 0 and NLe 1,000,000."
      );
    }
    const cleanBps =
      args.platformServiceFeeBps !== undefined
        ? Math.round(args.platformServiceFeeBps)
        : 150;
    if (cleanBps < 0 || cleanBps > 2000) {
      throw new ConvexError(
        "VALIDATION_ERROR: Platform service fee must be between 0% and 20%."
      );
    }

    const now = Date.now();
    const existing = await ctx.db
      .query("platform_settings")
      .withIndex("by_key", (q) => q.eq("key", "finance_config"))
      .unique();

    if (existing) {
      await ctx.db.patch(existing._id, {
        businessRegistrationFeeMinor: cleanRegFee,
        platformServiceFeeBps: cleanBps,
        updatedByAdmin: args.adminUsername,
        updatedAt: now,
      });
    } else {
      await ctx.db.insert("platform_settings", {
        key: "finance_config",
        businessRegistrationFeeMinor: cleanRegFee,
        platformServiceFeeBps: cleanBps,
        currencyCode: "SLE",
        updatedByAdmin: args.adminUsername,
        updatedAt: now,
      });
    }

    return {
      businessRegistrationFeeMinor: cleanRegFee,
      platformServiceFeeBps: cleanBps,
      currencyCode: "SLE",
      updatedByAdmin: args.adminUsername,
      updatedAt: now,
    };
  },
});

/**
 * Refunds any succeeded payment (including Business Registration / Subscription fees,
 * food orders, or table QR bills) from the Finance & Treasury or Super Admin dashboard.
 */
export const refundWebAdminPaymentInternal = internalMutation({
  args: {
    paymentId: v.id("payments"),
    reason: v.string(),
    adminUsername: v.string(),
  },
  handler: async (ctx, args) => {
    const payment = await ctx.db.get(args.paymentId);
    if (!payment) {
      throw new ConvexError("NOT_FOUND: Payment record not found.");
    }
    if (
      payment.status !== "succeeded" &&
      payment.status !== "partially_refunded"
    ) {
      throw new ConvexError(
        `INVALID_STATE: Only succeeded payments can be refunded (current status: ${payment.status}).`
      );
    }
    const cleanReason = args.reason.trim();
    if (cleanReason.length < 3) {
      throw new ConvexError("VALIDATION_ERROR: Please enter a refund reason.");
    }

    const now = Date.now();
    const alreadyRefunded = payment.refundedAmountMinor ?? 0;
    const refundAmountMinor = Math.max(0, payment.amountMinor - alreadyRefunded);
    if (refundAmountMinor <= 0) {
      throw new ConvexError("INVALID_STATE: Payment is already fully refunded.");
    }

    const refundId = await ctx.db.insert("refunds", {
      paymentId: payment._id,
      orderId: payment.orderId,
      requestedByProfileId: payment.customerProfileId,
      amountMinor: refundAmountMinor,
      currencyCode: payment.currencyCode,
      reason: `[Web Admin ${args.adminUsername}] ${cleanReason}`,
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

    if (payment.orderId) {
      await ctx.db.patch(payment.orderId, {
        paymentStatus: "refunded",
        escrowStatus: "refunded",
        updatedAt: now,
      });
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
          customerRefundedMinor: refundAmountMinor,
          resolutionNotes: `[Web Admin ${args.adminUsername}] ${cleanReason}`,
          updatedAt: now,
        });
        if (payment.restaurantId) {
          const wallet = await ctx.db
            .query("merchant_wallets")
            .withIndex("by_restaurant", (q) =>
              q.eq("restaurantId", payment.restaurantId!)
            )
            .unique();
          if (wallet) {
            await ctx.db.patch(wallet._id, {
              heldEscrowMinor: Math.max(
                0,
                wallet.heldEscrowMinor - escrow.merchantNetMinor
              ),
              updatedAt: now,
            });
          }
        }
      }
    }

    const customer = await ctx.db.get(payment.customerProfileId);
    if (customer) {
      await ctx.db.insert("notifications", {
        profileId: customer._id,
        type: "payment",
        title: "Refund Issued by ChopPay",
        body: `Your payment ${payment.transactionReference} of NLe ${(refundAmountMinor / 100).toFixed(2)} has been refunded. Reason: ${cleanReason}`,
        relatedId: refundId,
        isRead: false,
        createdAt: now,
      });
      if (customer.email) {
        await ctx.scheduler.runAfter(0, internal.emailOutbox.enqueueEmail, {
          dedupeKey: `admin_refund_${refundId}`,
          toEmail: customer.email,
          templateType: "refund_notification",
          subject: `ChopPay Refund Confirmation — ${payment.transactionReference}`,
          textBody: `Your payment of NLe ${(refundAmountMinor / 100).toFixed(2)} (Ref: ${payment.transactionReference}) has been refunded by ChopPay Finance. Reason: ${cleanReason}`,
          htmlBody: `<h2>ChopPay Refund Confirmation</h2><p><strong>Reference:</strong> ${payment.transactionReference}</p><p><strong>Refunded Amount:</strong> NLe ${(refundAmountMinor / 100).toFixed(2)}</p><p><strong>Reason:</strong> ${cleanReason}</p>`,
        });
      }
    }

    await ctx.db.insert("audit_logs", {
      actorProfileId: payment.customerProfileId,
      action: "web_admin.payment_refunded",
      entityType: "payments",
      entityId: String(payment._id),
      metadataJson: JSON.stringify({
        adminUsername: args.adminUsername,
        transactionReference: payment.transactionReference,
        refundId,
        refundAmountMinor,
        reason: cleanReason,
      }),
      createdAt: now,
    });

    return {
      refundId,
      paymentId: payment._id,
      transactionReference: payment.transactionReference,
      refundAmountMinor,
      currencyCode: payment.currencyCode,
      isSimulated: payment.isSimulated,
      reason: cleanReason,
      status: "refunded",
    };
  },
});

export const getRefundByIdInternal = internalQuery({
  args: { refundId: v.id("refunds") },
  handler: async (ctx, args) => {
    return await ctx.db.get(args.refundId);
  },
});

/**
 * Permanently deletes a mobile user profile and their onboarding/merchant setup
 * so the user can sign in again and re-register cleanly from scratch.
 * Immutable financial ledger records (`payments`, `transactions`, `audit_logs`)
 * are preserved for accounting compliance.
 */
export const deleteWebAdminUserInternal = internalMutation({
  args: {
    profileId: v.id("profiles"),
    reason: v.optional(v.string()),
    adminUsername: v.string(),
  },
  handler: async (ctx, args) => {
    const profile = await ctx.db.get(args.profileId);
    if (!profile) {
      throw new ConvexError("NOT_FOUND: Mobile user profile not found.");
    }
    if (profile.accountType === "admin") {
      throw new ConvexError(
        "FORBIDDEN: Administrator profiles cannot be deleted here."
      );
    }

    // 1. Delete staff links
    const staffLinks = await ctx.db
      .query("restaurant_staff")
      .withIndex("by_profile", (q) => q.eq("profileId", profile._id))
      .collect();
    for (const s of staffLinks) {
      await ctx.db.delete(s._id);
    }

    // 2. Delete owned restaurants & their nested setup records
    const ownedRestaurants = await ctx.db
      .query("restaurants")
      .withIndex("by_owner", (q) => q.eq("ownerProfileId", profile._id))
      .collect();
    for (const r of ownedRestaurants) {
      const [locs, tables, rStaff, foodCats, items, addons] = await Promise.all([
        ctx.db.query("restaurant_locations").withIndex("by_restaurant", (q) => q.eq("restaurantId", r._id)).collect(),
        ctx.db.query("restaurant_tables").withIndex("by_restaurant", (q) => q.eq("restaurantId", r._id)).collect(),
        ctx.db.query("restaurant_staff").withIndex("by_restaurant", (q) => q.eq("restaurantId", r._id)).collect(),
        ctx.db.query("food_categories").withIndex("by_restaurant", (q) => q.eq("restaurantId", r._id)).collect(),
        ctx.db.query("food_items").withIndex("by_restaurant", (q) => q.eq("restaurantId", r._id)).collect(),
        ctx.db.query("food_addons").withIndex("by_restaurant", (q) => q.eq("restaurantId", r._id)).collect(),
      ]);
      for (const x of [...locs, ...tables, ...rStaff, ...foodCats, ...items, ...addons]) {
        await ctx.db.delete(x._id);
      }
      await ctx.db.delete(r._id);
    }

    // 3. Delete owned businesses
    const ownedBusinesses = await ctx.db
      .query("businesses")
      .withIndex("by_owner", (q) => q.eq("ownerProfileId", profile._id))
      .collect();
    for (const b of ownedBusinesses) {
      await ctx.db.delete(b._id);
    }

    // 4. Delete personal app state (carts, favourites, notifications, AI chats)
    const [carts, favs, notifs, aiConvs] = await Promise.all([
      ctx.db.query("carts").withIndex("by_customer", (q) => q.eq("customerProfileId", profile._id)).collect(),
      ctx.db.query("favourites").withIndex("by_customer", (q) => q.eq("customerProfileId", profile._id)).collect(),
      ctx.db.query("notifications").withIndex("by_profile", (q) => q.eq("profileId", profile._id)).collect(),
      ctx.db.query("ai_conversations").withIndex("by_customer", (q) => q.eq("customerProfileId", profile._id)).collect(),
    ]);
    for (const c of carts) {
      const cItems = await ctx.db
        .query("cart_items")
        .withIndex("by_cart", (q) => q.eq("cartId", c._id))
        .collect();
      for (const ci of cItems) await ctx.db.delete(ci._id);
      await ctx.db.delete(c._id);
    }
    for (const f of favs) await ctx.db.delete(f._id);
    for (const n of notifs) await ctx.db.delete(n._id);
    for (const conv of aiConvs) {
      const msgs = await ctx.db
        .query("ai_messages")
        .withIndex("by_conversation", (q) => q.eq("conversationId", conv._id))
        .collect();
      for (const m of msgs) await ctx.db.delete(m._id);
      await ctx.db.delete(conv._id);
    }

    // 5. Delete the profile itself so user can sign in & re-register fresh
    await ctx.db.delete(profile._id);

    await ctx.db.insert("audit_logs", {
      actorProfileId: undefined,
      action: "web_admin.user_deleted",
      entityType: "profiles",
      entityId: String(profile._id),
      metadataJson: JSON.stringify({
        adminUsername: args.adminUsername,
        deletedEmail: profile.email,
        deletedName: profile.fullName,
        deletedRestaurantsCount: ownedRestaurants.length,
        reason: args.reason?.trim() || "Account reset / removed by Super Admin",
      }),
      createdAt: Date.now(),
    });

    return {
      deleted: true,
      email: profile.email,
      fullName: profile.fullName,
      deletedRestaurantsCount: ownedRestaurants.length,
    };
  },
});

/**
 * Allows Super Admin or Support Admin to adjust any restaurant's delivery charge
 * (in minor units, e.g. 0 for Free Delivery, 2500 for NLe 25.00).
 */
export const updateWebAdminRestaurantDeliveryFeeInternal = internalMutation({
  args: {
    restaurantId: v.id("restaurants"),
    deliveryFeeMinor: v.number(),
    adminUsername: v.string(),
  },
  handler: async (ctx, args) => {
    const cleanFee = Math.round(args.deliveryFeeMinor);
    if (!Number.isFinite(cleanFee) || cleanFee < 0 || cleanFee > 10_000_000) {
      throw new ConvexError(
        "VALIDATION_ERROR: Delivery fee must be between NLe 0 and NLe 100,000."
      );
    }
    const restaurant = await ctx.db.get(args.restaurantId);
    if (!restaurant) {
      throw new ConvexError("NOT_FOUND: Restaurant not found.");
    }
    const now = Date.now();
    await ctx.db.patch(restaurant._id, {
      deliveryFeeMinor: cleanFee,
      updatedAt: now,
    });
    await ctx.db.insert("audit_logs", {
      actorProfileId: restaurant.ownerProfileId,
      action: "web_admin.restaurant_delivery_fee_updated",
      entityType: "restaurants",
      entityId: String(restaurant._id),
      metadataJson: JSON.stringify({
        adminUsername: args.adminUsername,
        restaurantName: restaurant.name,
        previousFeeMinor: restaurant.deliveryFeeMinor,
        newFeeMinor: cleanFee,
      }),
      createdAt: now,
    });
    return {
      restaurantId: restaurant._id,
      restaurantName: restaurant.name,
      deliveryFeeMinor: cleanFee,
    };
  },
});
