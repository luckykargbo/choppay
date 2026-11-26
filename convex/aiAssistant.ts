import { ConvexError, v } from "convex/values";
import { action, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import { requireProfile } from "./lib/auth";
import { getConfiguredEnv } from "./lib/env";
import { Id } from "./_generated/dataModel";

export interface ExtractedFoodFilters {
  foodKeywords: string[];
  cuisine?: string;
  city?: string;
  maxBudgetMinor?: number;
  peopleCount: number;
  wantsDelivery?: boolean;
  wantsDineIn?: boolean;
  wantsPreOrder?: boolean;
  sortByCheapest?: boolean;
  dietaryTag?: string;
}

/**
 * Deterministic natural-language parser tailored for Sierra Leone food discovery.
 * Serves both as primary structured extractor and rock-solid fallback when no external LLM key is set.
 */
export function parsePromptDeterministically(prompt: string): ExtractedFoodFilters {
  const lower = prompt.toLowerCase();

  // Extract budget in NLe / Le (e.g. "NLe 100", "Le 250", "budget of 150", "under 80")
  let maxBudgetMinor: number | undefined;
  const budgetMatch =
    lower.match(/(?:nle|le|sle)\s*([0-9]+(?:\.[0-9]{1,2})?)/i) ??
    lower.match(/(?:under|below|max|budget(?:\s+of)?|with)\s*(?:nle|le|sle)?\s*([0-9]+(?:\.[0-9]{1,2})?)/i);
  if (budgetMatch) {
    const val = parseFloat(budgetMatch[1]);
    if (!Number.isNaN(val) && val > 0) {
      maxBudgetMinor = Math.round(val * 100);
    }
  }

  // Extract number of people (e.g. "for two people", "for 3 people", "2 of us")
  let peopleCount = 1;
  const numWords: Record<string, number> = {
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
  };
  const digitPeople = lower.match(/for\s+(\d+)\s*(?:people|persons|guests|friends)?/);
  if (digitPeople) {
    peopleCount = Math.max(1, Math.min(20, parseInt(digitPeople[1], 10)));
  } else {
    for (const [word, count] of Object.entries(numWords)) {
      if (lower.includes(`for ${word}`)) {
        peopleCount = count;
        break;
      }
    }
  }

  // Extract Sierra Leonean cities
  const cities = [
    "freetown",
    "bo",
    "kenema",
    "makeni",
    "koidu",
    "waterloo",
    "lunsar",
    "port loko",
    "lumley",
    "aberdeen",
  ];
  let city: string | undefined;
  for (const c of cities) {
    if (lower.includes(c)) {
      city = c === "lumley" || c === "aberdeen" ? "Freetown" : c[0].toUpperCase() + c.slice(1);
      break;
    }
  }

  const wantsDelivery = /\b(deliver|delivery|bring to)\b/.test(lower) || undefined;
  const wantsDineIn = /\b(dine[\s-]?in|sit|table|eat in)\b/.test(lower) || undefined;
  const wantsPreOrder = /\b(pre[\s-]?order|schedule|later|advance)\b/.test(lower) || undefined;
  const sortByCheapest =
    /\b(cheap|cheapest|affordable|lowest|budget)\b/.test(lower) || undefined;

  let dietaryTag: string | undefined;
  if (lower.includes("halal")) dietaryTag = "halal";
  else if (lower.includes("vegetarian") || lower.includes("vegan")) dietaryTag = "vegetarian";
  else if (lower.includes("spicy")) dietaryTag = "spicy";

  // Extract food keywords removing conversational stop words
  const stopWords = new Set([
    "find", "me", "restaurants", "restaurant", "near", "where", "can", "i", "get",
    "good", "want", "what", "food", "buy", "with", "show", "the", "cheapest",
    "meals", "meal", "available", "for", "people", "budget", "of", "that", "offers",
    "offer", "offering", "serve", "serves", "serving", "deliver", "delivers",
    "delivering", "delivery", "to", "my", "location", "dine", "in", "pre",
    "order", "ordering", "which", "has", "eat", "eating", "have", "under", "below",
    "nle", "le", "sle", "a", "an", "and", "or", "is", "are", "do", "does", "at",
    "from", "any", "around", "close", "by", "two", "three", "four", "freetown",
    "bo", "kenema", "makeni", "nearby", "please", "some", "best", "cheap",
    "affordable", "places", "place", "spots", "spot", "option", "options",
  ]);

  const rawTokens = lower
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !stopWords.has(t) && !/^\d+$/.test(t));

  return {
    foodKeywords: Array.from(new Set(rawTokens)),
    city,
    maxBudgetMinor,
    peopleCount,
    wantsDelivery,
    wantsDineIn,
    wantsPreOrder,
    sortByCheapest,
    dietaryTag,
  };
}

/**
 * Grounded database query — ONLY returns real approved restaurants & real available menu items.
 * Never fabricates meals, restaurants, or prices.
 */
export const searchDatabaseForAssistant = internalQuery({
  args: {
    filtersJson: v.string(),
  },
  handler: async (ctx, args) => {
    const filters = JSON.parse(args.filtersJson) as ExtractedFoodFilters;
    let restaurants = await ctx.db
      .query("restaurants")
      .withIndex("by_verification_status", (q) => q.eq("verificationStatus", "approved"))
      .collect();

    if (filters.city) {
      const targetCity = filters.city.toLowerCase();
      const cityMatches = restaurants.filter(
        (r) =>
          r.city.toLowerCase() === targetCity ||
          r.address.toLowerCase().includes(targetCity)
      );
      if (cityMatches.length > 0) {
        restaurants = cityMatches;
      }
    }

    if (filters.wantsDelivery) {
      restaurants = restaurants.filter((r) => r.supportsDelivery);
    }
    if (filters.wantsDineIn) {
      restaurants = restaurants.filter((r) => r.supportsDineIn);
    }
    if (filters.wantsPreOrder) {
      restaurants = restaurants.filter((r) => r.supportsPreOrder);
    }

    const restaurantMap = new Map(restaurants.map((r) => [r._id, r]));
    const allFood = await ctx.db.query("food_items").collect();

    let availableFood = allFood.filter(
      (f) =>
        restaurantMap.has(f.restaurantId) &&
        f.isAvailable &&
        !f.isSoldOut &&
        !f.isArchived
    );

    if (filters.dietaryTag) {
      availableFood = availableFood.filter((f) =>
        f.dietaryTags.some((t) => t.toLowerCase() === filters.dietaryTag)
      );
    }

    // Keyword matching across meal name, description, category, or restaurant name
    if (filters.foodKeywords.length > 0) {
      const scored = availableFood
        .map((f) => {
          const rest = restaurantMap.get(f.restaurantId)!;
          const haystack = `${f.name} ${f.description} ${f.categoryName} ${rest.name} ${rest.cuisineLabel}`.toLowerCase();
          const score = filters.foodKeywords.reduce(
            (acc, kw) => acc + (haystack.includes(kw) ? 1 : 0),
            0
          );
          return { item: f, score };
        })
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score || a.item.priceMinor - b.item.priceMinor);

      availableFood = scored.map((s) => s.item);

      // Also match restaurant names directly
      restaurants = restaurants.filter((r) => {
        const hay = `${r.name} ${r.cuisineLabel} ${r.description}`.toLowerCase();
        const hasMatchingItem = availableFood.some((f) => f.restaurantId === r._id);
        return (
          hasMatchingItem ||
          filters.foodKeywords.some((kw) => hay.includes(kw))
        );
      });
    }

    // Per-person budget filter
    const perPersonBudgetMinor =
      filters.maxBudgetMinor !== undefined
        ? Math.floor(filters.maxBudgetMinor / Math.max(1, filters.peopleCount))
        : undefined;

    let budgetMatchedFood = availableFood;
    let nearbyPriceAlternatives: typeof availableFood = [];

    if (perPersonBudgetMinor !== undefined) {
      budgetMatchedFood = availableFood.filter(
        (f) => f.priceMinor <= perPersonBudgetMinor
      );
      if (budgetMatchedFood.length === 0) {
        // Show closest real alternatives above budget (never invent a cheaper meal!)
        nearbyPriceAlternatives = [...availableFood]
          .sort((a, b) => a.priceMinor - b.priceMinor)
          .slice(0, 4);
      }
    }

    if (filters.sortByCheapest || perPersonBudgetMinor !== undefined) {
      budgetMatchedFood.sort((a, b) => a.priceMinor - b.priceMinor);
    } else {
      budgetMatchedFood.sort((a, b) => b.orderCount - a.orderCount);
    }

    const enrichFood = (f: (typeof availableFood)[number]) => {
      const rest = restaurantMap.get(f.restaurantId)!;
      return {
        _id: f._id,
        restaurantId: f.restaurantId,
        name: f.name,
        description: f.description,
        priceMinor: f.priceMinor,
        imageUrl: f.imageUrl,
        categoryName: f.categoryName,
        isAvailable: f.isAvailable,
        restaurantName: rest.name,
        restaurantCity: rest.city,
        supportsDelivery: rest.supportsDelivery,
        supportsDineIn: rest.supportsDineIn,
        supportsPreOrder: rest.supportsPreOrder,
      };
    };

    return {
      meals: budgetMatchedFood.slice(0, 8).map(enrichFood),
      alternatives: nearbyPriceAlternatives.slice(0, 4).map(enrichFood),
      restaurants: restaurants.slice(0, 6).map((r) => ({
        _id: r._id,
        name: r.name,
        cuisineLabel: r.cuisineLabel,
        city: r.city,
        address: r.address,
        averageRating: r.averageRating,
        reviewCount: r.reviewCount,
        isOpenNow: r.isOpenNow,
        logoUrl: r.logoUrl,
        supportsDelivery: r.supportsDelivery,
        supportsDineIn: r.supportsDineIn,
        supportsPreOrder: r.supportsPreOrder,
      })),
      perPersonBudgetMinor,
    };
  },
});

export const saveAssistantExchange = internalMutation({
  args: {
    customerProfileId: v.id("profiles"),
    conversationId: v.optional(v.id("ai_conversations")),
    userMessage: v.string(),
    assistantText: v.string(),
    extractedFiltersJson: v.string(),
    matchedFoodItemIds: v.array(v.id("food_items")),
    matchedRestaurantIds: v.array(v.id("restaurants")),
    usedFallbackParser: v.boolean(),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    let conversationId = args.conversationId;
    if (!conversationId) {
      conversationId = await ctx.db.insert("ai_conversations", {
        customerProfileId: args.customerProfileId,
        title: args.userMessage.slice(0, 50),
        createdAt: now,
        updatedAt: now,
      });
    } else {
      await ctx.db.patch(conversationId, { updatedAt: now });
    }

    await ctx.db.insert("ai_messages", {
      conversationId,
      customerProfileId: args.customerProfileId,
      sender: "user",
      text: args.userMessage,
      createdAt: now,
    });

    const assistantMsgId = await ctx.db.insert("ai_messages", {
      conversationId,
      customerProfileId: args.customerProfileId,
      sender: "assistant",
      text: args.assistantText,
      extractedFiltersJson: args.extractedFiltersJson,
      matchedFoodItemIds: args.matchedFoodItemIds,
      matchedRestaurantIds: args.matchedRestaurantIds,
      usedFallbackParser: args.usedFallbackParser,
      createdAt: now + 1,
    });

    return { conversationId, assistantMsgId };
  },
});

/**
 * Main AI Food Assistant action:
 * 1. Parses customer natural language (uses Gemini API if GEMINI_API_KEY env var is set, else deterministic fallback)
 * 2. Queries real ChopPay Convex tables ONLY
 * 3. Formats natural language response grounded strictly in real menu prices & availability
 */
export const askFoodAssistant = action({
  args: {
    prompt: v.string(),
    conversationId: v.optional(v.id("ai_conversations")),
  },
  handler: async (ctx, args): Promise<Record<string, unknown>> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new ConvexError("UNAUTHENTICATED: Sign in with Google to use the AI Assistant.");
    }
    const profile = await ctx.runQuery(
      internal.payments.getProfileBySubjectInternal,
      { authSubject: identity.subject }
    );
    if (!profile) {
      throw new ConvexError("PROFILE_NOT_FOUND: Complete onboarding first.");
    }

    const trimmed = args.prompt.trim();
    if (!trimmed) {
      throw new ConvexError("VALIDATION_ERROR: Please enter a food or restaurant request.");
    }

    // Scope guard: keep assistant focused on food & restaurant discovery
    let filters = parsePromptDeterministically(trimmed);
    let usedFallbackParser = true;

    const geminiKey = getConfiguredEnv(process.env.GEMINI_API_KEY);
    if (geminiKey) {
      try {
        const llmResp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${geminiKey}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    {
                      text: `Extract food search filters for ChopPay Sierra Leone as strict JSON only with keys: foodKeywords (string[]), city (string|null), maxBudgetMinor (integer in minor Leone units where NLe 100 = 10000, or null), peopleCount (integer >=1), wantsDelivery (boolean|null), wantsDineIn (boolean|null), wantsPreOrder (boolean|null), sortByCheapest (boolean|null), dietaryTag (string|null). User message: "${trimmed}"`,
                    },
                  ],
                },
              ],
              generationConfig: { responseMimeType: "application/json" },
            }),
          }
        );
        if (llmResp.ok) {
          const json = (await llmResp.json()) as {
            candidates?: Array<{
              content?: { parts?: Array<{ text?: string }> };
            }>;
          };
          const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text;
          if (rawText) {
            const parsed = JSON.parse(rawText) as Partial<ExtractedFoodFilters>;
            filters = {
              foodKeywords: Array.isArray(parsed.foodKeywords)
                ? parsed.foodKeywords.map((k) => String(k).toLowerCase())
                : filters.foodKeywords,
              city: parsed.city ?? filters.city,
              maxBudgetMinor:
                typeof parsed.maxBudgetMinor === "number"
                  ? parsed.maxBudgetMinor
                  : filters.maxBudgetMinor,
              peopleCount:
                typeof parsed.peopleCount === "number" && parsed.peopleCount >= 1
                  ? Math.round(parsed.peopleCount)
                  : filters.peopleCount,
              wantsDelivery: parsed.wantsDelivery ?? filters.wantsDelivery,
              wantsDineIn: parsed.wantsDineIn ?? filters.wantsDineIn,
              wantsPreOrder: parsed.wantsPreOrder ?? filters.wantsPreOrder,
              sortByCheapest: parsed.sortByCheapest ?? filters.sortByCheapest,
              dietaryTag: parsed.dietaryTag ?? filters.dietaryTag,
            };
            usedFallbackParser = false;
          }
        }
      } catch {
        // Gracefully fall back to deterministic parser
        usedFallbackParser = true;
      }
    }

    const dbResults = (await ctx.runQuery(
      internal.aiAssistant.searchDatabaseForAssistant,
      { filtersJson: JSON.stringify(filters) }
    )) as {
      meals: Array<{
        _id: Id<"food_items">;
        restaurantId: Id<"restaurants">;
        name: string;
        priceMinor: number;
        restaurantName: string;
        restaurantCity: string;
      }>;
      alternatives: Array<{
        _id: Id<"food_items">;
        restaurantId: Id<"restaurants">;
        name: string;
        priceMinor: number;
        restaurantName: string;
      }>;
      restaurants: Array<{
        _id: Id<"restaurants">;
        name: string;
        cuisineLabel: string;
        city: string;
      }>;
      perPersonBudgetMinor?: number;
    };

    // Build honest, database-grounded natural language explanation
    let assistantText: string;
    if (dbResults.meals.length > 0) {
      const budgetNote =
        filters.maxBudgetMinor !== undefined
          ? filters.peopleCount > 1
            ? ` within your NLe ${(filters.maxBudgetMinor / 100).toFixed(2)} budget for ${filters.peopleCount} people (up to NLe ${((dbResults.perPersonBudgetMinor ?? 0) / 100).toFixed(2)} per person)`
            : ` under NLe ${(filters.maxBudgetMinor / 100).toFixed(2)}`
          : "";
      const cityNote = filters.city ? ` in ${filters.city}` : "";
      assistantText = `I found ${dbResults.meals.length} available meal${dbResults.meals.length === 1 ? "" : "s"}${budgetNote}${cityNote} from approved ChopPay restaurants. Tap any meal below to add it directly to your cart or open the restaurant menu.`;
    } else if (dbResults.alternatives.length > 0 && filters.maxBudgetMinor !== undefined) {
      const lowest = dbResults.alternatives[0];
      assistantText = `I couldn't find an available meal within NLe ${(filters.maxBudgetMinor / 100).toFixed(2)}${filters.peopleCount > 1 ? ` for ${filters.peopleCount} people` : ""}. The closest available option starts at NLe ${(lowest.priceMinor / 100).toFixed(2)} (${lowest.name} at ${lowest.restaurantName}).`;
    } else if (dbResults.restaurants.length > 0) {
      assistantText = `Here are ${dbResults.restaurants.length} approved restaurants matching your request. Tap any restaurant to browse its live menu.`;
    } else {
      assistantText =
        "I couldn't find matching meals or restaurants in the ChopPay database right now. Try adjusting your budget, city (e.g., Freetown, Bo, Kenema), or searching for dishes like Jollof Rice, Grilled Chicken, or Pizza.";
    }

    const saved = await ctx.runMutation(internal.aiAssistant.saveAssistantExchange, {
      customerProfileId: profile._id,
      conversationId: args.conversationId,
      userMessage: trimmed,
      assistantText,
      extractedFiltersJson: JSON.stringify(filters),
      matchedFoodItemIds: dbResults.meals.map((m) => m._id),
      matchedRestaurantIds: dbResults.restaurants.map((r) => r._id),
      usedFallbackParser,
    });

    return {
      conversationId: saved.conversationId,
      assistantText,
      filters,
      usedFallbackParser,
      meals: dbResults.meals,
      alternatives: dbResults.alternatives,
      restaurants: dbResults.restaurants,
    };
  },
});

export const getConversationMessages = query({
  args: { conversationId: v.id("ai_conversations") },
  handler: async (ctx, args) => {
    const profile = await requireProfile(ctx);
    const conv = await ctx.db.get(args.conversationId);
    if (!conv || conv.customerProfileId !== profile._id) {
      throw new ConvexError("FORBIDDEN: Conversation not found.");
    }
    return await ctx.db
      .query("ai_messages")
      .withIndex("by_conversation", (q) => q.eq("conversationId", args.conversationId))
      .collect();
  },
});

export const clearConversations = mutation({
  args: {},
  handler: async (ctx) => {
    const profile = await requireProfile(ctx);
    const convs = await ctx.db
      .query("ai_conversations")
      .withIndex("by_customer", (q) => q.eq("customerProfileId", profile._id))
      .collect();
    for (const c of convs) {
      const msgs = await ctx.db
        .query("ai_messages")
        .withIndex("by_conversation", (q) => q.eq("conversationId", c._id))
        .collect();
      for (const m of msgs) await ctx.db.delete(m._id);
      await ctx.db.delete(c._id);
    }
  },
});
