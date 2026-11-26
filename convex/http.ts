import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { getConfiguredEnv } from "./lib/env";

const http = httpRouter();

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
