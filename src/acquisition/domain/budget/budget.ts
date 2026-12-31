import { calendarDayAtOffset, parseOffsetMilliseconds } from "../../../kernel/time.js";
import {
  NewsSearchError,
  type SearchPage,
  type SearchResult,
  type SearchSourcePolicy,
  type SearchUsage
} from "../search/index.js";
import type { BudgetState } from "./aggregates/search-budget.js";

export type BudgetLimits = {
  dailyLimit: number;
  monthlyLimit: number;
  timezoneOffset: string;
  cacheTtlMs: number;
};

export type BudgetUsage = {
  dailyUsed: number;
  monthlyUsed: number;
  dailyLimit: number;
  monthlyLimit: number;
};

export type CachedPage = {
  provider?: string;
  logId?: string;
  resultCount: number;
  timeCostMs?: number;
  results: SearchResult[];
};

export type CacheRequest = {
  provider: string;
  query: string;
  count: number;
  day: string;
  sinceDay: string;
  sourcePolicy: SearchSourcePolicy;
  window?: { since: string; until: string };
};

export type HashText = (material: string) => string;

export type Reservation = {
  usage: BudgetUsage;
  cached?: SearchPage & { searchUsage: SearchUsage };
};

export type BudgetEvent =
  | {
      readonly _tag: "Reserved";
      readonly day: string;
      readonly dailyUsed: number;
      readonly monthlyUsed: number;
    }
  | { readonly _tag: "CacheHit"; readonly fetchedAt: string }
  | { readonly _tag: "CacheStored"; readonly key: string; readonly fetchedAt: string };

/** @internal */
export function cacheKeyMaterial(request: CacheRequest): string {
  return JSON.stringify([
    request.provider,
    request.query,
    request.count,
    request.day,
    request.sinceDay,
    request.sourcePolicy,
    ...(request.window ? [request.window.since, request.window.until] : [])
  ]);
}

export function cacheKey(request: CacheRequest, hash: HashText): string {
  return hash(cacheKeyMaterial(request));
}

export function validateBudgetOptions(options: {
  dailyLimit: number;
  monthlyLimit: number;
  cacheTtlMs: number;
  stateFile: string;
  timezoneOffset: string;
}): void {
  if (
    !Number.isSafeInteger(options.dailyLimit) ||
    options.dailyLimit < 0 ||
    !Number.isSafeInteger(options.monthlyLimit) ||
    options.monthlyLimit < 0 ||
    !Number.isSafeInteger(options.cacheTtlMs) ||
    options.cacheTtlMs < 0 ||
    options.stateFile.trim() === ""
  ) {
    throw new Error("News search budgets, cache TTL and state file must be valid.");
  }
  parseOffsetMilliseconds(options.timezoneOffset);
}

export function usageFor(state: BudgetState, instant: Date, limits: BudgetLimits): BudgetUsage {
  const day = calendarDayAtOffset(instant.toISOString(), limits.timezoneOffset);
  const monthlyUsed = Object.entries(state.daily)
    .filter(([recordDay]) => recordDay.startsWith(day.slice(0, 7)))
    .reduce((total, [, used]) => total + used, 0);
  if (!Number.isSafeInteger(monthlyUsed)) {
    throw new NewsSearchError("local_budget_state", "Local search budget contains an invalid monthly total.");
  }
  return {
    dailyUsed: state.daily[day] ?? 0,
    monthlyUsed,
    dailyLimit: limits.dailyLimit,
    monthlyLimit: limits.monthlyLimit
  };
}

/**
 * Service-neutral provider identities for the search budget: HTTP(S) URLs are
 * normalized to origin + path (dropping credentials and queries); every other
 * URL scheme (a provider's own identity scheme, e.g. a CLI installation) is
 * kept verbatim. Providers that need stricter rules declare their own
 * normalizer in their integration.
 */
export function normalizeHttpProvider(value: string): string {
  const url = new URL(value);
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return value;
  }
  return `${url.origin}${url.pathname.replace(/\/+$/u, "")}`;
}
