"use node";

import nodemailer from "nodemailer";
import { v } from "convex/values";
import { internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { getConfiguredEnv } from "./lib/env";

/**
 * Wraps transactional email content in a consistent, email-client-safe
 * ChopPay Sierra Leone branded layout (green header, logo badge, tagline & footer).
 */
function wrapBrandedChopPayEmail(subject: string, innerHtml: string): string {
  const safeSubject = subject.replace(/[<>&"]/g, "");
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${safeSubject}</title>
</head>
<body style="margin:0;padding:0;background-color:#F4F9F5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#16241B;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#F4F9F5;padding:28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;background-color:#FFFFFF;border-radius:18px;border:1px solid #DFECE2;overflow:hidden;">
          <tr>
            <td style="background:linear-gradient(135deg,#086B32 0%,#1EB53A 100%);background-color:#086B32;padding:24px 28px;text-align:left;">
              <table role="presentation" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="width:42px;height:42px;border-radius:12px;background-color:#FFFFFF;text-align:center;vertical-align:middle;font-size:22px;font-weight:900;color:#086B32;">C</td>
                  <td style="padding-left:14px;">
                    <div style="font-size:20px;font-weight:800;color:#FFFFFF;letter-spacing:-0.2px;">ChopPay Sierra Leone</div>
                    <div style="font-size:12.5px;color:#DCF5E3;margin-top:2px;">Order Food. Pay Easily. Enjoy More.</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 28px 20px 28px;font-size:15px;line-height:1.6;color:#1E2E24;">
              ${innerHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:0 28px 24px 28px;">
              <div style="background-color:#F4F9F5;border:1px solid #DFECE2;border-radius:12px;padding:12px 14px;font-size:12.5px;line-height:1.5;color:#475D4F;">
                <strong style="color:#086B32;">ChopPay Escrow Protection:</strong> Never share your 6-digit delivery confirmation code until your order is physically in your hands. Payments are processed securely via Monime Sierra Leone (Orange Money, AfriMoney &amp; Q Money).
              </div>
            </td>
          </tr>
          <tr>
            <td style="background-color:#F9FCF9;border-top:1px solid #E5EFE7;padding:16px 28px;text-align:center;font-size:12px;color:#687B6F;">
              <strong>ChopPay Sierra Leone</strong> • Freetown • Bo • Kenema • Makeni<br />
              Official automated message from SL-CHOPPAY. Please do not share private payment or delivery codes.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/**
 * Secure Node.js SMTP delivery action.
 * Reads SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM, SMTP_SECURE strictly
 * from Convex environment variables — NEVER exposed to Flutter or public queries.
 */
export const sendQueuedEmail = internalAction({
  args: { emailId: v.id("email_outbox") },
  handler: async (ctx, args): Promise<{ delivered: boolean; status: string }> => {
    const email = (await ctx.runQuery(internal.emailOutbox.getEmailForDelivery, {
      emailId: args.emailId,
    })) as {
      _id: string;
      toEmail: string;
      subject: string;
      htmlBody: string;
      textBody: string;
      status: string;
    } | null;

    if (!email || email.status === "sent") {
      return { delivered: false, status: "already_sent_or_missing" };
    }

    const host = getConfiguredEnv(process.env.SMTP_HOST);
    const portRaw = getConfiguredEnv(process.env.SMTP_PORT);
    const user = getConfiguredEnv(process.env.SMTP_USER);
    const pass =
      getConfiguredEnv(process.env.SMTP_PASS) ??
      getConfiguredEnv(process.env.SMTP_PASSWORD);
    const from = getConfiguredEnv(process.env.SMTP_FROM) ?? user;
    const senderName =
      getConfiguredEnv(process.env.SMTP_APP_NAME) ?? "ChopPay Sierra Leone";

    if (!host || !portRaw || !user || !pass || !from) {
      await ctx.runMutation(internal.emailOutbox.recordEmailDeliveryAttempt, {
        emailId: args.emailId,
        status: "skipped_unconfigured",
        lastError:
          "SMTP environment variables (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM) are not configured on Convex.",
      });
      return { delivered: false, status: "skipped_unconfigured" };
    }

    const port = Number(portRaw);
    const secure =
      process.env.SMTP_SECURE === "true" || port === 465;

    try {
      const transporter = nodemailer.createTransport({
        host,
        port,
        secure,
        auth: { user, pass },
        connectionTimeout: 15000,
        greetingTimeout: 10000,
      });

      const info = await transporter.sendMail({
        from: `${senderName} <${from}>`,
        to: email.toEmail,
        subject: email.subject,
        text: email.textBody,
        html: wrapBrandedChopPayEmail(email.subject, email.htmlBody),
      });

      await ctx.runMutation(internal.emailOutbox.recordEmailDeliveryAttempt, {
        emailId: args.emailId,
        status: "sent",
        providerMessageId: info.messageId,
      });

      return { delivered: true, status: "sent" };
    } catch (error) {
      await ctx.runMutation(internal.emailOutbox.recordEmailDeliveryAttempt, {
        emailId: args.emailId,
        status: "failed",
        lastError:
          error instanceof Error ? error.message.slice(0, 300) : String(error),
      });
      return { delivered: false, status: "failed" };
    }
  },
});

/**
 * CLI-only SMTP handshake & credential authentication verifier (`transporter.verify()`).
 * Tests real TCP/TLS + SMTP LOGIN against the configured mail server without sending an email
 * and NEVER prints passwords or credentials.
 */
export const verifySmtpConnection = internalAction({
  args: {},
  handler: async (): Promise<{ verified: boolean; error?: string }> => {
    const host = getConfiguredEnv(process.env.SMTP_HOST);
    const portRaw = getConfiguredEnv(process.env.SMTP_PORT);
    const user = getConfiguredEnv(process.env.SMTP_USER);
    const pass =
      getConfiguredEnv(process.env.SMTP_PASS) ??
      getConfiguredEnv(process.env.SMTP_PASSWORD);
    if (!host || !portRaw || !user || !pass) {
      return { verified: false, error: "SMTP credentials incomplete" };
    }
    const port = Number(portRaw);
    const secure = process.env.SMTP_SECURE === "true" || port === 465;
    try {
      const transporter = nodemailer.createTransport({
        host,
        port,
        secure,
        auth: { user, pass },
        connectionTimeout: 15000,
        greetingTimeout: 10000,
      });
      await transporter.verify();
      return { verified: true };
    } catch (err) {
      return {
        verified: false,
        error: err instanceof Error ? err.message.slice(0, 250) : String(err),
      };
    }
  },
});
