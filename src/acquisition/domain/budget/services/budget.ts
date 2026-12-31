import { calendarDayAtOffset, parseOffsetMilliseconds } from "../../../../kernel/time.js";
import { NewsSearchError } from "../../search/errors/search-error.js";
import type { SearchPage, SearchUsage } from "../../search/value-objects/search-page.js";
import type { CacheEntry } from "../entities/cache-entry.js";
import type { BudgetLimits, BudgetState, BudgetUsage, CacheRequest, HashText } from "../value-objects/budget.js";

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

/**
 * The structural cache rule: a page is storable only when nothing about it is
 * a composed or externally verified result (no fallback marker, no per-result
 * source verification). Whether the provider's pages may be cached at all is
 * a capability the wiring declares; this predicate adds the shape rules on
 * top.
 */
export function cacheablePage(page: SearchPage): boolean {
  return page.fallback === undefined && page.results.every((result) => result.sourceVerification === undefined);
}

/**
 * Cache hits return a detached copy so a caller cannot mutate the stored page.
 * `structuredClone` clones any provider receipt and every result without naming
 * a provider's fields.
 */
export function presentCachedPage(entry: CacheEntry, usage: BudgetUsage): SearchPage & { searchUsage: SearchUsage } {
  const page = structuredClone(entry.page);
  return {
    ...page,
    searchUsage: { ...usage, source: "cache", fetchedAt: entry.fetchedAt }
  };
}
