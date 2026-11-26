# Architectural Deviation Record: Convex vs. Supabase (PostgreSQL)

## 1. Context (Academic Transparency Requirement)

The original university project brief specifies **FlutterFlow** and **Supabase (PostgreSQL)**.
During project execution, two deliberate engineering choices were made and approved:
1. **Native Flutter & Dart** built in Google Antigravity (instead of FlutterFlow visual code generation), ensuring full Clean Architecture, Riverpod state management, GoRouter role guards, custom Sierra Leone green-and-white Material 3 design tokens, and automated unit/widget testing.
2. **Convex** reactive cloud database (`https://lovely-hedgehog-598.convex.cloud`) instead of Supabase/PostgreSQL, connected directly to the project owner's authenticated Convex account (`johnjabaty61:choppay`).

## 2. Functional Parity Achieved on Convex

All 34 relational entities and security guarantees specified for PostgreSQL/Supabase are implemented in Convex:

| Supabase / PostgreSQL Requirement | Convex Equivalent Implemented |
|---|---|
| 34 normalized relational tables (`profiles` .. `audit_logs`) | 34 typed tables with indexes & `v.id(...)` foreign references in `convex/schema.ts` |
| `NUMERIC` / `DECIMAL` financial columns | Integer minor currency units (`amountMinor`, ISO `SLE` / `NLe`) — zero floating-point rounding drift |
| Row Level Security (RLS) policies | Mandatory server-side RBAC guards (`requireIdentity`, `requireProfile`, `requireRestaurantPermission`, `requireAdmin`) in `convex/lib/auth.ts` executed on every query/mutation/action |
| PostgreSQL transactions & row locking | Convex mutations execute as **ACID serializable transactions** by default, preventing double-payments and table bill overpayments |
| Supabase Edge Functions | Convex Actions (`payments:initiatePayment`, `aiAssistant:askFoodAssistant`) & Convex HTTP Actions (`POST /webhooks/monime`, `GET /health`) |
| Supabase Storage | Convex `_storage` (`restaurants:generateUploadUrl`) |
| Supabase Google OAuth | Google OIDC JWT cryptographic verification (`convex/auth.config.ts`) |
| Supabase Realtime | Convex reactive query architecture |

## 3. What Would Be Required to Satisfy a Strict Supabase/PostgreSQL Grading Requirement

If academic grading strictly requires a live Supabase PostgreSQL instance alongside or instead of Convex:
1. Provision a Supabase project and configure **Google OAuth** in *Supabase Dashboard → Authentication → Providers → Google*.
2. Translate the 34 tables in `convex/schema.ts` into a PostgreSQL SQL migration (`supabase/migrations/0001_initial_schema.sql`) with `UUID` primary keys, `NUMERIC(12,2)` or `BIGINT` minor-unit monetary columns, foreign keys, and indexes.
3. Author PostgreSQL `CREATE POLICY` Row Level Security rules mirroring `convex/lib/auth.ts` across all 34 tables.
4. Port `convex/payments.ts`, `convex/http.ts`, and `convex/aiAssistant.ts` to Deno **Supabase Edge Functions** (`supabase/functions/`).
5. Replace `ConvexClientService` behind `ChopPayRepository` with `supabase_flutter` — because ChopPay uses Clean Architecture, all UI screens and Riverpod providers remain unchanged.

## 4. Safest Recommendation for Satisfying the Lecturer's Assessment

Do **not** delete or tear down the verified, live Convex backend (`https://lovely-hedgehog-598.convex.cloud`) prematurely. The safest academic strategy is:
1. **Present this transparency record upfront** in your methodology & implementation chapters, demonstrating full 34-table relational parity, ACID transaction concurrency guarantees, integer minor-unit financial math, and strict server-side RBAC on Convex.
2. **Confirm grading flexibility with your supervisor/lecturer:** Many supervisors award full marks when an equivalent cloud BaaS (Convex) delivers all specified security, relational modeling, realtime, and storage requirements with documented justification.
3. **If strict PostgreSQL/Supabase artifacts are mandatory for grading:** Keep the working Convex mobile app as your primary demo while adding a companion `supabase/migrations/0001_schema_and_rls.sql` deliverable (and optionally implementing a `SupabaseChopPayRepository` adapter behind the same repository interface) without discarding working Convex functionality.
