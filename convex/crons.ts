import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Automatically expire stale pending/processing payments past their 30-minute timeout
// so reserved table balances are released cleanly.
crons.interval(
  "expire stale payments",
  { minutes: 10 },
  internal.payments.expireStalePayments
);

// Automatically retry transient SMTP email delivery failures with exponential backoff.
crons.interval(
  "retry failed transactional emails",
  { minutes: 5 },
  internal.emailOutbox.dispatchRetryableEmails
);

export default crons;
