import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import {
  defaultPermissionsForRole,
  generateOpaqueToken,
  requireIdentity,
  requireProfile,
  slugify,
  writeAuditLog,
} from "./lib/auth";

/**
 * Syncs or creates a user profile after Google OAuth sign-in.
 * Public sign-in NEVER grants admin privileges.
 */
export const syncGoogleProfile = mutation({
  args: {
    fullName: v.optional(v.string()),
    avatarUrl: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const identity = await requireIdentity(ctx);
    const now = Date.now();

    const existing = await ctx.db
      .query("profiles")
      .withIndex("by_auth_subject", (q) => q.eq("authSubject", identity.subject))
      .unique();

    if (existing) {
      if (existing.status === "suspended") {
        throw new ConvexError("ACCOUNT_SUSPENDED: Contact ChopPay support.");
      }
      await ctx.db.patch(existing._id, {
        fullName: existing.fullName || args.fullName || identity.name || existing.email.split("@")[0],
        avatarUrl: existing.avatarUrl ?? args.avatarUrl ?? identity.pictureUrl,
        updatedAt: now,
      });
      return await ctx.db.get(existing._id);
    }

    const email = (identity.email ?? "").toLowerCase();
    if (!email) {
      throw new ConvexError("INVALID_AUTH: Google account must include an email address.");
    }

    // Check if invited as staff before assigning default customer role
    const pendingInvite = await ctx.db
      .query("employee_invitations")
      .withIndex("by_email", (q) => q.eq("inviteeEmail", email))
      .filter((q) => q.eq(q.field("status"), "pending"))
      .first();

    const profileId = await ctx.db.insert("profiles", {
      authSubject: identity.subject,
      email,
      fullName: args.fullName ?? identity.name ?? email.split("@")[0],
      avatarUrl: args.avatarUrl ?? identity.pictureUrl,
      accountType: pendingInvite ? "staff" : "customer",
      onboardingCompleted: false,
      defaultCity: "Freetown",
      defaultDistrict: "Western Area Urban",
      notificationPreferences: {
        orderUpdates: true,
        paymentAlerts: true,
        restaurantOffers: true,
      },
      status: "active",
      createdAt: now,
      updatedAt: now,
    });

    await writeAuditLog(ctx, {
      actorProfileId: profileId,
      action: "profile.created_google_oauth",
      entityType: "profiles",
      entityId: profileId,
      metadata: { email },
    });

    await ctx.scheduler.runAfter(0, internal.emailOutbox.enqueueEmail, {
      dedupeKey: `welcome_${profileId}`,
      toEmail: email,
      templateType: "registration",
      subject: "Welcome to ChopPay Sierra Leone!",
      textBody: `Hello ${args.fullName ?? identity.name ?? "there"}, welcome to ChopPay — Order Food. Pay Easily. Enjoy More.`,
      htmlBody: `<h2>Welcome to ChopPay Sierra Leone!</h2><p>Your Google account (${email}) is now registered with ChopPay.</p>`,
    });

    return await ctx.db.get(profileId);
  },
});

export const getCurrentProfile = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;

    const profile = await ctx.db
      .query("profiles")
      .withIndex("by_auth_subject", (q) => q.eq("authSubject", identity.subject))
      .unique();

    if (!profile) return null;

    // Include staff restaurant links if applicable
    const staffLinks = await ctx.db
      .query("restaurant_staff")
      .withIndex("by_profile", (q) => q.eq("profileId", profile._id))
      .filter((q) => q.eq(q.field("isActive"), true))
      .collect();

    const ownedRestaurants = await ctx.db
      .query("restaurants")
      .withIndex("by_owner", (q) => q.eq("ownerProfileId", profile._id))
      .collect();

    return {
      profile,
      ownedRestaurants,
      staffLinks,
    };
  },
});

/**
 * Completes onboarding as an Individual Customer.
 */
export const completeCustomerOnboarding = mutation({
  args: {
    fullName: v.string(),
    phoneNumber: v.optional(v.string()),
    defaultCity: v.string(),
    defaultDistrict: v.string(),
    acceptedTerms: v.boolean(),
  },
  handler: async (ctx, args) => {
    const profile = await requireProfile(ctx);
    if (!args.acceptedTerms) {
      throw new ConvexError("VALIDATION_ERROR: You must accept Terms & Privacy Policy.");
    }
    if (args.fullName.trim().length < 2) {
      throw new ConvexError("VALIDATION_ERROR: Please enter your full name.");
    }

    const now = Date.now();
    await ctx.db.patch(profile._id, {
      fullName: args.fullName.trim(),
      phoneNumber: args.phoneNumber?.trim(),
      accountType: profile.accountType === "admin" ? "admin" : "customer",
      defaultCity: args.defaultCity.trim(),
      defaultDistrict: args.defaultDistrict.trim(),
      onboardingCompleted: true,
      termsAcceptedAt: now,
      privacyAcceptedAt: now,
      updatedAt: now,
    });

    return await ctx.db.get(profile._id);
  },
});

/**
 * Completes onboarding as an Individual Restaurant Owner or Registered Company/Business.
 * New restaurants always start as "pending" until an authorized Administrator verifies them.
 */
export const completeRestaurantOnboarding = mutation({
  args: {
    accountKind: v.union(v.literal("restaurant_owner"), v.literal("business")),
    ownerFullName: v.string(),
    phoneNumber: v.string(),
    acceptedTerms: v.boolean(),
    // Business fields (required when accountKind === "business")
    legalBusinessName: v.optional(v.string()),
    tradingName: v.optional(v.string()),
    registrationNumber: v.optional(v.string()),
    businessAddress: v.optional(v.string()),
    // Restaurant fields
    restaurantName: v.string(),
    restaurantDescription: v.string(),
    cuisineLabel: v.string(),
    restaurantAddress: v.string(),
    city: v.string(),
    district: v.string(),
    operatingHours: v.string(),
    supportsDelivery: v.boolean(),
    supportsDineIn: v.boolean(),
    supportsPreOrder: v.boolean(),
    verificationDocumentStorageId: v.optional(v.id("_storage")),
    registrationPaymentReference: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const profile = await requireProfile(ctx);
    if (!args.acceptedTerms) {
      throw new ConvexError("VALIDATION_ERROR: Terms and Privacy consent is required.");
    }
    if (args.restaurantName.trim().length < 2) {
      throw new ConvexError("VALIDATION_ERROR: Restaurant name is required.");
    }

    const now = Date.now();
    let businessId = undefined;

    if (args.accountKind === "business") {
      if (!args.legalBusinessName?.trim()) {
        throw new ConvexError(
          "VALIDATION_ERROR: Legal business name is required for registered companies."
        );
      }
      businessId = await ctx.db.insert("businesses", {
        ownerProfileId: profile._id,
        legalBusinessName: args.legalBusinessName.trim(),
        tradingName: (args.tradingName ?? args.restaurantName).trim(),
        registrationNumber: args.registrationNumber?.trim(),
        representativeName: args.ownerFullName.trim(),
        representativePhone: args.phoneNumber.trim(),
        representativeEmail: profile.email,
        businessAddress: (args.businessAddress ?? args.restaurantAddress).trim(),
        city: args.city.trim(),
        district: args.district.trim(),
        verificationStatus: "pending",
        createdAt: now,
        updatedAt: now,
      });
    }

    const baseSlug = slugify(args.restaurantName);
    const uniqueSlug = `${baseSlug}-${String(now).slice(-4)}`;
    const verificationDocumentUrl = args.verificationDocumentStorageId
      ? (await ctx.storage.getUrl(args.verificationDocumentStorageId)) ?? undefined
      : undefined;

    const restaurantId = await ctx.db.insert("restaurants", {
      ownerProfileId: profile._id,
      businessId,
      name: args.restaurantName.trim(),
      slug: uniqueSlug,
      description: args.restaurantDescription.trim(),
      cuisineLabel: args.cuisineLabel.trim(),
      phone: args.phoneNumber.trim(),
      email: profile.email,
      address: args.restaurantAddress.trim(),
      city: args.city.trim(),
      district: args.district.trim(),
      operatingHours: args.operatingHours.trim(),
      isOpenNow: true,
      supportsDelivery: args.supportsDelivery,
      supportsDineIn: args.supportsDineIn,
      supportsPreOrder: args.supportsPreOrder,
      allowsPartialTablePayment: true,
      deliveryFeeMinor: 2500, // NLe 25.00 default editable by owner
      minimumOrderMinor: 0,
      estimatedDeliveryMinutes: 30,
      currencyCode: "SLE",
      averageRating: 0,
      reviewCount: 0,
      verificationStatus: "pending",
      verificationDocumentStorageId: args.verificationDocumentStorageId,
      verificationDocumentUrl,
      registrationPaymentReference: args.registrationPaymentReference?.trim(),
      restaurantQrToken: generateOpaqueToken("choppay_rest"),
      createdAt: now,
      updatedAt: now,
    });

    await ctx.db.insert("restaurant_locations", {
      restaurantId,
      branchName: "Main Branch",
      addressLine: args.restaurantAddress.trim(),
      city: args.city.trim(),
      district: args.district.trim(),
      phone: args.phoneNumber.trim(),
      isPrimary: true,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.db.insert("restaurant_staff", {
      restaurantId,
      profileId: profile._id,
      role: "owner",
      permissions: defaultPermissionsForRole("owner"),
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.db.patch(profile._id, {
      fullName: args.ownerFullName.trim(),
      phoneNumber: args.phoneNumber.trim(),
      accountType: args.accountKind,
      defaultCity: args.city.trim(),
      defaultDistrict: args.district.trim(),
      onboardingCompleted: true,
      termsAcceptedAt: now,
      privacyAcceptedAt: now,
      updatedAt: now,
    });

    if (args.registrationPaymentReference?.trim()) {
      const regRef = args.registrationPaymentReference.trim();
      const regPayment = await ctx.db
        .query("payments")
        .withIndex("by_reference", (q) => q.eq("transactionReference", regRef))
        .unique();
      if (regPayment) {
        await ctx.db.patch(regPayment._id, { restaurantId, updatedAt: now });
        const regTxn = await ctx.db
          .query("transactions")
          .withIndex("by_payment", (q) => q.eq("paymentId", regPayment._id))
          .unique();
        if (regTxn) {
          await ctx.db.patch(regTxn._id, { restaurantId, updatedAt: now });
        }
        if (regPayment.status !== "succeeded") {
          await ctx.scheduler.runAfter(
            0,
            internal.payments.verifyRegistrationPaymentByRefInternal,
            { transactionReference: regRef }
          );
        }
      }
    }

    await writeAuditLog(ctx, {
      actorProfileId: profile._id,
      action: "restaurant.registered_pending_verification",
      entityType: "restaurants",
      entityId: restaurantId,
      metadata: { accountKind: args.accountKind, businessId },
    });

    await ctx.scheduler.runAfter(0, internal.emailOutbox.enqueueEmail, {
      dedupeKey: `rest_onboard_${restaurantId}`,
      toEmail: profile.email,
      templateType: "restaurant_onboarding",
      subject: `ChopPay Restaurant Application Received — ${args.restaurantName.trim()}`,
      textBody: `We have received your restaurant onboarding submission for ${args.restaurantName.trim()}. An authorized ChopPay Administrator will review and verify your account shortly.`,
      htmlBody: `<h2>Restaurant Application Received</h2><p><strong>${args.restaurantName.trim()}</strong> is now pending administrator verification on ChopPay Sierra Leone.</p>`,
    });

    return {
      profile: await ctx.db.get(profile._id),
      restaurant: await ctx.db.get(restaurantId),
    };
  },
});

export const updateProfile = mutation({
  args: {
    fullName: v.optional(v.string()),
    phoneNumber: v.optional(v.string()),
    defaultCity: v.optional(v.string()),
    defaultDistrict: v.optional(v.string()),
    avatarStorageId: v.optional(v.id("_storage")),
    removeAvatar: v.optional(v.boolean()),
    notificationPreferences: v.optional(
      v.object({
        orderUpdates: v.boolean(),
        paymentAlerts: v.boolean(),
        restaurantOffers: v.boolean(),
      })
    ),
  },
  handler: async (ctx, args) => {
    const profile = await requireProfile(ctx);
    let resolvedAvatarUrl: string | undefined = undefined;
    if (args.avatarStorageId) {
      const url = await ctx.storage.getUrl(args.avatarStorageId);
      if (!url) {
        throw new ConvexError(
          "UPLOAD_ERROR: Uploaded profile image could not be resolved from storage."
        );
      }
      resolvedAvatarUrl = url;
    }

    await ctx.db.patch(profile._id, {
      ...(args.fullName !== undefined ? { fullName: args.fullName.trim() } : {}),
      ...(args.phoneNumber !== undefined
        ? { phoneNumber: args.phoneNumber.trim() }
        : {}),
      ...(args.defaultCity !== undefined
        ? { defaultCity: args.defaultCity.trim() }
        : {}),
      ...(args.defaultDistrict !== undefined
        ? { defaultDistrict: args.defaultDistrict.trim() }
        : {}),
      ...(resolvedAvatarUrl !== undefined
        ? { avatarUrl: resolvedAvatarUrl }
        : args.removeAvatar
          ? { avatarUrl: undefined }
          : {}),
      ...(args.notificationPreferences !== undefined
        ? { notificationPreferences: args.notificationPreferences }
        : {}),
      updatedAt: Date.now(),
    });
    return await ctx.db.get(profile._id);
  },
});

export const listAddresses = query({
  args: {},
  handler: async (ctx) => {
    const profile = await requireProfile(ctx);
    return await ctx.db
      .query("customer_addresses")
      .withIndex("by_customer", (q) => q.eq("customerProfileId", profile._id))
      .collect();
  },
});

export const saveAddress = mutation({
  args: {
    addressId: v.optional(v.id("customer_addresses")),
    label: v.string(),
    addressLine: v.string(),
    landmark: v.optional(v.string()),
    city: v.string(),
    district: v.string(),
    phoneNumber: v.optional(v.string()),
    isDefault: v.boolean(),
  },
  handler: async (ctx, args) => {
    const profile = await requireProfile(ctx);
    const now = Date.now();

    if (args.isDefault) {
      const existing = await ctx.db
        .query("customer_addresses")
        .withIndex("by_customer", (q) => q.eq("customerProfileId", profile._id))
        .collect();
      for (const addr of existing) {
        if (addr.isDefault && addr._id !== args.addressId) {
          await ctx.db.patch(addr._id, { isDefault: false, updatedAt: now });
        }
      }
    }

    if (args.addressId) {
      const target = await ctx.db.get(args.addressId);
      if (!target || target.customerProfileId !== profile._id) {
        throw new ConvexError("FORBIDDEN: Address not found.");
      }
      await ctx.db.patch(args.addressId, {
        label: args.label.trim(),
        addressLine: args.addressLine.trim(),
        landmark: args.landmark?.trim(),
        city: args.city.trim(),
        district: args.district.trim(),
        phoneNumber: args.phoneNumber?.trim(),
        isDefault: args.isDefault,
        updatedAt: now,
      });
      return args.addressId;
    }

    return await ctx.db.insert("customer_addresses", {
      customerProfileId: profile._id,
      label: args.label.trim(),
      addressLine: args.addressLine.trim(),
      landmark: args.landmark?.trim(),
      city: args.city.trim(),
      district: args.district.trim(),
      phoneNumber: args.phoneNumber?.trim(),
      isDefault: args.isDefault,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const deleteAddress = mutation({
  args: { addressId: v.id("customer_addresses") },
  handler: async (ctx, args) => {
    const profile = await requireProfile(ctx);
    const target = await ctx.db.get(args.addressId);
    if (!target || target.customerProfileId !== profile._id) {
      throw new ConvexError("FORBIDDEN: Address not found.");
    }
    await ctx.db.delete(args.addressId);
  },
});

export const listNotifications = query({
  args: {},
  handler: async (ctx) => {
    const profile = await requireProfile(ctx);
    return await ctx.db
      .query("notifications")
      .withIndex("by_profile", (q) => q.eq("profileId", profile._id))
      .order("desc")
      .take(50);
  },
});

export const markNotificationRead = mutation({
  args: { notificationId: v.id("notifications") },
  handler: async (ctx, args) => {
    const profile = await requireProfile(ctx);
    const notif = await ctx.db.get(args.notificationId);
    if (!notif || notif.profileId !== profile._id) {
      throw new ConvexError("FORBIDDEN: Notification not found.");
    }
    await ctx.db.patch(args.notificationId, { isRead: true });
  },
});
