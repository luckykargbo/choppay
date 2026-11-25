import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";

const http = httpRouter();

/**
 * Health check endpoint for uptime monitoring.
 */
http.route({
  path: "/health",
  method: "GET",
  handler: httpAction(async () => {
    return new Response(
      JSON.stringify({
        service: "ChopPay Convex Backend",
        status: "ok",
        timestamp: Date.now(),
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }),
});

/**
 * Verified Monime Webhook Receiver (docs.monime.io)
 * Validates HMAC-SHA256 signature using MONIME_WEBHOOK_SECRET before updating any payment.
 */
http.route({
  path: "/webhooks/monime",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const rawBody = await request.text();
    const webhookSecret = process.env.MONIME_WEBHOOK_SECRET;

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

    const verified = await verifyHmacSha256(
      rawBody,
      webhookSecret,
      signatureHeader
    );

    if (!verified) {
      return new Response(
        JSON.stringify({ error: "Invalid webhook signature" }),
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

    const eventId = String(payload.id ?? payload.eventId ?? "");
    const eventType = String(payload.type ?? payload.event ?? "");
    const data = (payload.data ?? payload.result ?? {}) as Record<string, unknown>;
    const metadata = (data.metadata ?? {}) as Record<string, unknown>;
    const transactionReference = String(
      metadata.transactionReference ?? data.reference ?? ""
    );
    const amountMinor = Number(data.amount ?? 0);
    const currencyCode = String(data.currency ?? "SLE").toUpperCase();

    if (!transactionReference || !eventId) {
      return new Response(
        JSON.stringify({ error: "Missing event id or transactionReference" }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }

    let outcome: "succeeded" | "failed" | "cancelled" | "pending" = "pending";
    if (
      eventType.includes("completed") ||
      eventType.includes("processed") ||
      eventType.includes("succeeded")
    ) {
      outcome = "succeeded";
    } else if (eventType.includes("failed")) {
      outcome = "failed";
    } else if (eventType.includes("cancelled") || eventType.includes("expired")) {
      outcome = "cancelled";
    }

    try {
      const result = await ctx.runMutation(
        internal.payments.finalizeVerifiedPayment,
        {
          transactionReference,
          providerEventId: eventId,
          expectedAmountMinor: amountMinor,
          expectedCurrencyCode: currencyCode,
          outcome,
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

async function verifyHmacSha256(
  payload: string,
  secret: string,
  receivedHex: string
): Promise<boolean> {
  if (!receivedHex) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuffer = await crypto.subtle.sign("HMAC", key, enc.encode(payload));
  const expectedHex = Array.from(new Uint8Array(sigBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  const cleanReceived = receivedHex.replace(/^sha256=/i, "").trim().toLowerCase();
  if (cleanReceived.length !== expectedHex.length) return false;

  // Constant-time comparison
  let diff = 0;
  for (let i = 0; i < expectedHex.length; i++) {
    diff |= expectedHex.charCodeAt(i) ^ cleanReceived.charCodeAt(i);
  }
  return diff === 0;
}

export default http;
