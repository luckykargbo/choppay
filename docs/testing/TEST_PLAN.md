# ChopPay Testing & Verification Matrix (Phase 12 Updated)

## 1. Automated Flutter Unit & Widget Tests (`flutter test`)
- `test/unit/choppay_core_test.dart` (4 tests)
  - Sierra Leone New Leone (`NLe`) integer minor-unit formatting (zero floating-point drift)
  - Single-restaurant shopping cart enforcement (refuses silent cross-restaurant merging)
  - Delivery vs. dine-in total & 2% platform fee calculations
  - Account role wire serialization & safe fallback
- `test/unit/models_serialization_test.dart` (5 tests)
  - Sierra Leone city-to-district mappings & all 8 order lifecycle labels
  - Convex JSON deserialization for `RestaurantModel`, `TableSessionModel`, and `PaymentRecordModel` (Monime vs. Dev Simulator)
- `test/unit/staff_table_order_test.dart` (2 tests)
  - Staff table draft cart: add meals, increment/decrement quantities, remove items, live minor-unit subtotals, and Convex `tables:addTableOrder` payload serialization
- `test/widget/choppay_ui_test.dart` (6 tests)
  - Welcome screen Sierra Leone green-and-white branding & 3 capability pillars
  - Auth screen strict **Google OAuth ONLY** compliance (verifies zero Apple, SMS/Phone, or Facebook buttons)
  - Transparent Development Payment Simulator banner labeling
  - Onboarding screen enforces Customer, Individual Restaurant Owner & Business ONLY (never Admin)
  - AI Assistant Sierra Leone `NLe 100` budget prompt chips & grounded copy
  - Compact low-end Android (`360×640`) responsiveness check (zero `RenderFlex` overflow across Welcome, Auth, Onboarding, AI Assistant)

## 2. Live Convex Cloud Backend Verification (`convex/auditTests.ts`)
- `auditTests:runAiGroundingAudit` (**9 / 9 passed**): Verifies `"Find restaurants near me"`, `"Find jollof rice"`, `"Find grilled chicken"`, `"What can I eat with NLe 100?"`, `"Find cheap meals"`, `"Find restaurants offering dine-in"`, `"Find restaurants offering delivery"`, `"food for two people with a budget of NLe 250"`, and impossible budget `"NLe 5"` (zero hallucinated dishes).
- `auditTests:runQrAndPaymentLifecycleAudit` (**9 / 9 passed**): Verifies partial payment + receipt, overpayment rejection, duplicate `idempotencyKey` replay protection, duplicate webhook deduplication, amount & currency mismatch rejection, failed/cancelled non-settlement, full settlement, and closed-session rejection.
- `auditTests:runCustomerAndStaffOrderAudit` (**4 / 4 passed**): Verifies delivery order price snapshotting across subsequent menu edits, 4-stage order tracking history + digital receipt, scheduled pre-order & dine-in orders, and staff multi-order table billing.
- Live HTTP security verification: `GET /health` (`200 OK`), unauthenticated `admin:getAdminOverview` (`UNAUTHENTICATED`), unsigned `POST /webhooks/monime` rejected (`503`/`401`).
