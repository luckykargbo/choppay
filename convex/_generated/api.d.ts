/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as admin from "../admin.js";
import type * as adminWebAuth from "../adminWebAuth.js";
import type * as adminWebPortal from "../adminWebPortal.js";
import type * as aiAssistant from "../aiAssistant.js";
import type * as auditTests from "../auditTests.js";
import type * as cart from "../cart.js";
import type * as crons from "../crons.js";
import type * as emailOutbox from "../emailOutbox.js";
import type * as emailSender from "../emailSender.js";
import type * as escrow from "../escrow.js";
import type * as http from "../http.js";
import type * as lib_auth from "../lib/auth.js";
import type * as lib_env from "../lib/env.js";
import type * as orders from "../orders.js";
import type * as payments from "../payments.js";
import type * as profiles from "../profiles.js";
import type * as restaurants from "../restaurants.js";
import type * as seed from "../seed.js";
import type * as staff from "../staff.js";
import type * as tables from "../tables.js";
import type * as transactions from "../transactions.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  admin: typeof admin;
  adminWebAuth: typeof adminWebAuth;
  adminWebPortal: typeof adminWebPortal;
  aiAssistant: typeof aiAssistant;
  auditTests: typeof auditTests;
  cart: typeof cart;
  crons: typeof crons;
  emailOutbox: typeof emailOutbox;
  emailSender: typeof emailSender;
  escrow: typeof escrow;
  http: typeof http;
  "lib/auth": typeof lib_auth;
  "lib/env": typeof lib_env;
  orders: typeof orders;
  payments: typeof payments;
  profiles: typeof profiles;
  restaurants: typeof restaurants;
  seed: typeof seed;
  staff: typeof staff;
  tables: typeof tables;
  transactions: typeof transactions;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
