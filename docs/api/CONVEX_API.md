# ChopPay Backend API & Convex Function Reference

All client calls authenticate via `Authorization: Bearer <Google OIDC ID Token>` against `https://<deployment>.convex.cloud/api/{query|mutation|action}`.

## 1. Authentication & Profiles (`convex/profiles.ts`)
- `mutation profiles:syncGoogleProfile` — Creates or syncs verified Google profile (never grants admin).
- `query profiles:getCurrentProfile` — Returns active profile, owned restaurants, and staff links.
- `mutation profiles:completeCustomerOnboarding` — Completes Individual Customer onboarding.
- `mutation profiles:completeRestaurantOnboarding` — Registers Individual Restaurant Owner or Registered Business (`verificationStatus: "pending"`).
- `query profiles:listAddresses` / `mutation profiles:saveAddress` / `mutation profiles:deleteAddress`
- `query profiles:listNotifications` / `mutation profiles:markNotificationRead`

## 2. Discovery & Restaurant Menus (`convex/restaurants.ts`)
- `query restaurants:getCustomerHomeData` — Categories, popular/nearby approved restaurants, recommended meals, active controlled offers.
- `query restaurants:discoverRestaurants` — Filter by city, cuisine, search query, open status, delivery/dine-in/pre-order, sort order.
- `query restaurants:getRestaurantDetails` — Storefront details, categories, available meals, add-ons, reviews, branch locations.
- `mutation restaurants:toggleFavourite` / `query restaurants:listFavourites`
- `mutation restaurants:updateRestaurantSettings` *(Owner / `canEditRestaurantSettings`)*
- `mutation restaurants:createFoodCategory` / `upsertFoodItem` / `archiveFoodItem` / `upsertFoodAddon` *(`canManageMenu`)*

## 3. AI Food Assistant (`convex/aiAssistant.ts`)
- `action aiAssistant:askFoodAssistant` — Parses natural language (Gemini API when `GEMINI_API_KEY` is configured, else deterministic Sierra Leone parser), queries real approved restaurants & meals, applies `NLe` budget & multi-person calculations, persists `ai_conversations` + `ai_messages`.
- `query aiAssistant:getConversationMessages` / `mutation aiAssistant:clearConversations`

## 4. Cart & Orders (`convex/cart.ts`, `convex/orders.ts`)
- `query cart:getCart` / `mutation cart:addToCart` / `updateCartItemQuantity` / `clearCart` (enforces single-restaurant integrity)
- `mutation orders:createOrderFromCart` — Snapshots prices, validates availability & pre-order times, applies restaurant promo codes.
- `query orders:listCustomerOrders` / `query orders:getOrderDetails`
- `query orders:listRestaurantOrders` / `mutation orders:updateOrderStatus` *(`canManageOrders`)*
- `mutation orders:submitReview` — Enforces verified completed-order ownership & single review per order.

## 5. QR Tables & Dine-In Sessions (`convex/tables.ts`)
- `mutation tables:createTable` — Generates cryptographically random opaque `qrToken`.
- `query tables:listRestaurantTables` *(`canManageTables`)*
- `query tables:validateTableQr` — Backend validation of scanned QR token; returns restaurant, table, active session, bill items & menu.
- `mutation tables:openTableSession` / `addTableOrder` / `closeTableSession`

## 6. Payments & Webhooks (`convex/payments.ts`, `convex/http.ts`)
- `query payments:getPaymentProviderConfig` — Reports live `monime` vs clearly-labelled `dev_simulator`.
- `action payments:initiatePayment` — Authoritative backend total calculation, idempotency, Monime Checkout Session API or simulator session.
- `mutation payments:completeSimulatedPayment` — Strictly development-simulator-only settlement testing.
- `HTTP POST /webhooks/monime` — HMAC-SHA256 verified, deduplicated webhook settlement & receipt issuance.
- `HTTP GET /health` — Backend health check.

## 7. Staff & Administration (`convex/staff.ts`, `convex/admin.ts`)
- `query staff:getRestaurantDashboardMetrics` — Permission-gated financial metrics (`canViewFinancials`).
- `query staff:listRestaurantStaff` / `mutation staff:inviteEmployee` / `acceptEmployeeInvitation` / `updateStaffPermissions`
- `query admin:getAdminOverview` / `listAllRestaurantsForAdmin` / `mutation admin:reviewRestaurantVerification`
- `query admin:listAllUsersForAdmin` / `mutation admin:updateUserStatusByAdmin`
- `query admin:listAllTransactionsForAdmin` / `query admin:listAuditLogs` / `mutation admin:upsertSystemCategory`
