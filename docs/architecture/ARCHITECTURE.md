# ChopPay System Architecture

## 1. High-Level Layers

ChopPay follows **Clean Architecture** on the Flutter mobile client paired with a reactive, ACID-transactional **Convex** cloud backend:

```text
Flutter Mobile App (Android & iOS)
  ├── Presentation Layer (Material 3, Sierra Leone Green & White, Riverpod, GoRouter)
  │     ├── Authentication & Onboarding (Google OAuth ONLY)
  │     ├── Customer Portal (Home, Explore, AI Assistant, Cart, Checkout, Orders, QR Scanner, Table Bills, Profile)
  │     ├── Restaurant Portal (Dashboard, Orders, Menu, Tables + QR Generator, Staff & Settings)
  │     └── Administrator Portal (Overview, Restaurant Verification, Customers, Transactions, Audit Logs)
  ├── Domain & Models Layer (Immutable typed models, integer minor currency math)
  └── Data & Services Layer
        ├── GoogleAuthService (OIDC ID Token)
        ├── ConvexClientService (/api/query, /api/mutation, /api/action with Bearer JWT)
        └── ChopPayRepository
                    │
                    ▼ HTTPS + Verified Google OIDC JWT
Convex Cloud Backend (34 Tables, ACID Transactions, Storage, HTTP Actions)
  ├── Server-Side RBAC & Audit Logging (convex/lib/auth.ts)
  ├── AI Food Assistant Action (Server-side Gemini API + Deterministic SL Fallback -> Real DB Queries Only)
  └── Payment Orchestration (convex/payments.ts + convex/http.ts)
        ├── Monime Checkout Sessions API (https://api.monime.io/v1/checkout-sessions) + HMAC Webhook
        └── Clearly-Labelled Development Payment Simulator (when Monime env vars are unset)
```

## 2. Security Boundaries

1. **Zero Secrets in Flutter:** `MONIME_ACCESS_TOKEN`, `MONIME_SPACE_ID`, `MONIME_WEBHOOK_SECRET`, and `GEMINI_API_KEY` reside strictly in Convex Dashboard environment variables.
2. **Cryptographic OAuth Verification:** Every protected Convex function calls `ctx.auth.getUserIdentity()`, verifying the Google OIDC JWT against Google's JWKS.
3. **Strict Role Isolation:**
   - Public registration only offers `customer`, `restaurant_owner`, or `business`.
   - New restaurants default to `verificationStatus: "pending"` until approved by an authorized administrator.
   - Restaurant staff permissions (`canManageMenu`, `canManageOrders`, `canManageTables`, `canViewFinancials`, `canManageStaff`, `canEditRestaurantSettings`) are enforced server-side.
4. **Low-Connectivity Resilience (Sierra Leone Optimization):**
   - 20-second request timeouts with clear offline/slow-network error messages.
   - Compact JSON payloads, lazy list builders, and clean retry actions on every screen.
