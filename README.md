# ChopPay — Sierra Leone Restaurant Ordering & QR Payment Platform

**Tagline:** *Order Food. Pay Easily. Enjoy More.*

ChopPay is a cross-platform mobile commerce and dine-in QR payment application designed specifically for customers, restaurant owners, registered food businesses, staff, and platform administrators in **Sierra Leone**.

---

## Academic Tooling & Architecture Transparency Record

In accordance with Section 3 of the project specification:
- **Mobile Application:** Native **Flutter & Dart** (Material 3, Riverpod, GoRouter, Clean Architecture) built using Google Antigravity — *not* generated inside FlutterFlow.
- **Cloud Backend & Database:** **Convex** reactive cloud database (`convex/schema.ts` with all **34 relational tables**, ACID serializable mutations, Google OIDC JWT verification, Convex HTTP Actions, and Convex File Storage), selected explicitly by the project owner to connect directly to their authenticated Convex account.
- **Payment Provider:** Verified against Sierra Leone's Bank-of-Sierra-Leone-licensed payment orchestration platform **Monime** (`https://docs.monime.io`, supporting Orange Money `m17`, AfriMoney `m18`, QMoney `m13`, SLCB, Rokel, Ecobank, GTBank & UBA in `SLE` minor currency units) with a clearly labelled **Development Payment Simulator** whenever live Monime credentials are not configured.

---

## Brand & Visual Identity (Sierra Leone National Colours)

| Token | Hex | Purpose |
|---|---|---|
| Primary Green | `#1EB53A` | Primary actions, active indicators, brand accent |
| Secondary Green | `#008751` | Verified badges, chips, secondary accents |
| Dark Green | `#086B32` | High-contrast headers & monetary totals |
| White | `#FFFFFF` | Primary surface & cards |
| Background | `#F7FAF7` | Subtle green-tinted canvas |
| Border | `#E5EDE6` | Clean 1px borders |
| Subtle Success | `#EAF6ED` | Tinted surfaces & positive status pills |

---

## Project Structure

```text
convex/                      # Complete Convex backend (34 tables, RBAC, Monime, AI search)
  schema.ts                  # All 34 normalized tables with integer minor-unit currency
  auth.config.ts             # Google OAuth OIDC JWT verification
  lib/auth.ts                # Server-side RBAC & audit logging helpers
  profiles.ts                # Google profile sync, onboarding, addresses, notifications
  restaurants.ts             # Discovery, menus, add-ons, favourites, owner CRUD
  cart.ts                    # Single-restaurant cart enforcement
  orders.ts                  # Delivery, Pre-order, Dine-in, price snapshotting, reviews
  tables.ts                  # Secure non-guessable QR tokens, table sessions & bill math
  payments.ts                # Monime Checkout Sessions + Dev Simulator + receipts
  http.ts                    # Verified HMAC-SHA256 Monime webhook handler
  aiAssistant.ts             # Database-backed AI food & NLe budget assistant
  staff.ts                   # Restaurant metrics, staff invites & permission matrix
  admin.ts                   # Admin overview, restaurant verification, audit logs
  seed.ts                    # Clearly-labelled development seed data (isDemoSeed: true)
lib/                         # Flutter Clean Architecture mobile application
  app/
  core/                      # Theme, Sierra Leone constants, Convex client, Google OAuth, widgets
  data/                      # Models & typed ChopPayRepository
  features/                  # Customer, AI Assistant, QR/Table Sessions, Restaurant & Admin portals
test/                        # Automated unit & widget test suite
docs/                        # Payment & architecture documentation
```

---

## Quick Setup & Run

### 1. Link & Deploy Convex Backend
```powershell
npm install
npx convex dev
```
Set these **Convex Dashboard → Settings → Environment Variables** (never in Flutter code):
- `GOOGLE_CLIENT_ID` — Your Google OAuth Web Client ID
- `MONIME_ACCESS_TOKEN` — *(Optional for live payments)* Monime API Bearer token
- `MONIME_SPACE_ID` — *(Optional for live payments)* Monime Space ID (`spc-...`)
- `MONIME_WEBHOOK_SECRET` — *(Optional for live payments)* Monime webhook HMAC secret
- `GEMINI_API_KEY` — *(Optional)* Enhances natural language parsing; deterministic Sierra Leone parser works automatically as fallback

Optional development demo seed (clearly tagged `isDemoSeed: true`):
```powershell
npx convex run seed:seedDevelopmentData
```

### 2. Run Flutter App & Tests
```powershell
flutter pub get
flutter analyze
flutter test
flutter run --dart-define=CONVEX_DEPLOYMENT_URL=https://<your-deployment>.convex.cloud --dart-define=GOOGLE_WEB_CLIENT_ID=<your-web-client-id>
```

### 3. Build Release Artifacts
- **Android APK:** `flutter build apk --release --dart-define=CONVEX_DEPLOYMENT_URL=... --dart-define=GOOGLE_WEB_CLIENT_ID=...`
- **Android App Bundle (AAB):** `flutter build appbundle --release ...`
- **iOS IPA:** Requires macOS + Xcode + Apple Developer signing certificate (`flutter build ipa --release ...`).
