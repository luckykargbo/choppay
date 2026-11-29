import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { getConfiguredEnv } from "./lib/env";
import { renderChopPayAdminPortalHtml } from "./adminWebPortal";
import {
  constantTimeEqual,
  generateSixDigitOtp,
  isValidEmailAddress,
  maskEmailAddress,
  MAX_OTP_RESENDS,
  OTP_RESEND_COOLDOWN_MS,
  OTP_TTL_MS,
  pbkdf2HashHex,
  randomHex,
  sha256Hex,
} from "./adminWebAuth";
import { Id } from "./_generated/dataModel";

const http = httpRouter();

const ADMIN_COOKIE_NAME = "choppay_admin_session";

function parseCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return null;
}

function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

async function requireWebAdminSession(
  ctx: Parameters<Parameters<typeof httpAction>[0]>[0],
  request: Request
): Promise<{
  sessionId: Id<"admin_web_sessions">;
  accountId: Id<"admin_web_accounts">;
  username: string;
  displayName: string;
  role: "super_admin" | "support_admin" | "finance_admin";
} | null> {
  const token = parseCookie(request.headers.get("cookie"), ADMIN_COOKIE_NAME);
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  return (await ctx.runQuery(internal.adminWebAuth.validateWebSessionInternal, {
    tokenHash,
  })) as {
    sessionId: Id<"admin_web_sessions">;
    accountId: Id<"admin_web_accounts">;
    username: string;
    displayName: string;
    role: "super_admin" | "support_admin" | "finance_admin";
  } | null;
}

/**
 * Dedicated ChopPay Administrator Web Panel (`GET /admin`).
 * Uses Username + Password authentication (PBKDF2-SHA256 + HttpOnly Secure Cookie).
 */
const adminPortalHandler = httpAction(async () => {
  return new Response(renderChopPayAdminPortalHtml(), {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "X-Frame-Options": "DENY",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
    },
  });
});

http.route({ path: "/admin", method: "GET", handler: adminPortalHandler });
http.route({ path: "/admin/", method: "GET", handler: adminPortalHandler });

http.route({
  path: "/admin/api/login",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    try {
      const body = (await request.json()) as {
        username?: string;
        password?: string;
      };
      const username = (body.username ?? "").trim().toLowerCase();
      const password = body.password ?? "";
      if (!username || !password) {
        return jsonResponse({ error: "Admin email/username and password are required." }, 400);
      }

      const account = (await ctx.runQuery(
        internal.adminWebAuth.getAccountByUsernameInternal,
        { username }
      )) as {
        _id: Id<"admin_web_accounts">;
        username: string;
        email?: string;
        displayName: string;
        passwordSalt: string;
        passwordHash: string;
        failedAttempts: number;
        lockedUntil?: number;
        isActive: boolean;
      } | null;

      if (!account || !account.isActive) {
        return jsonResponse({ error: "Invalid email/username or password." }, 401);
      }

      if (account.lockedUntil && account.lockedUntil > Date.now()) {
        const mins = Math.ceil((account.lockedUntil - Date.now()) / 60000);
        return jsonResponse(
          { error: `Too many failed attempts. Account locked for ${mins} minute(s).` },
          429
        );
      }

      const candidateHash = await pbkdf2HashHex(password, account.passwordSalt);
      if (!constantTimeEqual(candidateHash, account.passwordHash)) {
        await ctx.runMutation(internal.adminWebAuth.recordFailedLoginInternal, {
          accountId: account._id,
        });
        return jsonResponse({ error: "Invalid email/username or password." }, 401);
      }

      const destinationEmail = (
        account.email ??
        (isValidEmailAddress(account.username) ? account.username : "")
      )
        .trim()
        .toLowerCase();

      if (!isValidEmailAddress(destinationEmail)) {
        return jsonResponse(
          {
            error:
              "This admin account does not have a valid email address configured for OTP delivery.",
          },
          400
        );
      }

      // Generate CSPRNG 6-digit OTP + single-use opaque challenge token (NEVER stored plaintext)
      const otpCode = generateSixDigitOtp();
      const challengeToken = randomHex(24);
      const challengeTokenHash = await sha256Hex(challengeToken);
      const otpSalt = randomHex(16);
      const otpCodeHash = await sha256Hex(`${otpSalt}:${otpCode}`);

      const delivery = (await ctx.runAction(
        internal.emailSender.sendAdminLoginOtpEmail,
        {
          toEmail: destinationEmail,
          displayName: account.displayName,
          otpCode,
          expiresMinutes: Math.round(OTP_TTL_MS / 60000),
        }
      )) as { delivered: boolean; error?: string };

      if (!delivery.delivered) {
        return jsonResponse(
          {
            error:
              "Password verified, but we could not send the OTP email right now. Please try again in a moment.",
          },
          503
        );
      }

      await ctx.runMutation(internal.adminWebAuth.createOtpChallengeInternal, {
        accountId: account._id,
        challengeTokenHash,
        destinationEmail,
        otpSalt,
        otpCodeHash,
      });

      // STRICT 2FA: NEVER issue session cookie until OTP is verified in /admin/api/login/verify-otp
      return jsonResponse({
        ok: true,
        requiresOtp: true,
        challengeToken,
        maskedEmail: maskEmailAddress(destinationEmail),
        expiresInSeconds: Math.round(OTP_TTL_MS / 1000),
        resendCooldownSeconds: Math.round(OTP_RESEND_COOLDOWN_MS / 1000),
      });
    } catch (err) {
      return jsonResponse(
        { error: err instanceof Error ? err.message : "Login failed." },
        400
      );
    }
  }),
});

http.route({
  path: "/admin/api/login/verify-otp",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    try {
      const body = (await request.json()) as {
        challengeToken?: string;
        otpCode?: string;
      };
      const challengeToken = (body.challengeToken ?? "").trim();
      const cleanOtp = (body.otpCode ?? "").replace(/\D/g, "");

      if (!challengeToken || cleanOtp.length !== 6) {
        return jsonResponse(
          { error: "Enter the 6-digit verification code sent to your admin email." },
          400
        );
      }

      const challengeTokenHash = await sha256Hex(challengeToken);
      const challenge = (await ctx.runQuery(
        internal.adminWebAuth.getOtpChallengeByHashInternal,
        { challengeTokenHash }
      )) as {
        _id: Id<"admin_web_otp_challenges">;
        accountId: Id<"admin_web_accounts">;
        username: string;
        displayName: string;
        destinationEmail: string;
        otpSalt: string;
        otpCodeHash: string;
        failedAttempts: number;
        expiresAt: number;
        consumedAt?: number;
        accountLockedUntil?: number;
      } | null;

      if (!challenge || challenge.consumedAt !== undefined) {
        return jsonResponse(
          { error: "Verification session expired or already used. Please sign in again." },
          401
        );
      }

      if (challenge.expiresAt <= Date.now()) {
        return jsonResponse(
          { error: "Verification code expired. Please sign in again to get a new code." },
          401
        );
      }

      if (challenge.accountLockedUntil && challenge.accountLockedUntil > Date.now()) {
        return jsonResponse({ error: "Account is temporarily locked." }, 429);
      }

      const candidateOtpHash = await sha256Hex(`${challenge.otpSalt}:${cleanOtp}`);
      if (!constantTimeEqual(candidateOtpHash, challenge.otpCodeHash)) {
        const failInfo = (await ctx.runMutation(
          internal.adminWebAuth.recordFailedOtpAttemptInternal,
          { challengeId: challenge._id }
        )) as { remainingAttempts: number; burned: boolean };
        return jsonResponse(
          {
            error: failInfo.burned
              ? "Too many incorrect codes. Please sign in again to request a new OTP."
              : `Invalid verification code. ${failInfo.remainingAttempts} attempt(s) remaining.`,
            burned: failInfo.burned,
          },
          401
        );
      }

      const rawToken = randomHex(32);
      const tokenHash = await sha256Hex(rawToken);
      const session = await ctx.runMutation(
        internal.adminWebAuth.consumeOtpAndCreateSessionInternal,
        { challengeId: challenge._id, tokenHash }
      );

      const cookie = `${ADMIN_COOKIE_NAME}=${rawToken}; Path=/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=28800`;
      return jsonResponse(
        { ok: true, admin: session },
        200,
        { "Set-Cookie": cookie }
      );
    } catch (err) {
      return jsonResponse(
        { error: err instanceof Error ? err.message : "OTP verification failed." },
        401
      );
    }
  }),
});

http.route({
  path: "/admin/api/login/resend-otp",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    try {
      const body = (await request.json()) as { challengeToken?: string };
      const challengeToken = (body.challengeToken ?? "").trim();
      if (!challengeToken) {
        return jsonResponse({ error: "Missing verification session. Please sign in again." }, 400);
      }

      const challengeTokenHash = await sha256Hex(challengeToken);
      const challenge = (await ctx.runQuery(
        internal.adminWebAuth.getOtpChallengeByHashInternal,
        { challengeTokenHash }
      )) as {
        _id: Id<"admin_web_otp_challenges">;
        displayName: string;
        destinationEmail: string;
        resendCount: number;
        lastSentAt: number;
        expiresAt: number;
        consumedAt?: number;
      } | null;

      const now = Date.now();
      if (!challenge || challenge.consumedAt !== undefined || challenge.expiresAt <= now) {
        return jsonResponse(
          { error: "Verification session expired. Please sign in again." },
          401
        );
      }

      if (challenge.resendCount >= MAX_OTP_RESENDS) {
        return jsonResponse(
          { error: "Maximum resend limit reached. Please restart sign-in." },
          429
        );
      }

      if (now - challenge.lastSentAt < OTP_RESEND_COOLDOWN_MS) {
        const waitSec = Math.ceil((OTP_RESEND_COOLDOWN_MS - (now - challenge.lastSentAt)) / 1000);
        return jsonResponse(
          { error: `Please wait ${waitSec}s before requesting another code.` },
          429
        );
      }

      const otpCode = generateSixDigitOtp();
      const otpSalt = randomHex(16);
      const otpCodeHash = await sha256Hex(`${otpSalt}:${otpCode}`);

      const delivery = (await ctx.runAction(
        internal.emailSender.sendAdminLoginOtpEmail,
        {
          toEmail: challenge.destinationEmail,
          displayName: challenge.displayName,
          otpCode,
          expiresMinutes: Math.round(OTP_TTL_MS / 60000),
        }
      )) as { delivered: boolean; error?: string };

      if (!delivery.delivered) {
        return jsonResponse(
          { error: "Could not resend OTP email right now. Please try again." },
          503
        );
      }

      await ctx.runMutation(internal.adminWebAuth.rotateOtpChallengeInternal, {
        challengeId: challenge._id,
        otpSalt,
        otpCodeHash,
      });

      return jsonResponse({
        ok: true,
        maskedEmail: maskEmailAddress(challenge.destinationEmail),
        expiresInSeconds: Math.round(OTP_TTL_MS / 1000),
        resendCooldownSeconds: Math.round(OTP_RESEND_COOLDOWN_MS / 1000),
      });
    } catch (err) {
      return jsonResponse(
        { error: err instanceof Error ? err.message : "Could not resend OTP." },
        400
      );
    }
  }),
});

http.route({
  path: "/admin/api/logout",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const token = parseCookie(request.headers.get("cookie"), ADMIN_COOKIE_NAME);
    if (token) {
      const tokenHash = await sha256Hex(token);
      await ctx.runMutation(internal.adminWebAuth.revokeWebSessionInternal, {
        tokenHash,
      });
    }
    return jsonResponse(
      { ok: true },
      200,
      {
        "Set-Cookie": `${ADMIN_COOKIE_NAME}=; Path=/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=0`,
      }
    );
  }),
});

http.route({
  path: "/admin/api/me",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const session = await requireWebAdminSession(ctx, request);
    if (!session) return jsonResponse({ error: "Not authenticated." }, 401);
    return jsonResponse({ admin: session });
  }),
});

http.route({
  path: "/admin/api/overview",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const session = await requireWebAdminSession(ctx, request);
    if (!session) return jsonResponse({ error: "Not authenticated." }, 401);
    const data = (await ctx.runQuery(
      internal.adminWebAuth.getWebAdminOverviewInternal,
      {}
    )) as Record<string, unknown>;
    // Role-scoped projection: Support Admin sees operational metrics only (no treasury totals)
    if (session.role === "support_admin") {
      return jsonResponse({
        totalUsers: data.totalUsers,
        totalRestaurants: data.totalRestaurants,
        pendingRestaurants: data.pendingRestaurants,
        approvedRestaurants: data.approvedRestaurants,
        totalOrders: data.totalOrders,
        paidOrdersCount: data.paidOrdersCount,
        openDisputesCount: data.openDisputesCount,
      });
    }
    return jsonResponse(data);
  }),
});

http.route({
  path: "/admin/api/restaurants",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const session = await requireWebAdminSession(ctx, request);
    if (!session) return jsonResponse({ error: "Not authenticated." }, 401);
    if (session.role === "finance_admin") {
      return jsonResponse({ error: "FORBIDDEN: Support or Super Admin role required." }, 403);
    }
    const list = await ctx.runQuery(
      internal.adminWebAuth.listWebAdminRestaurantsInternal,
      {}
    );
    return jsonResponse(list);
  }),
});

http.route({
  path: "/admin/api/restaurants/review",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const session = await requireWebAdminSession(ctx, request);
    if (!session) return jsonResponse({ error: "Not authenticated." }, 401);
    if (session.role === "finance_admin") {
      return jsonResponse({ error: "FORBIDDEN: Support or Super Admin role required." }, 403);
    }
    try {
      const body = (await request.json()) as {
        restaurantId: Id<"restaurants">;
        decision: "approved" | "rejected" | "suspended" | "pending";
        notes?: string;
      };
      const updated = await ctx.runMutation(
        internal.adminWebAuth.reviewWebAdminRestaurantInternal,
        {
          restaurantId: body.restaurantId,
          decision: body.decision,
          notes: body.notes,
          adminUsername: session.username,
        }
      );
      return jsonResponse({ ok: true, restaurant: updated });
    } catch (err) {
      return jsonResponse(
        { error: err instanceof Error ? err.message : "Review failed." },
        400
      );
    }
  }),
});

http.route({
  path: "/admin/api/escrow",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const session = await requireWebAdminSession(ctx, request);
    if (!session) return jsonResponse({ error: "Not authenticated." }, 401);
    const vault = await ctx.runQuery(
      internal.adminWebAuth.getWebAdminEscrowInternal,
      {}
    );
    return jsonResponse(vault);
  }),
});

http.route({
  path: "/admin/api/escrow/resolve",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const session = await requireWebAdminSession(ctx, request);
    if (!session) return jsonResponse({ error: "Not authenticated." }, 401);
    try {
      const body = (await request.json()) as {
        escrowId: Id<"escrow_holds">;
        decision: "release_to_merchant" | "refund_customer" | "partial_split";
        merchantShareMinor?: number;
        notes: string;
      };
      const res = await ctx.runMutation(
        internal.adminWebAuth.resolveWebAdminEscrowInternal,
        {
          escrowId: body.escrowId,
          decision: body.decision,
          merchantShareMinor: body.merchantShareMinor,
          notes: body.notes,
          adminUsername: session.username,
        }
      );
      return jsonResponse({ ok: true, result: res });
    } catch (err) {
      return jsonResponse(
        { error: err instanceof Error ? err.message : "Resolution failed." },
        400
      );
    }
  }),
});

http.route({
  path: "/admin/api/orders",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const session = await requireWebAdminSession(ctx, request);
    if (!session) return jsonResponse({ error: "Not authenticated." }, 401);
    const list = await ctx.runQuery(
      internal.adminWebAuth.listWebAdminOrdersInternal,
      {}
    );
    return jsonResponse(list);
  }),
});

http.route({
  path: "/admin/api/users",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const session = await requireWebAdminSession(ctx, request);
    if (!session) return jsonResponse({ error: "Not authenticated." }, 401);
    if (session.role === "finance_admin") {
      return jsonResponse({ error: "FORBIDDEN: Support or Super Admin role required." }, 403);
    }
    const list = await ctx.runQuery(
      internal.adminWebAuth.listWebAdminUsersInternal,
      {}
    );
    return jsonResponse(list);
  }),
});

http.route({
  path: "/admin/api/users/status",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const session = await requireWebAdminSession(ctx, request);
    if (!session) return jsonResponse({ error: "Not authenticated." }, 401);
    if (session.role === "finance_admin") {
      return jsonResponse({ error: "FORBIDDEN: Support or Super Admin role required." }, 403);
    }
    try {
      const body = (await request.json()) as {
        profileId: Id<"profiles">;
        status: "active" | "suspended";
        reason?: string;
      };
      const res = await ctx.runMutation(
        internal.adminWebAuth.updateWebAdminUserStatusInternal,
        {
          profileId: body.profileId,
          status: body.status,
          reason: body.reason,
          adminUsername: session.username,
        }
      );
      return jsonResponse({ ok: true, result: res });
    } catch (err) {
      return jsonResponse(
        { error: err instanceof Error ? err.message : "Update failed." },
        400
      );
    }
  }),
});

http.route({
  path: "/admin/api/governance",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const session = await requireWebAdminSession(ctx, request);
    if (!session) return jsonResponse({ error: "Not authenticated." }, 401);
    if (session.role === "support_admin") {
      return jsonResponse({ error: "FORBIDDEN: Finance or Super Admin role required." }, 403);
    }
    const data = await ctx.runQuery(
      internal.adminWebAuth.getWebAdminGovernanceInternal,
      {}
    );
    return jsonResponse(data);
  }),
});

http.route({
  path: "/admin/api/finance/analytics",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const session = await requireWebAdminSession(ctx, request);
    if (!session) return jsonResponse({ error: "Not authenticated." }, 401);
    if (session.role === "support_admin") {
      return jsonResponse({ error: "FORBIDDEN: Finance or Super Admin role required." }, 403);
    }
    const url = new URL(request.url);
    const rawRange = (url.searchParams.get("range") ?? "30d").toLowerCase();
    const validRanges = ["1d", "7d", "30d", "365d", "all"] as const;
    const range = (validRanges as readonly string[]).includes(rawRange)
      ? (rawRange as (typeof validRanges)[number])
      : "30d";
    const data = await ctx.runQuery(
      internal.adminWebAuth.getFinanceAnalyticsInternal,
      { range }
    );
    return jsonResponse(data);
  }),
});

http.route({
  path: "/admin/api/finance/settings",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const session = await requireWebAdminSession(ctx, request);
    if (!session) return jsonResponse({ error: "Not authenticated." }, 401);
    if (session.role === "support_admin") {
      return jsonResponse({ error: "FORBIDDEN: Finance or Super Admin role required." }, 403);
    }
    try {
      const body = (await request.json()) as {
        businessRegistrationFeeMinor?: number;
        platformServiceFeeBps?: number;
      };
      if (typeof body.businessRegistrationFeeMinor !== "number") {
        return jsonResponse(
          { error: "businessRegistrationFeeMinor (number) is required." },
          400
        );
      }
      const updated = await ctx.runMutation(
        internal.adminWebAuth.updateFinanceSettingsInternal,
        {
          businessRegistrationFeeMinor: body.businessRegistrationFeeMinor,
          platformServiceFeeBps: body.platformServiceFeeBps,
          adminUsername: session.username,
        }
      );
      return jsonResponse({ ok: true, settings: updated });
    } catch (err) {
      return jsonResponse(
        { error: err instanceof Error ? err.message : "Could not save finance settings." },
        400
      );
    }
  }),
});

http.route({
  path: "/admin/api/finance/refund",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const session = await requireWebAdminSession(ctx, request);
    if (!session) return jsonResponse({ error: "Not authenticated." }, 401);
    if (session.role === "support_admin") {
      return jsonResponse({ error: "FORBIDDEN: Finance or Super Admin role required." }, 403);
    }
    try {
      const body = (await request.json()) as {
        paymentId?: Id<"payments">;
        reason?: string;
      };
      if (!body.paymentId || !body.reason || body.reason.trim().length < 3) {
        return jsonResponse(
          { error: "paymentId and a refund reason (3+ chars) are required." },
          400
        );
      }
      const result = (await ctx.runMutation(
        internal.adminWebAuth.refundWebAdminPaymentInternal,
        {
          paymentId: body.paymentId,
          reason: body.reason.trim(),
          adminUsername: session.username,
        }
      )) as {
        refundId: Id<"refunds">;
        paymentId: Id<"payments">;
        transactionReference: string;
        refundAmountMinor: number;
        currencyCode: string;
        isSimulated: boolean;
        reason: string;
        status: string;
      };
      let payout: {
        dispatched: boolean;
        status: string;
        payoutId?: string;
        message: string;
      } = {
        dispatched: false,
        status: "simulated",
        message: "Simulated refund recorded.",
      };
      if (!result.isSimulated) {
        payout = (await ctx.runAction(
          internal.payments.dispatchMonimeRefundPayout,
          {
            refundId: result.refundId,
            paymentId: result.paymentId,
            amountMinor: result.refundAmountMinor,
            currencyCode: result.currencyCode,
            reason: result.reason,
          }
        )) as {
          dispatched: boolean;
          status: string;
          payoutId?: string;
          message: string;
        };
      }
      return jsonResponse({ ok: true, refund: result, payout });
    } catch (err) {
      return jsonResponse(
        { error: err instanceof Error ? err.message : "Could not process refund." },
        400
      );
    }
  }),
});

http.route({
  path: "/admin/api/finance/retry-refund-payout",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const session = await requireWebAdminSession(ctx, request);
    if (!session) return jsonResponse({ error: "Not authenticated." }, 401);
    if (session.role === "support_admin") {
      return jsonResponse({ error: "FORBIDDEN: Finance or Super Admin role required." }, 403);
    }
    try {
      const body = (await request.json()) as { refundId?: Id<"refunds"> };
      if (!body.refundId) {
        return jsonResponse({ error: "refundId is required." }, 400);
      }
      const refund = (await ctx.runQuery(
        internal.adminWebAuth.getRefundByIdInternal,
        { refundId: body.refundId }
      )) as {
        _id: Id<"refunds">;
        paymentId: Id<"payments">;
        amountMinor: number;
        currencyCode: string;
        reason: string;
        providerRefundId?: string;
      } | null;
      if (!refund) {
        return jsonResponse({ error: "Refund record not found." }, 404);
      }
      if (refund.providerRefundId) {
        return jsonResponse({
          ok: true,
          payout: {
            dispatched: true,
            status: "succeeded",
            payoutId: refund.providerRefundId,
            message: `Already dispatched via Monime Payout ${refund.providerRefundId}.`,
          },
        });
      }
      const payout = await ctx.runAction(
        internal.payments.dispatchMonimeRefundPayout,
        {
          refundId: refund._id,
          paymentId: refund.paymentId,
          amountMinor: refund.amountMinor,
          currencyCode: refund.currencyCode,
          reason: refund.reason,
        }
      );
      return jsonResponse({ ok: true, payout });
    } catch (err) {
      return jsonResponse(
        { error: err instanceof Error ? err.message : "Could not dispatch Monime payout." },
        400
      );
    }
  }),
});

http.route({
  path: "/admin/api/users/delete",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const session = await requireWebAdminSession(ctx, request);
    if (!session) return jsonResponse({ error: "Not authenticated." }, 401);
    if (session.role !== "super_admin") {
      return jsonResponse(
        { error: "FORBIDDEN: Super Admin privileges required to delete accounts." },
        403
      );
    }
    try {
      const body = (await request.json()) as {
        profileId?: Id<"profiles">;
        reason?: string;
      };
      if (!body.profileId) {
        return jsonResponse({ error: "profileId is required." }, 400);
      }
      const result = await ctx.runMutation(
        internal.adminWebAuth.deleteWebAdminUserInternal,
        {
          profileId: body.profileId,
          reason: body.reason,
          adminUsername: session.username,
        }
      );
      return jsonResponse({ ok: true, result });
    } catch (err) {
      return jsonResponse(
        { error: err instanceof Error ? err.message : "Could not delete user account." },
        400
      );
    }
  }),
});

http.route({
  path: "/admin/api/restaurants/delivery-fee",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const session = await requireWebAdminSession(ctx, request);
    if (!session) return jsonResponse({ error: "Not authenticated." }, 401);
    if (session.role === "finance_admin") {
      return jsonResponse(
        { error: "FORBIDDEN: Super Admin or Support Admin role required." },
        403
      );
    }
    try {
      const body = (await request.json()) as {
        restaurantId?: Id<"restaurants">;
        deliveryFeeMinor?: number;
      };
      if (!body.restaurantId || typeof body.deliveryFeeMinor !== "number") {
        return jsonResponse(
          { error: "restaurantId and deliveryFeeMinor (number) are required." },
          400
        );
      }
      const res = await ctx.runMutation(
        internal.adminWebAuth.updateWebAdminRestaurantDeliveryFeeInternal,
        {
          restaurantId: body.restaurantId,
          deliveryFeeMinor: body.deliveryFeeMinor,
          adminUsername: session.username,
        }
      );
      return jsonResponse({ ok: true, result: res });
    } catch (err) {
      return jsonResponse(
        { error: err instanceof Error ? err.message : "Could not update delivery fee." },
        400
      );
    }
  }),
});

http.route({
  path: "/admin/api/demo/clear",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const session = await requireWebAdminSession(ctx, request);
    if (!session) return jsonResponse({ error: "Not authenticated." }, 401);
    if (session.role !== "super_admin") {
      return jsonResponse({ error: "FORBIDDEN: Super Admin privileges required." }, 403);
    }
    const res = await ctx.runMutation(
      internal.seed.clearDevelopmentDemoData,
      {}
    );
    return jsonResponse(res);
  }),
});

http.route({
  path: "/admin/api/staff",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const session = await requireWebAdminSession(ctx, request);
    if (!session) return jsonResponse({ error: "Not authenticated." }, 401);
    if (session.role !== "super_admin") {
      return jsonResponse({ error: "FORBIDDEN: Super Admin privileges required." }, 403);
    }
    const staff = await ctx.runQuery(
      internal.adminWebAuth.listWebAdminStaffInternal,
      {}
    );
    return jsonResponse(staff);
  }),
});

http.route({
  path: "/admin/api/staff/create",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const session = await requireWebAdminSession(ctx, request);
    if (!session) return jsonResponse({ error: "Not authenticated." }, 401);
    if (session.role !== "super_admin") {
      return jsonResponse({ error: "FORBIDDEN: Super Admin privileges required." }, 403);
    }
    try {
      const body = (await request.json()) as {
        username?: string;
        displayName?: string;
        role?: "super_admin" | "support_admin" | "finance_admin";
        password?: string;
      };
      const cleanUser = (body.username ?? "").trim().toLowerCase();
      const displayName = (body.displayName ?? "").trim();
      const password = body.password ?? "";
      const role = body.role ?? "support_admin";
      if (!isValidEmailAddress(cleanUser) || displayName.length < 2 || password.length < 8) {
        return jsonResponse(
          { error: "Enter a valid staff email address (for login OTP), full name, and password (8+ chars)." },
          400
        );
      }
      const existing = await ctx.runQuery(
        internal.adminWebAuth.getAccountByUsernameInternal,
        { username: cleanUser }
      );
      if (existing) {
        return jsonResponse(
          { error: "An admin account with that email/username already exists." },
          409
        );
      }
      const salt = randomHex(16);
      const hash = await pbkdf2HashHex(password, salt);
      const created = await ctx.runMutation(
        internal.adminWebAuth.upsertAdminAccountRecord,
        {
          username: cleanUser,
          displayName,
          role,
          passwordSalt: salt,
          passwordHash: hash,
          createdByUsername: session.username,
        }
      );
      return jsonResponse({ ok: true, account: created }, 201);
    } catch (err) {
      return jsonResponse(
        { error: err instanceof Error ? err.message : "Could not create staff admin." },
        400
      );
    }
  }),
});

http.route({
  path: "/admin/api/staff/toggle",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const session = await requireWebAdminSession(ctx, request);
    if (!session) return jsonResponse({ error: "Not authenticated." }, 401);
    if (session.role !== "super_admin") {
      return jsonResponse({ error: "FORBIDDEN: Super Admin privileges required." }, 403);
    }
    try {
      const body = (await request.json()) as {
        accountId: Id<"admin_web_accounts">;
        isActive: boolean;
      };
      const res = await ctx.runMutation(
        internal.adminWebAuth.toggleWebAdminStaffStatusInternal,
        {
          targetAccountId: body.accountId,
          actorAccountId: session.accountId,
          isActive: body.isActive,
        }
      );
      return jsonResponse({ ok: true, result: res });
    } catch (err) {
      return jsonResponse(
        { error: err instanceof Error ? err.message : "Could not update admin staff." },
        400
      );
    }
  }),
});

http.route({
  path: "/admin/api/change-password",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const session = await requireWebAdminSession(ctx, request);
    if (!session) return jsonResponse({ error: "Not authenticated." }, 401);
    try {
      const body = (await request.json()) as {
        currentPassword?: string;
        newUsername?: string;
        newPassword?: string;
      };
      if (!body.currentPassword || !body.newPassword || body.newPassword.length < 8) {
        return jsonResponse(
          { error: "Current password and a new password (min 8 chars) are required." },
          400
        );
      }
      if (body.newUsername && !isValidEmailAddress(body.newUsername)) {
        return jsonResponse(
          { error: "Admin login email must be a valid email address so login OTP codes can be delivered." },
          400
        );
      }
      const account = (await ctx.runQuery(
        internal.adminWebAuth.getAccountByUsernameInternal,
        { username: session.username }
      )) as {
        _id: Id<"admin_web_accounts">;
        passwordSalt: string;
        passwordHash: string;
      } | null;
      if (!account) return jsonResponse({ error: "Account not found." }, 404);
      const checkHash = await pbkdf2HashHex(
        body.currentPassword,
        account.passwordSalt
      );
      if (!constantTimeEqual(checkHash, account.passwordHash)) {
        return jsonResponse({ error: "Current password is incorrect." }, 401);
      }
      const newSalt = randomHex(16);
      const newHash = await pbkdf2HashHex(body.newPassword, newSalt);
      const updated = await ctx.runMutation(
        internal.adminWebAuth.updateAdminPasswordInternal,
        {
          accountId: account._id,
          newUsername: body.newUsername,
          newSalt,
          newHash,
        }
      );
      return jsonResponse({ ok: true, ...updated });
    } catch (err) {
      return jsonResponse(
        { error: err instanceof Error ? err.message : "Password update failed." },
        400
      );
    }
  }),
});

/**
 * Health check endpoint for uptime monitoring.
 * Reports boolean service readiness ONLY — NEVER exposes secret values.
 */
http.route({
  path: "/health",
  method: "GET",
  handler: httpAction(async () => {
    const smtpPass =
      getConfiguredEnv(process.env.SMTP_PASS) ??
      getConfiguredEnv(process.env.SMTP_PASSWORD);
    const monimeToken = getConfiguredEnv(process.env.MONIME_ACCESS_TOKEN);
    const monimeSpace = getConfiguredEnv(process.env.MONIME_SPACE_ID);
    const webhookSecret = getConfiguredEnv(process.env.MONIME_WEBHOOK_SECRET);
    return new Response(
      JSON.stringify({
        service: "ChopPay Convex Backend",
        status: "ok",
        googleOAuthConfigured: Boolean(getConfiguredEnv(process.env.GOOGLE_CLIENT_ID)),
        monimeConfigured: Boolean(monimeToken && monimeSpace),
        monimeWebhookConfigured: Boolean(webhookSecret),
        monimeWebhookUrl:
          getConfiguredEnv(process.env.MONIME_WEBHOOK_URL) ??
          "https://lovely-hedgehog-598.convex.site/webhooks/monime",
        smtpConfigured: Boolean(
          getConfiguredEnv(process.env.SMTP_HOST) &&
            getConfiguredEnv(process.env.SMTP_PORT) &&
            getConfiguredEnv(process.env.SMTP_USER) &&
            smtpPass
        ),
        timestamp: Date.now(),
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }),
});

/**
 * Branded Monime Hosted Checkout return landing page (prevents dead domain redirects).
 * Never marks payments settled — instructs customer to return to ChopPay where
 * the server-side webhook / Monime GET check verifies settlement and issues their 6-digit escrow code.
 */
http.route({
  path: "/payments/return",
  method: "GET",
  handler: httpAction(async (_ctx, request) => {
    const url = new URL(request.url);
    const status = (url.searchParams.get("status") ?? "submitted").toLowerCase();
    const ref = url.searchParams.get("ref") ?? "";
    const isCancelled = status === "cancelled" || status === "cancel";
    const title = isCancelled
      ? "Payment Cancelled"
      : "Payment Submitted to Monime";
    const subtitle = isCancelled
      ? "No funds were settled. Return to the ChopPay app if you would like to retry."
      : "Return to the ChopPay app now — your payment is being verified securely and your 6-digit ChopPay Escrow Delivery Code will appear on your order screen.";

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>ChopPay Sierra Leone — ${title}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background:#F7FAF7; color:#17221B; display:flex; align-items:center; justify-content:center; min-height:100vh; margin:0; padding:20px; }
  .card { background:#fff; border:1px solid #E5EDE6; border-radius:20px; max-width:420px; width:100%; padding:28px; text-align:center; box-shadow:0 8px 24px rgba(8,107,50,0.08); }
  .badge { display:inline-block; padding:6px 14px; border-radius:999px; font-weight:700; font-size:12px; background:${isCancelled ? "#FEECEC" : "#EAF6ED"}; color:${isCancelled ? "#B42318" : "#086B32"}; margin-bottom:14px; }
  h1 { margin:0 0 10px; font-size:22px; color:#086B32; }
  p { margin:0 0 18px; font-size:14.5px; line-height:1.5; color:#4A5850; }
  .ref { font-family:monospace; background:#F7FAF7; border:1px solid #E5EDE6; border-radius:10px; padding:8px 12px; font-size:13px; margin-bottom:18px; }
  .hint { font-size:13px; font-weight:600; color:#008751; }
</style>
</head>
<body>
  <div class="card">
    <div class="badge">ChopPay Sierra Leone</div>
    <h1>${title}</h1>
    <p>${subtitle}</p>
    ${ref ? `<div class="ref">Reference: ${ref.replace(/[<>&"']/g, "")}</div>` : ""}
    <div class="hint">You may close this browser tab and return to the ChopPay mobile app.</div>
  </div>
</body>
</html>`;

    return new Response(html, {
      status: 200,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  }),
});

/**
 * Verified Monime Webhook Receiver (official docs.monime.io specification).
 *
 * Official Monime Header Format:
 *   monime-signature: t=<unix_seconds>,v1=<base64_hmac_sha256_of_timestamp_underscore_rawBody>
 *
 * Official Monime Envelope Format (apiVersion: caph.2025-08-23):
 *   {
 *     "apiVersion": "caph.2025-08-23",
 *     "event": { "id": "wke-...", "name": "payment_code.processed", "timestamp": "..." },
 *     "object": { "id": "pmc-...", "type": "payment_code" },
 *     "data": { "id": "pmc-...", "reference": "PAY-...", "amount": { "currency": "SLE", "value": 25000 }, "metadata": { ... } }
 *   }
 */
http.route({
  path: "/webhooks/monime",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const rawBody = await request.text();
    const webhookSecret = getConfiguredEnv(process.env.MONIME_WEBHOOK_SECRET);

    if (!webhookSecret) {
      return new Response(
        JSON.stringify({ error: "MONIME_WEBHOOK_SECRET not configured" }),
        { status: 503, headers: { "Content-Type": "application/json" } }
      );
    }

    const signatureHeader =
      request.headers.get("monime-signature") ??
      request.headers.get("x-monime-signature") ??
      "";

    const verification = await verifyMonimeWebhookSignature(
      rawBody,
      webhookSecret,
      signatureHeader
    );

    if (!verification.valid) {
      return new Response(
        JSON.stringify({
          error: verification.reason ?? "Invalid webhook signature",
        }),
        { status: 401, headers: { "Content-Type": "application/json" } }
      );
    }

    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      return new Response(JSON.stringify({ error: "Malformed JSON payload" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }

    const parsed = parseMonimeWebhookEnvelope(payload);

    let transactionReference = parsed.transactionReference;
    // If Monime sends only object.id / data.id (e.g. pmc-... or chs_...), resolve authoritative reference server-side
    if (!transactionReference && parsed.providerSessionId) {
      const matched = (await ctx.runQuery(
        internal.payments.getPaymentByProviderSessionInternal,
        { providerSessionId: parsed.providerSessionId }
      )) as { transactionReference: string } | null;
      if (matched) {
        transactionReference = matched.transactionReference;
      }
    }

    if (!transactionReference || !parsed.eventId) {
      return new Response(
        JSON.stringify({
          error: "Missing event id or transactionReference/providerSessionId",
        }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }

    try {
      const result = await ctx.runMutation(
        internal.payments.finalizeVerifiedPayment,
        {
          transactionReference,
          providerEventId: parsed.eventId,
          expectedAmountMinor: parsed.amountMinor,
          expectedCurrencyCode: parsed.currencyCode,
          outcome: parsed.outcome,
          signatureVerified: true,
          rawPayloadJson: rawBody,
        }
      );

      return new Response(JSON.stringify({ received: true, result }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    } catch (error) {
      return new Response(
        JSON.stringify({
          error: error instanceof Error ? error.message : "Processing failed",
        }),
        { status: 422, headers: { "Content-Type": "application/json" } }
      );
    }
  }),
});

/**
 * Parses both official Monime v1/caph webhook envelopes and flat event shapes.
 */
export function parseMonimeWebhookEnvelope(payload: Record<string, unknown>): {
  eventId: string;
  eventName: string;
  providerSessionId: string;
  transactionReference: string;
  amountMinor: number;
  currencyCode: string;
  outcome: "succeeded" | "failed" | "cancelled" | "expired" | "pending";
} {
  const eventObj =
    typeof payload.event === "object" && payload.event !== null
      ? (payload.event as Record<string, unknown>)
      : null;
  const objectObj =
    typeof payload.object === "object" && payload.object !== null
      ? (payload.object as Record<string, unknown>)
      : null;
  const data = (payload.data ?? payload.result ?? {}) as Record<string, unknown>;
  const metadata = (data.metadata ?? {}) as Record<string, unknown>;

  const eventId = String(
    eventObj?.id ?? payload.id ?? payload.eventId ?? ""
  ).trim();
  const eventName = String(
    eventObj?.name ??
      payload.type ??
      (typeof payload.event === "string" ? payload.event : "")
  )
    .trim()
    .toLowerCase();

  const providerSessionId = String(
    data.id ?? objectObj?.id ?? ""
  ).trim();

  const transactionReference = String(
    metadata.transactionReference ?? data.reference ?? ""
  ).trim();

  // Extract amount from nested Monime amount object, flat amount, or checkout_session lineItems
  let amountMinor = 0;
  let currencyCode = "SLE";

  const amountField = data.amount;
  if (typeof amountField === "object" && amountField !== null) {
    const a = amountField as Record<string, unknown>;
    amountMinor = Number(a.value ?? 0);
    if (a.currency) currencyCode = String(a.currency).toUpperCase();
  } else if (typeof amountField === "number" || typeof amountField === "string") {
    amountMinor = Number(amountField);
    if (data.currency) currencyCode = String(data.currency).toUpperCase();
  } else if (data.lineItems && typeof data.lineItems === "object") {
    const lineItemsContainer = data.lineItems as Record<string, unknown>;
    const items = Array.isArray(lineItemsContainer.data)
      ? lineItemsContainer.data
      : Array.isArray(data.lineItems)
      ? data.lineItems
      : [];
    for (const rawItem of items) {
      if (typeof rawItem === "object" && rawItem !== null) {
        const item = rawItem as Record<string, unknown>;
        const qty = Number(item.quantity ?? 1);
        const price = (item.price ?? {}) as Record<string, unknown>;
        amountMinor += Number(price.value ?? 0) * qty;
        if (price.currency) currencyCode = String(price.currency).toUpperCase();
      }
    }
  }

  let outcome: "succeeded" | "failed" | "cancelled" | "expired" | "pending" =
    "pending";
  if (
    eventName.includes("completed") ||
    eventName.includes("processed") ||
    eventName.includes("succeeded")
  ) {
    outcome = "succeeded";
  } else if (eventName.includes("failed")) {
    outcome = "failed";
  } else if (eventName.includes("expired")) {
    outcome = "expired";
  } else if (eventName.includes("cancelled") || eventName.includes("canceled")) {
    outcome = "cancelled";
  }

  return {
    eventId,
    eventName,
    providerSessionId,
    transactionReference,
    amountMinor,
    currencyCode,
    outcome,
  };
}

function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Verifies official Monime `monime-signature: t=<unix_seconds>,v1=<base64>` HMAC-SHA256
 * signed over `${t}_${rawBody}` with replay-window enforcement (±5 minutes),
 * plus backwards-compatible `sha256=<hex>` verification over rawBody.
 */
export async function verifyMonimeWebhookSignature(
  rawBody: string,
  secret: string,
  signatureHeader: string,
  options?: { toleranceSeconds?: number; nowEpochSeconds?: number }
): Promise<{ valid: boolean; scheme?: "monime_v1_base64" | "raw_hex"; reason?: string }> {
  const header = signatureHeader.trim();
  if (!header) {
    return { valid: false, reason: "Missing monime-signature header" };
  }

  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );

  // Official Monime header format: t=1773386779,v1=<base64_signature>
  if (header.includes("t=") && header.includes("v1=")) {
    const parts = header.split(",").map((p) => p.trim());
    const tPart = parts.find((p) => p.startsWith("t="));
    const v1Part = parts.find((p) => p.startsWith("v1="));
    if (!tPart || !v1Part) {
      return { valid: false, reason: "Malformed monime-signature header" };
    }
    const timestampStr = tPart.slice(2).trim();
    const receivedV1 = v1Part.slice(3).trim();
    const timestampSec = Number(timestampStr);
    if (!Number.isFinite(timestampSec) || timestampSec <= 0) {
      return { valid: false, reason: "Invalid webhook timestamp" };
    }

    const tolerance = options?.toleranceSeconds ?? 300;
    const nowSec = options?.nowEpochSeconds ?? Math.floor(Date.now() / 1000);
    if (tolerance > 0 && Math.abs(nowSec - timestampSec) > tolerance) {
      return { valid: false, reason: "Webhook timestamp outside replay tolerance" };
    }

    const signedPayload = `${timestampStr}_${rawBody}`;
    const sigBuffer = await crypto.subtle.sign(
      "HMAC",
      key,
      enc.encode(signedPayload)
    );
    const expectedBase64 = bytesToBase64(new Uint8Array(sigBuffer));
    const matches = constantTimeEquals(expectedBase64, receivedV1);
    return matches
      ? { valid: true, scheme: "monime_v1_base64" }
      : { valid: false, reason: "Signature mismatch" };
  }

  // Fallback hex HMAC-SHA256 verification (sha256=<hex> or raw hex)
  const sigBuffer = await crypto.subtle.sign("HMAC", key, enc.encode(rawBody));
  const expectedHex = bytesToHex(new Uint8Array(sigBuffer));
  const cleanReceived = header.replace(/^sha256=/i, "").trim().toLowerCase();
  const matches = constantTimeEquals(expectedHex, cleanReceived);
  return matches
    ? { valid: true, scheme: "raw_hex" }
    : { valid: false, reason: "Signature mismatch" };
}

/**
 * Legacy helper retained for backward compatibility.
 */
export async function verifyHmacSha256(
  payload: string,
  secret: string,
  receivedSignature: string
): Promise<boolean> {
  const res = await verifyMonimeWebhookSignature(payload, secret, receivedSignature);
  return res.valid;
}

export default http;
