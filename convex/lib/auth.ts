import { ConvexError } from "convex/values";
import { MutationCtx, QueryCtx } from "../_generated/server";
import { Doc, Id } from "../_generated/dataModel";

export type AuthCtx = QueryCtx | MutationCtx;

export type StaffPermissionKey =
  | "canManageMenu"
  | "canManageOrders"
  | "canManageTables"
  | "canViewFinancials"
  | "canManageStaff"
  | "canEditRestaurantSettings";

export function defaultPermissionsForRole(
  role: "owner" | "manager" | "cashier" | "order_manager" | "kitchen"
) {
  switch (role) {
    case "owner":
      return {
        canManageMenu: true,
        canManageOrders: true,
        canManageTables: true,
        canViewFinancials: true,
        canManageStaff: true,
        canEditRestaurantSettings: true,
      };
    case "manager":
      return {
        canManageMenu: true,
        canManageOrders: true,
        canManageTables: true,
        canViewFinancials: true,
        canManageStaff: true,
        canEditRestaurantSettings: false,
      };
    case "cashier":
      return {
        canManageMenu: false,
        canManageOrders: true,
        canManageTables: true,
        canViewFinancials: false,
        canManageStaff: false,
        canEditRestaurantSettings: false,
      };
    case "order_manager":
      return {
        canManageMenu: false,
        canManageOrders: true,
        canManageTables: true,
        canViewFinancials: false,
        canManageStaff: false,
        canEditRestaurantSettings: false,
      };
    case "kitchen":
      return {
        canManageMenu: false,
        canManageOrders: true,
        canManageTables: false,
        canViewFinancials: false,
        canManageStaff: false,
        canEditRestaurantSettings: false,
      };
  }
}

export async function requireIdentity(ctx: AuthCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) {
    throw new ConvexError("UNAUTHENTICATED: Please sign in with Google.");
  }
  return identity;
}

export async function requireProfile(ctx: AuthCtx): Promise<Doc<"profiles">> {
  const identity = await requireIdentity(ctx);
  const profile = await ctx.db
    .query("profiles")
    .withIndex("by_auth_subject", (q) => q.eq("authSubject", identity.subject))
    .unique();

  if (!profile) {
    throw new ConvexError("PROFILE_NOT_FOUND: Please complete account setup.");
  }
  if (profile.status === "suspended") {
    throw new ConvexError("ACCOUNT_SUSPENDED: Your account has been suspended.");
  }
  if (profile.status === "deleted") {
    throw new ConvexError("ACCOUNT_DELETED: This account is no longer active.");
  }
  return profile;
}

export async function requireAdmin(ctx: AuthCtx): Promise<Doc<"profiles">> {
  const profile = await requireProfile(ctx);
  if (profile.accountType !== "admin") {
    throw new ConvexError("FORBIDDEN: Administrator privileges required.");
  }
  return profile;
}

export async function requireRestaurantPermission(
  ctx: AuthCtx,
  restaurantId: Id<"restaurants">,
  permission: StaffPermissionKey
): Promise<{
  profile: Doc<"profiles">;
  restaurant: Doc<"restaurants">;
  staff?: Doc<"restaurant_staff">;
}> {
  const profile = await requireProfile(ctx);
  const restaurant = await ctx.db.get(restaurantId);
  if (!restaurant) {
    throw new ConvexError("NOT_FOUND: Restaurant does not exist.");
  }

  // Administrators and restaurant owners have full authority
  if (profile.accountType === "admin" || restaurant.ownerProfileId === profile._id) {
    return { profile, restaurant };
  }

  const staff = await ctx.db
    .query("restaurant_staff")
    .withIndex("by_restaurant_and_profile", (q) =>
      q.eq("restaurantId", restaurantId).eq("profileId", profile._id)
    )
    .unique();

  if (!staff || !staff.isActive) {
    throw new ConvexError("FORBIDDEN: You do not have access to this restaurant.");
  }

  if (!staff.permissions[permission]) {
    throw new ConvexError(
      `FORBIDDEN: Missing required restaurant permission (${permission}).`
    );
  }

  return { profile, restaurant, staff };
}

export async function writeAuditLog(
  ctx: MutationCtx,
  params: {
    actorProfileId?: Id<"profiles">;
    action: string;
    entityType: string;
    entityId?: string;
    metadata?: Record<string, unknown>;
  }
) {
  await ctx.db.insert("audit_logs", {
    actorProfileId: params.actorProfileId,
    action: params.action,
    entityType: params.entityType,
    entityId: params.entityId,
    metadataJson: params.metadata ? JSON.stringify(params.metadata) : undefined,
    createdAt: Date.now(),
  });
}

export function generateOpaqueToken(prefix: string): string {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${prefix}_${hex}`;
}

export function generateReference(prefix: string): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  const rand = Array.from(bytes, (b) => b.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
  return `${prefix}-${y}${m}${d}-${rand}`;
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Validates and normalizes a Sierra Leone mobile money phone number to E.164 (+232XXXXXXXX).
 * Accepts "076123456", "76123456", "23276123456", or "+23276123456".
 */
export function normalizeSierraLeonePhone(raw: string): string {
  const digits = raw.replace(/[\s\-()]/g, "");
  let normalized = digits;
  if (normalized.startsWith("+232")) {
    normalized = normalized.slice(4);
  } else if (normalized.startsWith("232")) {
    normalized = normalized.slice(3);
  } else if (normalized.startsWith("0")) {
    normalized = normalized.slice(1);
  }

  if (!/^\d{8}$/.test(normalized)) {
    throw new ConvexError(
      "VALIDATION_ERROR: Enter a valid 8-digit Sierra Leone mobile number (e.g., +232 76 123 456)."
    );
  }
  return `+232${normalized}`;
}

/**
 * Server-side rate limiter backed by the `rate_limits` Convex table.
 */
export async function enforceRateLimit(
  ctx: MutationCtx,
  bucketKey: string,
  maxRequests: number,
  windowMs: number
) {
  const now = Date.now();
  const existing = await ctx.db
    .query("rate_limits")
    .withIndex("by_bucket_key", (q) => q.eq("bucketKey", bucketKey))
    .unique();

  if (!existing) {
    await ctx.db.insert("rate_limits", {
      bucketKey,
      windowStart: now,
      count: 1,
      updatedAt: now,
    });
    return;
  }

  if (now - existing.windowStart > windowMs) {
    await ctx.db.patch(existing._id, {
      windowStart: now,
      count: 1,
      updatedAt: now,
    });
    return;
  }

  if (existing.count >= maxRequests) {
    throw new ConvexError(
      "RATE_LIMITED: Too many requests in a short period. Please wait a moment and try again."
    );
  }

  await ctx.db.patch(existing._id, {
    count: existing.count + 1,
    updatedAt: now,
  });
}
