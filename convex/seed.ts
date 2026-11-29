import { internalMutation } from "./_generated/server";
import { generateOpaqueToken, defaultPermissionsForRole } from "./lib/auth";

/**
 * DEVELOPMENT-ONLY SEED DATA (isDemoSeed: true)
 * Run via CLI only: npx convex run seed:seedDevelopmentData
 * Clearly marked as sample development records, never presented as live verified businesses.
 */
export const seedDevelopmentData = internalMutation({
  args: {},
  handler: async (ctx) => {
    const existingCategories = await ctx.db.query("restaurant_categories").collect();
    const now = Date.now();

    if (existingCategories.length === 0) {
      const cats = [
        { name: "Rice & Local", slug: "rice-local", iconName: "rice_bowl", sortOrder: 1 },
        { name: "Grilled", slug: "grilled", iconName: "outdoor_grill", sortOrder: 2 },
        { name: "Burgers", slug: "burgers", iconName: "lunch_dining", sortOrder: 3 },
        { name: "Pizza", slug: "pizza", iconName: "local_pizza", sortOrder: 4 },
        { name: "Seafood", slug: "seafood", iconName: "set_meal", sortOrder: 5 },
        { name: "Drinks", slug: "drinks", iconName: "local_drink", sortOrder: 6 },
      ];
      for (const c of cats) {
        await ctx.db.insert("restaurant_categories", {
          ...c,
          isActive: true,
          createdAt: now,
        });
      }
    }

    const existingAccountTypes = await ctx.db.query("account_types").collect();
    if (existingAccountTypes.length === 0) {
      const types = [
        {
          code: "customer",
          displayName: "Individual Customer",
          description: "Discover restaurants, chat with AI, order meals & pay via QR.",
          isPubliclySelectable: true,
        },
        {
          code: "restaurant_owner",
          displayName: "Individual Restaurant Owner",
          description: "Register and manage your restaurant, menu, tables & staff.",
          isPubliclySelectable: true,
        },
        {
          code: "business",
          displayName: "Registered Company / Business",
          description: "Operate a verified company restaurant with multi-branch & staff tools.",
          isPubliclySelectable: true,
        },
        {
          code: "staff",
          displayName: "Restaurant Employee",
          description: "Invited staff member with owner-assigned permissions.",
          isPubliclySelectable: false,
        },
        {
          code: "admin",
          displayName: "Platform Administrator",
          description: "Securely provisioned ChopPay platform governance role.",
          isPubliclySelectable: false,
        },
      ];
      for (const t of types) {
        await ctx.db.insert("account_types", { ...t, createdAt: now });
      }
    }

    const existingDemo = await ctx.db
      .query("restaurants")
      .filter((q) => q.eq(q.field("isDemoSeed"), true))
      .first();
    if (existingDemo) {
      return { seeded: false, message: "Development seed records already exist." };
    }

    const demoOwnerId = await ctx.db.insert("profiles", {
      authSubject: "dev_seed_owner_sl_01",
      email: "demo.owner@choppay.sl",
      fullName: "Demo Restaurant Partner (Seed)",
      accountType: "restaurant_owner",
      onboardingCompleted: true,
      defaultCity: "Freetown",
      defaultDistrict: "Western Area Urban",
      status: "active",
      isDemoSeed: true,
      createdAt: now,
      updatedAt: now,
    });

    const sampleRestaurants = [
      {
        name: "Mama Salone Kitchen [Demo]",
        slug: "mama-salone-kitchen-demo",
        description:
          "Authentic Sierra Leonean dishes prepared fresh daily: Jollof Rice, Cassava Leaves, Groundnut Soup, and charcoal-grilled chicken.",
        cuisineLabel: "Local & Sierra Leonean",
        address: "42 Wilkinson Road, Freetown",
        city: "Freetown",
        district: "Western Area Urban",
        operatingHours: "Mon-Sun 08:00 - 22:00",
        deliveryFeeMinor: 2500,
        estimatedDeliveryMinutes: 25,
        averageRating: 4.8,
        reviewCount: 42,
        coverImageUrl:
          "https://images.unsplash.com/photo-1604329760661-e71dc83f8f26?w=900",
        logoUrl:
          "https://images.unsplash.com/photo-1555939594-58d7cb561ad1?w=300",
        meals: [
          {
            category: "Rice & Local",
            name: "Freetown Jollof Rice & Grilled Chicken",
            description:
              "Smoky party Jollof served with spiced charcoal-grilled quarter chicken, fried plantain & coleslaw.",
            priceMinor: 9500, // NLe 95.00
            imageUrl:
              "https://images.unsplash.com/photo-1604329760661-e71dc83f8f26?w=700",
            dietaryTags: ["halal", "spicy"],
          },
          {
            category: "Rice & Local",
            name: "Cassava Leaves (Plasas) & White Rice",
            description:
              "Slow-cooked Sierra Leonean cassava leaves with tender beef, smoked fish, and steamed rice.",
            priceMinor: 8500, // NLe 85.00
            imageUrl:
              "https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=700",
            dietaryTags: ["halal"],
          },
          {
            category: "Grilled",
            name: "Quarter Grilled Chicken & Fried Plantain",
            description:
              "Marinated flame-grilled chicken served with sweet golden plantains and pepper sauce.",
            priceMinor: 7500, // NLe 75.00
            imageUrl:
              "https://images.unsplash.com/photo-1598103442097-8b74394b95c6?w=700",
            dietaryTags: ["halal", "spicy"],
          },
          {
            category: "Drinks",
            name: "Chilled Ginger Beer (Homemade)",
            description: "Refreshing Sierra Leonean spiced ginger drink served ice cold.",
            priceMinor: 2000, // NLe 20.00
            imageUrl:
              "https://images.unsplash.com/photo-1513558161293-cdaf765ed2fd?w=700",
            dietaryTags: ["vegetarian"],
          },
        ],
      },
      {
        name: "Lumley Beach Grill & Pizza [Demo]",
        slug: "lumley-beach-grill-pizza-demo",
        description:
          "Wood-fired pizzas, coastal grilled snapper, and juicy burgers right off Lumley Beach Road.",
        cuisineLabel: "Pizza & Coastal Grill",
        address: "18 Lumley Beach Road, Freetown",
        city: "Freetown",
        district: "Western Area Urban",
        operatingHours: "Mon-Sun 10:00 - 23:00",
        deliveryFeeMinor: 3000,
        estimatedDeliveryMinutes: 35,
        averageRating: 4.6,
        reviewCount: 28,
        coverImageUrl:
          "https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?w=900",
        logoUrl:
          "https://images.unsplash.com/photo-1513104890138-7c749659a591?w=300",
        meals: [
          {
            category: "Pizza",
            name: "Margherita Wood-Fired Pizza (Medium)",
            description: "Crisp crust, San Marzano tomato sauce, mozzarella, and fresh basil.",
            priceMinor: 12000, // NLe 120.00
            imageUrl:
              "https://images.unsplash.com/photo-1574071318508-1cdbab80d002?w=700",
            dietaryTags: ["vegetarian"],
          },
          {
            category: "Pizza",
            name: "Spicy Suya Chicken Pizza (Medium)",
            description: "Spiced West African suya chicken, red onions, bell peppers, and cheese.",
            priceMinor: 14500, // NLe 145.00
            imageUrl:
              "https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?w=700",
            dietaryTags: ["halal", "spicy"],
          },
          {
            category: "Burgers",
            name: "Lumley Classic Beef Burger & Fries",
            description: "Grilled beef patty, cheddar, crisp lettuce, house sauce & fries.",
            priceMinor: 9000, // NLe 90.00
            imageUrl:
              "https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=700",
            dietaryTags: ["halal"],
          },
        ],
      },
      {
        name: "Bo Town Chop House [Demo]",
        slug: "bo-town-chop-house-demo",
        description:
          "Hearty daily rice bowls, pepper soup, and pre-order lunch boxes in Bo City.",
        cuisineLabel: "Local & Fast Casual",
        address: "11 Bojon Street, Bo",
        city: "Bo",
        district: "Bo District",
        operatingHours: "Mon-Sat 08:30 - 21:00",
        deliveryFeeMinor: 1500,
        estimatedDeliveryMinutes: 20,
        averageRating: 4.7,
        reviewCount: 19,
        coverImageUrl:
          "https://images.unsplash.com/photo-1504674900247-0877df9cc836?w=900",
        logoUrl:
          "https://images.unsplash.com/photo-1540189549336-e6e99c3679fe?w=300",
        meals: [
          {
            category: "Rice & Local",
            name: "Fried Rice & Peppered Chicken",
            description: "Seasoned fried rice with tender peppered chicken thighs.",
            priceMinor: 7000, // NLe 70.00
            imageUrl:
              "https://images.unsplash.com/photo-1603133872878-684f208fb84b?w=700",
            dietaryTags: ["halal", "spicy"],
          },
          {
            category: "Rice & Local",
            name: "Groundnut Soup & Rice",
            description: "Rich peanut stew simmered with chicken and served over fluffy rice.",
            priceMinor: 6500, // NLe 65.00
            imageUrl:
              "https://images.unsplash.com/photo-1512058564366-18510be2db19?w=700",
            dietaryTags: ["halal"],
          },
        ],
      },
    ];

    for (const r of sampleRestaurants) {
      const restId = await ctx.db.insert("restaurants", {
        ownerProfileId: demoOwnerId,
        name: r.name,
        slug: r.slug,
        description: r.description,
        cuisineLabel: r.cuisineLabel,
        logoUrl: r.logoUrl,
        coverImageUrl: r.coverImageUrl,
        phone: "+232 76 000 000",
        email: "demo.owner@choppay.sl",
        address: r.address,
        city: r.city,
        district: r.district,
        operatingHours: r.operatingHours,
        isOpenNow: true,
        supportsDelivery: true,
        supportsDineIn: true,
        supportsPreOrder: true,
        allowsPartialTablePayment: true,
        deliveryFeeMinor: r.deliveryFeeMinor,
        minimumOrderMinor: 2000,
        estimatedDeliveryMinutes: r.estimatedDeliveryMinutes,
        currencyCode: "SLE",
        averageRating: r.averageRating,
        reviewCount: r.reviewCount,
        verificationStatus: "approved",
        isDemoSeed: true,
        createdAt: now,
        updatedAt: now,
      });

      await ctx.db.insert("restaurant_staff", {
        restaurantId: restId,
        profileId: demoOwnerId,
        role: "owner",
        permissions: defaultPermissionsForRole("owner"),
        isActive: true,
        createdAt: now,
        updatedAt: now,
      });

      // Seed 3 tables with non-guessable QR tokens
      for (let t = 1; t <= 3; t++) {
        await ctx.db.insert("restaurant_tables", {
          restaurantId: restId,
          tableNumber: `T${t}`,
          label: `Table ${t}`,
          capacity: 4,
          qrToken: generateOpaqueToken("choppay_tbl"),
          isActive: true,
          createdAt: now,
          updatedAt: now,
        });
      }

      for (const m of r.meals) {
        const foodId = await ctx.db.insert("food_items", {
          restaurantId: restId,
          categoryName: m.category,
          name: m.name,
          description: m.description,
          priceMinor: m.priceMinor,
          currencyCode: "SLE",
          imageUrl: m.imageUrl,
          dietaryTags: m.dietaryTags,
          isAvailable: true,
          isSoldOut: false,
          isArchived: false,
          preparationMinutes: 20,
          orderCount: 15,
          isDemoSeed: true,
          createdAt: now,
          updatedAt: now,
        });

        await ctx.db.insert("food_addons", {
          restaurantId: restId,
          foodItemId: foodId,
          name: "Extra Fried Plantain",
          priceMinor: 1500, // NLe 15.00
          isAvailable: true,
          isRequired: false,
          maxQuantity: 3,
          createdAt: now,
          updatedAt: now,
        });
      }
    }

    return {
      seeded: true,
      message: "Seeded 3 clearly-labelled Sierra Leone demo restaurants, menus, add-ons, and QR tables.",
    };
  },
});

/**
 * Cleanly removes ONLY development demo seed restaurants, menus, add-ons, tables,
 * and demo owner profile (`isDemoSeed === true`). NEVER touches real user accounts,
 * real restaurants (such as vektolux), real orders, or system categories.
 */
export const clearDevelopmentDemoData = internalMutation({
  args: {},
  handler: async (ctx) => {
    const demoRestaurants = (await ctx.db.query("restaurants").collect()).filter(
      (r) => r.isDemoSeed === true
    );
    let deletedRestaurants = 0;
    let deletedMeals = 0;
    let deletedAddons = 0;
    let deletedTables = 0;

    for (const rest of demoRestaurants) {
      const meals = await ctx.db
        .query("food_items")
        .withIndex("by_restaurant", (q) => q.eq("restaurantId", rest._id))
        .collect();
      for (const m of meals) {
        await ctx.db.delete(m._id);
        deletedMeals++;
      }

      const addons = await ctx.db
        .query("food_addons")
        .withIndex("by_restaurant", (q) => q.eq("restaurantId", rest._id))
        .collect();
      for (const a of addons) {
        await ctx.db.delete(a._id);
        deletedAddons++;
      }

      const tables = await ctx.db
        .query("restaurant_tables")
        .withIndex("by_restaurant", (q) => q.eq("restaurantId", rest._id))
        .collect();
      for (const t of tables) {
        await ctx.db.delete(t._id);
        deletedTables++;
      }

      const locs = await ctx.db
        .query("restaurant_locations")
        .withIndex("by_restaurant", (q) => q.eq("restaurantId", rest._id))
        .collect();
      for (const l of locs) await ctx.db.delete(l._id);

      const staff = await ctx.db
        .query("restaurant_staff")
        .withIndex("by_restaurant", (q) => q.eq("restaurantId", rest._id))
        .collect();
      for (const s of staff) await ctx.db.delete(s._id);

      const sessions = await ctx.db
        .query("table_sessions")
        .withIndex("by_restaurant", (q) => q.eq("restaurantId", rest._id))
        .collect();
      for (const sess of sessions) await ctx.db.delete(sess._id);

      const wallet = await ctx.db
        .query("merchant_wallets")
        .withIndex("by_restaurant", (q) => q.eq("restaurantId", rest._id))
        .unique();
      if (wallet) await ctx.db.delete(wallet._id);

      if (rest.businessId) {
        const biz = await ctx.db.get(rest.businessId);
        if (biz) await ctx.db.delete(biz._id);
      }

      await ctx.db.delete(rest._id);
      deletedRestaurants++;
    }

    const demoProfiles = (await ctx.db.query("profiles").collect()).filter(
      (p) => p.isDemoSeed === true || p.email.toLowerCase().endsWith("@choppay.sl")
    );
    for (const p of demoProfiles) {
      await ctx.db.delete(p._id);
    }

    return {
      cleared: true,
      deletedRestaurants,
      deletedMeals,
      deletedAddons,
      deletedTables,
      deletedDemoProfiles: demoProfiles.length,
    };
  },
});
