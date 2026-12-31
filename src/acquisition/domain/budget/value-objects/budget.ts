import type {
  SearchPage,
  SearchResult,
  SearchSourcePolicy,
  SearchUsage
} from "../../search/value-objects/search-page.js";
import type { CacheEntry } from "../entities/cache-entry.js";

export type BudgetLimits = {
  dailyLimit: number;
  monthlyLimit: number;
  timezoneOffset: string;
  cacheTtlMs: number;
};

/**
 * The aggregate's persisted snapshot. Prior days stay in `daily` so a rollback
 * cannot reopen a spent allowance; `cache` holds the entity entries, saved with
 * the aggregate as a whole.
 */
export type BudgetState = {
  version: 1;
  timezoneOffset: string;
  daily: Record<string, number>;
  cache: Record<string, CacheEntry>;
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
