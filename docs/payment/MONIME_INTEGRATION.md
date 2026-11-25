# Monime Payment Integration & Development Simulator Specification

## 1. Provider Verification (Section 11 Requirement)

Before writing payment integration code, official documentation was verified:
- **MoneyMe** (`moneyme.com.au`) is an Australian consumer lending provider without Sierra Leone restaurant payment support.
- **Monime** (`https://monime.io` / `https://docs.monime.io`) is Sierra Leone's Bank-of-Sierra-Leone-licensed payment orchestration platform unifying **Orange Money (`m17`)**, **AfriMoney (`m18`)**, **QMoney (`m13`)**, **SLCB (`slb001`)**, **Rokel Commercial Bank (`slb002`)**, **Ecobank**, **GTBank**, and **UBA**.

## 2. Verified Monime API Contract

- **Endpoint:** `POST https://api.monime.io/v1/checkout-sessions`
- **Required Headers:**
  - `Authorization: Bearer <MONIME_ACCESS_TOKEN>` (stored strictly in Convex env vars)
  - `Monime-Space-Id: <MONIME_SPACE_ID>` (`spc-...`)
  - `Idempotency-Key: <uuid-v4>`
  - `Content-Type: application/json`
- **Currency & Precision:** ISO `SLE` (displayed as `NLe`) transmitted in **integer minor units** (`25000` = `NLe 250.00`). Zero floating-point math is used anywhere in payment calculation or settlement.
- **Webhook Receiver:** `POST https://<deployment>.convex.site/webhooks/monime`
  - Verifies HMAC-SHA256 signature (`MONIME_WEBHOOK_SECRET`) with constant-time comparison.
  - Deduplicates every webhook event via `payment_events.by_provider_event_id`.
  - Validates exact `transactionReference`, `amountMinor`, and `currencyCode` before settling any order or table bill.

## 3. Concurrency, Overpayment & Double-Pay Protection

Convex mutations execute as **ACID serializable transactions**. In `convex/payments.ts`:
1. `preparePayment` reserves payable amounts against `orders` or `table_sessions` and rejects duplicate in-flight charges or partial payments exceeding remaining balance.
2. `finalizeVerifiedPayment` re-checks `outstandingAmountMinor` inside the serializable transaction, preventing two customers at the same table from paying the same balance twice.
3. Immutable `receipts` records are generated **only** after backend payment verification succeeds.

## 4. Clearly Labelled Development Payment Simulator

When `MONIME_ACCESS_TOKEN` and `MONIME_SPACE_ID` are not set in Convex environment variables:
- `payments:getPaymentProviderConfig` returns `provider: "dev_simulator"` and `isSimulated: true`.
- The Flutter UI renders a prominent warning banner (`SimulationModeBanner`) stating that **no real money is transferred**.
- Testers can exercise `succeeded`, `failed`, `cancelled`, and `pending` backend settlement flows via `payments:completeSimulatedPayment`.
- `completeSimulatedPayment` strictly refuses to execute on any live Monime payment record.
