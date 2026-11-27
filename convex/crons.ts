import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Automatically expire unpaid pending/processing payment intents past their 30-min window
crons.interval(
  "expire stale payments",
  { minutes: 10 },
  internal.payments.expireStalePayments
);

// Automatically retry transient SMTP email failures whose exponential backoff elapsed
crons.interval(
  "retry failed transactional emails",
  { minutes: 5 },
  internal.emailOutbox.dispatchRetryableEmails
);

// Automatically release escrows where vendor submitted delivery proof and the 24h dispute window elapsed uncontested
crons.interval(
  "auto-release uncontested escrow delivery proofs",
  { minutes: 30 },
  internal.escrow.autoReleaseUncontestedEscrows
);

export default crons;
