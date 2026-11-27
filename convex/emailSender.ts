"use node";

import nodemailer from "nodemailer";
import { v } from "convex/values";
import { internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { getConfiguredEnv } from "./lib/env";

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
        html: email.htmlBody,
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
