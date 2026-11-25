# ChopPay Database Architecture (34 Relational Tables)

**Backend Engine:** Convex Cloud Database (`convex/schema.ts`)
**Currency Standard:** Sierra Leone New Leone (`NLe`, ISO `SLE`), stored strictly as **integer minor currency units** (`amountMinor`, where `10000` = `NLe 100.00`). No floating-point arithmetic is ever used for financial calculations.
**Timestamp Standard:** UTC epoch milliseconds (`createdAt`, `updatedAt`), formatted in the user's local timezone on display.

## Complete 34-Table Entity Inventory

| # | Table | Purpose & Key Relationships |
|---|---|---|
| 1 | `profiles` | Authenticated Google OAuth users (`authSubject`, `email`, `accountType`, `onboardingCompleted`, `status`) |
| 2 | `account_types` | Role catalog (`customer`, `restaurant_owner`, `business`, `staff`, `admin`) with `isPubliclySelectable` guard |
| 3 | `businesses` | Registered legal companies (`ownerProfileId` → `profiles`, `verificationStatus`) |
| 4 | `restaurants` | Restaurant storefronts (`ownerProfileId`, `businessId`, city/district, delivery/dine-in/pre-order flags, `verificationStatus`) |
| 5 | `restaurant_locations` | Multi-branch locations with addresses, landmarks & coordinates |
| 6 | `restaurant_staff` | Role-based employee membership (`owner`/`manager`/`cashier`/`order_manager`/`kitchen`) + 6 granular boolean permissions |
| 7 | `restaurant_categories` | Platform-managed cuisine categories |
| 8 | `food_categories` | Per-restaurant menu sections |
| 9 | `food_items` | Menu meals (`priceMinor`, availability, sold-out, archived, dietary tags, Convex `_storage` image ref) |
| 10 | `food_addons` | Meal customisations & extras (`priceMinor`, `maxQuantity`) |
| 11 | `restaurant_tables` | Physical tables with cryptographically random opaque `qrToken` (`choppay_tbl_...`) |
| 12 | `table_sessions` | Active/closed dine-in billing sessions (`totalAmountMinor`, `paidAmountMinor`, `outstandingAmountMinor`, `version`) |
| 13 | `table_orders` | Customer- or staff-initiated orders attached to a `table_session` |
| 14 | `table_order_items` | Immutable price-snapshotted line items for table orders |
| 15 | `carts` | Active single-restaurant cart per customer |
| 16 | `cart_items` | Cart line items with selected add-ons and instructions |
| 17 | `customer_addresses` | Saved Sierra Leone delivery addresses & landmarks |
| 18 | `orders` | Delivery, pre-order, and dine-in orders with authoritative totals & status |
| 19 | `order_items` | Immutable price-snapshotted items at purchase time |
| 20 | `order_status_history` | Timestamped audit trail of every order status change |
| 21 | `payments` | Authoritative backend payment records, `idempotencyKey`, `provider` (`monime` \| `dev_simulator`), `status` |
| 22 | `payment_events` | Deduplicated webhook & callback logs (`providerEventId`, `signatureVerified`) |
| 23 | `refunds` | Refund tracking linked to `payments` and `orders` |
| 24 | `receipts` | Immutable digital receipts issued ONLY after backend payment verification |
| 25 | `reviews` | Verified-buyer restaurant reviews (requires completed order; 1 review per order) |
| 26 | `favourites` | Saved customer favourite restaurants |
| 27 | `notifications` | In-app order, payment, table, verification & offer notifications |
| 28 | `promotions` | Controlled restaurant offers & promo codes |
| 29 | `promotion_redemptions` | Per-customer redemption ledger |
| 30 | `ai_conversations` | Customer AI Food Assistant threads |
| 31 | `ai_messages` | User prompts, extracted filters, database-grounded results, and responses |
| 32 | `business_documents` | Uploaded corporate verification documents stored in Convex `_storage` |
| 33 | `employee_invitations` | Expiring token-based invitations for restaurant staff |
| 34 | `audit_logs` | Immutable security, verification, payment & administrative audit trail |

## Server-Side Security (RLS Parity)

Every Convex query, mutation, and action executes server-side access enforcement via `convex/lib/auth.ts`:
- `requireIdentity` verifies the Google OIDC JWT cryptographically via `convex/auth.config.ts`.
- `requireProfile` validates account status (`active` vs `suspended`/`deleted`).
- `requireRestaurantPermission` enforces ownership OR active `restaurant_staff` membership with the exact required granular permission (e.g., `canViewFinancials`, `canManageMenu`, `canManageOrders`, `canManageTables`, `canManageStaff`).
- `requireAdmin` restricts all administrative queries/mutations strictly to `accountType === "admin"`, which can never be self-selected publicly.
