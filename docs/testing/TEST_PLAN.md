# ChopPay Testing & Verification Matrix

## 1. Automated Tests Implemented
- `test/unit/choppay_core_test.dart`
  - Sierra Leone New Leone (`NLe`) integer minor-unit formatting (zero floating-point drift)
  - Single-restaurant shopping cart enforcement (refuses silent cross-restaurant merging)
  - Delivery vs. dine-in total & 2% platform fee calculations
  - Account role wire serialization & safe fallback
- `test/widget/choppay_ui_test.dart`
  - Welcome screen Sierra Leone branding & 3 capability pillars
  - Auth screen strict **Google OAuth ONLY** compliance (verifies zero Apple, SMS/Phone, or Facebook buttons)
  - Transparent Development Payment Simulator banner labeling

## 2. Backend & Security Verification Scenarios
- **RBAC:** Unauthenticated calls rejected with `UNAUTHENTICATED`; non-admin calls to `admin:*` rejected with `FORBIDDEN`; staff without `canViewFinancials` receive `todaySalesMinor: null` and are blocked from `payments:listRestaurantTransactions`.
- **QR & Concurrency:** Two concurrent table bill payments cannot overpay `outstandingAmountMinor` due to Convex ACID serializable transactions and in-flight balance reservation.
- **Payments & Idempotency:** Replaying the same `idempotencyKey` returns the original payment; replaying a Monime webhook with the same `providerEventId` is deduplicated in `payment_events`; mismatched amounts/currencies are rejected before settlement.
- **AI Grounding:** Budget queries (`"NLe 100"`, `"for two people with a budget of NLe 250"`) query real `food_items.priceMinor` and return closest real alternatives when none fit — never hallucinating dishes.
