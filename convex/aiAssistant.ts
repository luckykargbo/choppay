import { ConvexError, v } from "convex/values";
import { action, internalAction, internalMutation, internalQuery, mutation, query } from "./_generated/server";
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
 * Serves both as structured filter extractor and fallback when no external LLM key is set.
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
    "good", "want", "what", "food", "foods", "buy", "with", "show", "the", "cheapest",
    "meals", "meal", "available", "for", "people", "budget", "of", "that", "offers",
    "offer", "offering", "serve", "serves", "serving", "deliver", "delivers",
    "delivering", "delivery", "to", "my", "location", "dine", "in", "pre",
    "order", "ordering", "which", "has", "eat", "eating", "have", "under", "below",
    "nle", "le", "sle", "a", "an", "and", "or", "is", "are", "do", "does", "at",
    "from", "any", "around", "close", "by", "two", "three", "four", "freetown",
    "bo", "kenema", "makeni", "nearby", "please", "some", "best", "cheap",
    "affordable", "places", "place", "spots", "spot", "option", "options",
    "menu", "menus", "all", "your", "you", "today", "how", "many", "give", "list",
    "tell", "about", "explain", "hello", "hi", "hey", "kusheh", "thanks", "thank",
    "recommend", "recommendation", "popular", "top", "dish", "dishes", "type", "types",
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
    const allApprovedRestaurants = await ctx.db
      .query("restaurants")
      .withIndex("by_verification_status", (q) => q.eq("verificationStatus", "approved"))
      .collect();

    let restaurants = allApprovedRestaurants;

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
    const allApprovedMap = new Map(allApprovedRestaurants.map((r) => [r._id, r]));
    const allFood = await ctx.db.query("food_items").collect();

    const catalogFood = allFood.filter(
      (f) =>
        allApprovedMap.has(f.restaurantId) &&
        f.isAvailable &&
        !f.isSoldOut &&
        !f.isArchived
    );

    let availableFood = catalogFood.filter((f) => restaurantMap.has(f.restaurantId));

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

    const enrichFood = (f: (typeof catalogFood)[number]) => {
      const rest = allApprovedMap.get(f.restaurantId)!;
      return {
        _id: f._id,
        restaurantId: f.restaurantId,
        name: f.name,
        description: f.description,
        priceMinor: f.priceMinor,
        imageUrl: f.imageUrl,
        categoryName: f.categoryName,
        isAvailable: f.isAvailable,
        dietaryTags: f.dietaryTags,
        orderCount: f.orderCount,
        restaurantName: rest.name,
        restaurantCity: rest.city,
        supportsDelivery: rest.supportsDelivery,
        supportsDineIn: rest.supportsDineIn,
        supportsPreOrder: rest.supportsPreOrder,
      };
    };

    const mapRestaurant = (r: (typeof allApprovedRestaurants)[number]) => ({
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
    });

    return {
      meals: budgetMatchedFood.slice(0, 8).map(enrichFood),
      alternatives: nearbyPriceAlternatives.slice(0, 4).map(enrichFood),
      restaurants: restaurants.slice(0, 6).map(mapRestaurant),
      catalogTotalMeals: catalogFood.length,
      catalogTotalRestaurants: allApprovedRestaurants.length,
      catalogSnapshotMeals: [...catalogFood]
        .sort((a, b) => b.orderCount - a.orderCount)
        .slice(0, 25)
        .map(enrichFood),
      catalogSnapshotRestaurants: allApprovedRestaurants
        .slice(0, 12)
        .map(mapRestaurant),
      perPersonBudgetMinor,
    };
  },
});

export const getRecentHistoryInternal = internalQuery({
  args: {
    conversationId: v.optional(v.id("ai_conversations")),
    customerProfileId: v.id("profiles"),
  },
  handler: async (ctx, args) => {
    const recentOrders = await ctx.db
      .query("orders")
      .withIndex("by_customer", (q) => q.eq("customerProfileId", args.customerProfileId))
      .order("desc")
      .take(5);
    const recentOrderSummaries: string[] = [];
    for (const o of recentOrders) {
      const rest = await ctx.db.get(o.restaurantId);
      const items = await ctx.db
        .query("order_items")
        .withIndex("by_order", (q) => q.eq("orderId", o._id))
        .take(3);
      const itemNames = items.map((i) => i.itemNameSnapshot).join(", ");
      if (itemNames) {
        recentOrderSummaries.push(
          `${itemNames} from ${rest?.name ?? "Restaurant"} (NLe ${(o.totalAmountMinor / 100).toFixed(2)})`
        );
      }
    }

    if (args.conversationId) {
      const conv = await ctx.db.get(args.conversationId);
      if (!conv || conv.customerProfileId !== args.customerProfileId) {
        return { history: [], priorMemory: [], recentOrderSummaries };
      }
      const msgs = await ctx.db
        .query("ai_messages")
        .withIndex("by_conversation", (q) => q.eq("conversationId", args.conversationId!))
        .order("desc")
        .take(20);
      return {
        history: msgs.reverse().map((m) => ({
          sender: m.sender,
          text: m.text,
        })),
        priorMemory: [],
        recentOrderSummaries,
      };
    }

    // New chat session: load brief memory from the user's most recent previous conversation
    const prevConvs = await ctx.db
      .query("ai_conversations")
      .withIndex("by_customer", (q) => q.eq("customerProfileId", args.customerProfileId))
      .order("desc")
      .take(1);
    let priorMemory: Array<{ sender: string; text: string }> = [];
    if (prevConvs.length > 0) {
      const prevMsgs = await ctx.db
        .query("ai_messages")
        .withIndex("by_conversation", (q) => q.eq("conversationId", prevConvs[0]._id))
        .order("desc")
        .take(6);
      priorMemory = prevMsgs.reverse().map((m) => ({
        sender: m.sender,
        text: m.text.slice(0, 180),
      }));
    }
    return { history: [], priorMemory, recentOrderSummaries };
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

interface CatalogMeal {
  _id: Id<"food_items">;
  restaurantId: Id<"restaurants">;
  name: string;
  description: string;
  priceMinor: number;
  categoryName: string;
  dietaryTags?: string[];
  orderCount?: number;
  restaurantName: string;
  restaurantCity: string;
  supportsDelivery: boolean;
  supportsDineIn: boolean;
  supportsPreOrder: boolean;
}

interface CatalogRestaurant {
  _id: Id<"restaurants">;
  name: string;
  cuisineLabel: string;
  city: string;
  address: string;
  averageRating: number;
  reviewCount: number;
  isOpenNow: boolean;
  supportsDelivery: boolean;
  supportsDineIn: boolean;
  supportsPreOrder: boolean;
}

interface UserMemoryContext {
  fullName: string;
  firstName: string;
  defaultCity?: string;
  accountType?: string;
  priorMemory: Array<{ sender: string; text: string }>;
  recentOrderSummaries: string[];
}

function buildSystemInstruction(
  catalogMeals: CatalogMeal[],
  catalogRestaurants: CatalogRestaurant[],
  totalMeals: number,
  totalRestaurants: number,
  userCtx: UserMemoryContext
): string {
  const restaurantLines = catalogRestaurants
    .map(
      (r) =>
        `- ${r.name} [id:${r._id}] (${r.cuisineLabel}, ${r.city}, Rating ${r.averageRating.toFixed(1)}, ${r.isOpenNow ? "Open" : "Closed"}, Delivery:${r.supportsDelivery ? "Yes" : "No"}, DineIn:${r.supportsDineIn ? "Yes" : "No"}, PreOrder:${r.supportsPreOrder ? "Yes" : "No"})`
    )
    .join("\n");

  const mealLines = catalogMeals
    .map(
      (m) =>
        `- ${m.name} [id:${m._id}] at ${m.restaurantName} (${m.restaurantCity}) — NLe ${(m.priceMinor / 100).toFixed(2)} | Category: ${m.categoryName} | ${m.description}`
    )
    .join("\n");

  const priorMemoryBlock =
    userCtx.priorMemory.length > 0
      ? "RECENT MEMORY FROM USER'S PREVIOUS CHAT:\n" +
        userCtx.priorMemory.map((m) => `${m.sender === "user" ? userCtx.firstName : "ChopPay AI"}: ${m.text}`).join("\n")
      : "";

  const recentOrdersBlock =
    userCtx.recentOrderSummaries.length > 0
      ? "USER'S RECENT PAST ORDERS:\n" + userCtx.recentOrderSummaries.map((s) => `- ${s}`).join("\n")
      : "";

  return [
    "You are ChopPay AI — a sharp, warm, intelligent Sierra Leonean personal food & dining concierge built directly into ChopPay.",
    `CURRENT SIGNED-IN USER: Full Name: "${userCtx.fullName}" (First Name: "${userCtx.firstName}"), City: "${userCtx.defaultCity || "Freetown"}", Account Type: "${userCtx.accountType || "customer"}".`,
    "PERSONALIZATION & CONVERSATION STYLE:",
    `- ALWAYS recognize and address the user naturally by their first name (${userCtx.firstName}) when greeting them (e.g., "Welcome back, ${userCtx.firstName}! How may I help you today?") and refer to their city (${userCtx.defaultCity || "Freetown"}) when helpful.`,
    "- Remember everything discussed earlier in this chat (and prior chat memory below if relevant) so the user never has to repeat their budget, taste, group size, or city.",
    "- Be genuinely wise, proactive, and helpful: when a user mentions a tight budget or small amount of money, build practical real combos (main + drink or best value dish), calculate totals clearly in NLe (noting the 1.5% ChopPay platform service fee transparently when asked), and ask one short helpful follow-up question.",
    "- Know ChopPay Sierra Leone inside out: Orange Money, AfriMoney (Africell Money), Q Money, Monime Hosted Checkout, 1.5% platform service fee, ChopPay Escrow Protection (funds stay locked until the customer shares their private 6-digit Delivery Confirmation Code), Table QR Dine-In & Split Bills, and 1-3 day Pre-Orders.",
    "STRICT GROUNDING RULE: NEVER invent restaurants, meals, or prices. Quote ONLY real dishes and exact NLe prices from the LIVE CATALOG below.",
    priorMemoryBlock,
    recentOrdersBlock,
    `LIVE CATALOG SUMMARY: ${totalRestaurants} approved restaurant(s) and ${totalMeals} available meal(s).`,
    "APPROVED RESTAURANTS:\n" + (restaurantLines || "(none yet)"),
    "AVAILABLE MENU ITEMS:\n" + (mealLines || "(none yet)"),
    'Respond ONLY as valid JSON with keys: {"reply": "natural, friendly conversational answer", "recommendedMealIds": ["id1", ...], "recommendedRestaurantIds": ["id1", ...]}.',
    "Only include IDs from the LIVE CATALOG above that are directly relevant to the user's message (up to 6 meals / 4 restaurants). If the user is just saying hello or asking a general ChopPay question, greet them warmly by first name, ask how you can help, and return empty arrays (or 1-2 quick highlights only if they ask what's good).",
  ]
    .filter(Boolean)
    .join("\n\n");
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate) as Record<string, unknown>;
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1)) as Record<string, unknown>;
      } catch {
        return null;
      }
    }
    return null;
  }
}

/**
 * Main AI Food Assistant action:
 * 1. Loads conversation history + live Convex menu catalog
 * 2. Uses configured server-side LLM (`ANTHROPIC_API_KEY` Claude Opus/Sonnet,
 *    `GEMINI_API_KEY` Gemini 2.5 Flash, or `OPENAI_API_KEY`) for true natural conversation
 *    grounded strictly in live Convex restaurants & menu prices
 * 3. Falls back cleanly to a smart conversational + deterministic Sierra Leone menu concierge
 *    whenever no external LLM key is configured yet.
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

    const filters = parsePromptDeterministically(trimmed);
    const dbResults = (await ctx.runQuery(
      internal.aiAssistant.searchDatabaseForAssistant,
      { filtersJson: JSON.stringify(filters) }
    )) as {
      meals: CatalogMeal[];
      alternatives: CatalogMeal[];
      restaurants: CatalogRestaurant[];
      catalogTotalMeals: number;
      catalogTotalRestaurants: number;
      catalogSnapshotMeals: CatalogMeal[];
      catalogSnapshotRestaurants: CatalogRestaurant[];
      perPersonBudgetMinor?: number;
    };

    const memoryData = (await ctx.runQuery(
      internal.aiAssistant.getRecentHistoryInternal,
      {
        conversationId: args.conversationId,
        customerProfileId: profile._id,
      }
    )) as {
      history: Array<{ sender: string; text: string }>;
      priorMemory: Array<{ sender: string; text: string }>;
      recentOrderSummaries: string[];
    };
    const history = memoryData.history;
    const rawFullName = (profile.fullName || "Friend").trim();
    const firstName = rawFullName.split(/\s+/)[0] || "Friend";

    const systemPrompt = buildSystemInstruction(
      dbResults.catalogSnapshotMeals,
      dbResults.catalogSnapshotRestaurants,
      dbResults.catalogTotalMeals,
      dbResults.catalogTotalRestaurants,
      {
        fullName: rawFullName,
        firstName,
        defaultCity: profile.defaultCity,
        accountType: profile.accountType,
        priorMemory: memoryData.priorMemory,
        recentOrderSummaries: memoryData.recentOrderSummaries,
      }
    );

    let llmReply: string | null = null;
    let llmMealIds: string[] = [];
    let llmRestaurantIds: string[] = [];
    let usedFallbackParser = true;
    let activeProvider = "grounded_concierge";

    const anthropicKey = getConfiguredEnv(process.env.ANTHROPIC_API_KEY);
    const geminiKey = getConfiguredEnv(process.env.GEMINI_API_KEY);
    const openaiKey = getConfiguredEnv(process.env.OPENAI_API_KEY);

    // Provider 1: Anthropic Claude (Opus / Sonnet) when ANTHROPIC_API_KEY is configured in Convex Dashboard
    if (anthropicKey && !llmReply) {
      try {
        const model =
          getConfiguredEnv(process.env.ANTHROPIC_MODEL) ?? "claude-opus-4-6";
        const resp = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: {
            "x-api-key": anthropicKey,
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            model,
            max_tokens: 700,
            system: systemPrompt,
            messages: [
              ...history.map((h) => ({
                role: h.sender === "user" ? "user" : "assistant",
                content: h.text,
              })),
              { role: "user", content: trimmed },
            ],
          }),
        });
        if (resp.ok) {
          const data = (await resp.json()) as {
            content?: Array<{ type?: string; text?: string }>;
          };
          const text = data.content?.find((c) => c.type === "text")?.text;
          if (text) {
            const parsed = extractJsonObject(text);
            if (parsed && typeof parsed.reply === "string") {
              llmReply = parsed.reply;
              llmMealIds = Array.isArray(parsed.recommendedMealIds)
                ? parsed.recommendedMealIds.map(String)
                : [];
              llmRestaurantIds = Array.isArray(parsed.recommendedRestaurantIds)
                ? parsed.recommendedRestaurantIds.map(String)
                : [];
            } else {
              llmReply = text.trim();
            }
            usedFallbackParser = false;
            activeProvider = "anthropic_claude";
          }
        }
      } catch {
        // Fall through cleanly
      }
    }

    // Provider 2: Google Gemini (modern Flash / Flash-Lite / Hydrogen chain) when GEMINI_API_KEY is configured
    if (geminiKey && !llmReply) {
      const configuredGeminiModel = getConfiguredEnv(process.env.GEMINI_MODEL);
      const geminiModels = Array.from(
        new Set([
          ...(configuredGeminiModel ? [configuredGeminiModel] : []),
          "gemini-flash-lite-latest",
          "gemini-flash-latest",
          "gemini-3.8-flash",
          "gemini-4-hydrogen",
          "gemini-3.5-flash-lite",
        ])
      );
      for (const model of geminiModels) {
        try {
          const resp = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "x-goog-api-key": geminiKey,
              },
              signal: AbortSignal.timeout(15_000),
              body: JSON.stringify({
                systemInstruction: { parts: [{ text: systemPrompt }] },
                contents: [
                  ...history.map((h) => ({
                    role: h.sender === "user" ? "user" : "model",
                    parts: [{ text: h.text }],
                  })),
                  { role: "user", parts: [{ text: trimmed }] },
                ],
                generationConfig: { responseMimeType: "application/json" },
              }),
            }
          );
          if (resp.ok) {
            const json = (await resp.json()) as {
              candidates?: Array<{
                content?: { parts?: Array<{ text?: string }> };
              }>;
            };
            const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
            if (text) {
              const parsed = extractJsonObject(text);
              if (parsed && typeof parsed.reply === "string") {
                llmReply = parsed.reply;
                llmMealIds = Array.isArray(parsed.recommendedMealIds)
                  ? parsed.recommendedMealIds.map(String)
                  : [];
                llmRestaurantIds = Array.isArray(parsed.recommendedRestaurantIds)
                  ? parsed.recommendedRestaurantIds.map(String)
                  : [];
              } else {
                llmReply = text.trim();
              }
              usedFallbackParser = false;
              activeProvider = `google_gemini:${model}`;
              break;
            }
          }
        } catch {
          // Try next Gemini model or fallback
        }
      }
    }

    // Provider 3: OpenAI when OPENAI_API_KEY is configured in Convex Dashboard
    if (openaiKey && !llmReply) {
      try {
        const model = getConfiguredEnv(process.env.OPENAI_MODEL) ?? "gpt-4o-mini";
        const resp = await fetch("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${openaiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model,
            response_format: { type: "json_object" },
            messages: [
              { role: "system", content: systemPrompt },
              ...history.map((h) => ({
                role: h.sender === "user" ? "user" : "assistant",
                content: h.text,
              })),
              { role: "user", content: trimmed },
            ],
          }),
        });
        if (resp.ok) {
          const data = (await resp.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
          };
          const text = data.choices?.[0]?.message?.content;
          if (text) {
            const parsed = extractJsonObject(text);
            if (parsed && typeof parsed.reply === "string") {
              llmReply = parsed.reply;
              llmMealIds = Array.isArray(parsed.recommendedMealIds)
                ? parsed.recommendedMealIds.map(String)
                : [];
              llmRestaurantIds = Array.isArray(parsed.recommendedRestaurantIds)
                ? parsed.recommendedRestaurantIds.map(String)
                : [];
            } else {
              llmReply = text.trim();
            }
            usedFallbackParser = false;
            activeProvider = "openai";
          }
        }
      } catch {
        // Fall through cleanly
      }
    }

    // Map LLM-selected IDs strictly against real live Convex documents (zero hallucination!)
    const mealById = new Map(
      dbResults.catalogSnapshotMeals.map((m) => [String(m._id), m])
    );
    const restById = new Map(
      dbResults.catalogSnapshotRestaurants.map((r) => [String(r._id), r])
    );

    let finalMeals =
      llmMealIds.length > 0
        ? llmMealIds
            .map((id) => mealById.get(id))
            .filter((m): m is CatalogMeal => Boolean(m))
        : dbResults.meals;

    let finalRestaurants =
      llmRestaurantIds.length > 0
        ? llmRestaurantIds
            .map((id) => restById.get(id))
            .filter((r): r is CatalogRestaurant => Boolean(r))
        : dbResults.restaurants;

    let assistantText: string;
    if (llmReply) {
      assistantText = llmReply;
    } else {
      // Smart conversational catalog-aware fallback when no LLM API key is configured yet
      const lower = trimmed.toLowerCase();
      const isGreeting = /^(hi|hello|hey|kusheh|good morning|good afternoon|good evening|how are you|salone)\b/.test(
        lower
      );
      const asksForMenuOverview =
        /\b(all|your|full|show|give|list)\b.*\b(menu|menus|food|foods|dishes)\b/.test(lower) ||
        /\bhow many\b.*\b(food|foods|meal|meals|dish|dishes|restaurant|restaurants)\b/.test(lower) ||
        /\bbest\b.*\b(today|food|meal|dish)\b/.test(lower);
      const asksAboutPaymentOrEscrow =
        /\b(escrow|pay|payment|orange money|afrimoney|africell|q money|qr|code|refund|cancel|pre-?order)\b/.test(
          lower
        );
      const isThanks = /^(thanks|thank you|tenki|ok|okay|great|awesome|cool)\b/.test(lower);

      if (isGreeting) {
        finalMeals = dbResults.catalogSnapshotMeals.slice(0, 3);
        assistantText = `Kusheh ${profile.fullName.split(" ")[0]}! I'm your ChopPay Food Assistant. We currently have ${dbResults.catalogTotalMeals} live dishes across ${dbResults.catalogTotalRestaurants} verified restaurants in Sierra Leone. Tell me what you're craving, your budget in NLe, or ask to see today's top picks!`;
      } else if (isThanks) {
        finalMeals = [];
        finalRestaurants = [];
        assistantText =
          "You're very welcome! Anytime you want menu ideas, budget meals in NLe, or help comparing dishes across Sierra Leone, just ask me.";
      } else if (asksAboutPaymentOrEscrow) {
        finalMeals = [];
        finalRestaurants = [];
        assistantText =
          "On ChopPay, you can pay securely with Orange Money SL (m17), AfriMoney / Africell Money (m18), Q Money (m13), or Monime Hosted Checkout. Your payment is protected in ChopPay Escrow until delivery — once you pay, you receive a private 6-digit delivery code to share only when your food arrives.";
      } else if (asksForMenuOverview) {
        finalMeals = dbResults.catalogSnapshotMeals.slice(0, 8);
        finalRestaurants = dbResults.catalogSnapshotRestaurants.slice(0, 6);
        const topPick = finalMeals[0];
        const summary = finalMeals
          .slice(0, 4)
          .map((m) => `${m.name} (NLe ${(m.priceMinor / 100).toFixed(2)} at ${m.restaurantName})`)
          .join(", ");
        assistantText = topPick
          ? `Right now we have ${dbResults.catalogTotalMeals} available dishes across ${dbResults.catalogTotalRestaurants} approved restaurants. Today's top pick is ${topPick.name} at ${topPick.restaurantName} (NLe ${(topPick.priceMinor / 100).toFixed(2)}). Highlights include: ${summary}. Tap any dish below to view details or add to cart!`
          : "No approved restaurant menus are live yet — check back shortly as local kitchens come online.";
      } else if (finalMeals.length > 0) {
        const budgetNote =
          filters.maxBudgetMinor !== undefined
            ? filters.peopleCount > 1
              ? ` within your NLe ${(filters.maxBudgetMinor / 100).toFixed(2)} budget for ${filters.peopleCount} people (up to NLe ${((dbResults.perPersonBudgetMinor ?? 0) / 100).toFixed(2)} per person)`
              : ` under NLe ${(filters.maxBudgetMinor / 100).toFixed(2)}`
            : "";
        const cityNote = filters.city ? ` in ${filters.city}` : "";
        const top = finalMeals[0];
        assistantText = `I found ${finalMeals.length} great option${finalMeals.length === 1 ? "" : "s"}${budgetNote}${cityNote}! Top recommendation: ${top.name} at ${top.restaurantName} for NLe ${(top.priceMinor / 100).toFixed(2)} — ${top.description} Tap any dish below to add it to your cart or explore the full menu.`;
      } else if (dbResults.alternatives.length > 0 && filters.maxBudgetMinor !== undefined) {
        const lowest = dbResults.alternatives[0];
        assistantText = `I couldn't find a dish under NLe ${(filters.maxBudgetMinor / 100).toFixed(2)}${filters.peopleCount > 1 ? ` for ${filters.peopleCount} people` : ""}, so I pulled the closest real options for you — starting at NLe ${(lowest.priceMinor / 100).toFixed(2)} for ${lowest.name} at ${lowest.restaurantName}.`;
      } else if (finalRestaurants.length > 0) {
        assistantText = `Here are ${finalRestaurants.length} approved restaurants matching your request. Tap any restaurant below to browse its full menu and live NLe prices.`;
      } else {
        finalMeals = dbResults.catalogSnapshotMeals.slice(0, 4);
        assistantText = `I didn't find an exact match for "${trimmed}", but we have ${dbResults.catalogTotalMeals} available meals across ${dbResults.catalogTotalRestaurants} verified restaurants right now. Here are today's most popular dishes — or tell me your budget in NLe or city (Freetown, Bo, Kenema, Makeni)!`;
      }
    }

    const saved = await ctx.runMutation(internal.aiAssistant.saveAssistantExchange, {
      customerProfileId: profile._id,
      conversationId: args.conversationId,
      userMessage: trimmed,
      assistantText,
      extractedFiltersJson: JSON.stringify(filters),
      matchedFoodItemIds: finalMeals.map((m) => m._id),
      matchedRestaurantIds: finalRestaurants.map((r) => r._id),
      usedFallbackParser,
    });

    return {
      conversationId: saved.conversationId,
      assistantText,
      activeProvider,
      filters,
      usedFallbackParser,
      meals: finalMeals,
      alternatives: dbResults.alternatives,
      restaurants: finalRestaurants,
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


/**
 * CLI-only live Gemini API verifier running directly inside Convex Cloud.
 * Verifies `process.env.GEMINI_API_KEY` without ever returning or logging the key.
 */
export const verifyLiveGeminiConnection = internalAction({
  args: {},
  handler: async (): Promise<{
    verified: boolean;
    model?: string;
    sampleReply?: string;
    error?: string;
  }> => {
    const geminiKey = getConfiguredEnv(process.env.GEMINI_API_KEY);
    if (!geminiKey) {
      return { verified: false, error: "GEMINI_API_KEY not configured on Convex." };
    }
    const models = [
      "gemini-flash-lite-latest",
      "gemini-flash-latest",
      "gemini-3.8-flash",
      "gemini-4-hydrogen",
    ];
    let lastErr = "No Gemini model responded.";
    for (const model of models) {
      try {
        const resp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": geminiKey,
            },
            signal: AbortSignal.timeout(15_000),
            body: JSON.stringify({
              contents: [
                {
                  role: "user",
                  parts: [
                    {
                      text: "Reply in JSON {\"reply\":\"...\"}: Greet a ChopPay Sierra Leone customer in Freetown in 8 words.",
                    },
                  ],
                },
              ],
              generationConfig: { responseMimeType: "application/json" },
            }),
          }
        );
        if (resp.ok) {
          const json = (await resp.json()) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          };
          const text = json.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
          return {
            verified: true,
            model,
            sampleReply: text.slice(0, 160),
          };
        }
        lastErr = `${model}: HTTP ${resp.status}`;
      } catch (e) {
        lastErr = `${model}: ${e instanceof Error ? e.message : String(e)}`;
      }
    }
    return { verified: false, error: lastErr };
  },
});
