import { dirname, join } from "node:path";

import { Effect } from "effect";

import {
  createBudgetedNewsSearch,
  retrySearchEffect,
  searchBudgetDefaults,
  shouldFallbackOnSourceOutage,
  withFallback,
  type FallbackSearchProvider,
  type NewsSearchInput,
  type SearchSource
} from "../../../acquisition/index.js";
import type { NewsTimeWindow } from "../../../editorial/index.js";
import { DeepSeekSearchClient, deepSeekSourcePolicies } from "../../../integrations/deepseek/index.js";
import { DoubaoSearchClient } from "../../../integrations/doubao/index.js";
import { createGlmResearch, type GlmResearch } from "../../../integrations/glm/index.js";
import { GrokSearchClient, normalizeProvider } from "../../../integrations/grok/index.js";
import type { AuditedSearchPage as NewsSearchPage } from "../../../integrations/grok/index.js";
import { boundedInteger, calendarDayAtOffset } from "../../../kernel/index.js";
import { runPluginEffect } from "../../runtime.js";
import { createHybridNewsSearch, type NewsSearchRequest } from "./hybrid.js";
import type { NewsTopic } from "./output.js";

export type NewsSearchMode = "doubao" | "hybrid" | "combined" | "grok";

export type NewsSearchConfig = {
  count: number;
  fallbackName: "deepseek" | undefined;
  maxQueries: number;
  mode: NewsSearchMode;
  supplementName: "deepseek" | undefined;
};

type SearchRetryOptions = {
  now?: () => Date;
  random: () => number;
  sleep: (milliseconds: number) => Promise<void>;
};

/** Validate search-mode and per-run budget environment settings for news briefs. */
export function resolveNewsSearchConfig(
  env: NodeJS.ProcessEnv,
  maxQueriesOverride: number | undefined
): NewsSearchConfig {
  const mode = env.NEWS_SEARCH_MODE ?? "grok";
  if (mode !== "doubao" && mode !== "hybrid" && mode !== "combined" && mode !== "grok") {
    throw new Error("NEWS_SEARCH_MODE must be doubao, hybrid, combined or grok.");
  }
  const rawFallback = env.NEWS_SEARCH_FALLBACK?.trim() || undefined;
  if (rawFallback && rawFallback !== "deepseek") {
    throw new Error("NEWS_SEARCH_FALLBACK must be deepseek.");
  }
  const fallbackName: "deepseek" | undefined = rawFallback === "deepseek" ? "deepseek" : undefined;
  const rawSupplement = env.NEWS_SEARCH_SUPPLEMENT?.trim() || undefined;
  if (rawSupplement && rawSupplement !== "deepseek") {
    throw new Error("NEWS_SEARCH_SUPPLEMENT must be deepseek.");
  }
  const configuredSupplement: "deepseek" | undefined = rawSupplement === "deepseek" ? "deepseek" : undefined;
  // The supplement merge already tolerates a primary failure; a separate
  // fallback would spend a second DeepSeek request on the same query.
  if (configuredSupplement && fallbackName) {
    throw new Error(
      "NEWS_SEARCH_SUPPLEMENT and NEWS_SEARCH_FALLBACK cannot be set together; unset NEWS_SEARCH_FALLBACK."
    );
  }
  const supplementName: "deepseek" | undefined =
    configuredSupplement ??
    (mode === "grok" && env.NEWS_SEARCH_SUPPLEMENT === undefined && !fallbackName && env.DEEPSEEK_API_KEY?.trim()
      ? "deepseek"
      : undefined);
  const count = boundedInteger(env.NEWS_SEARCH_COUNT_PER_QUERY, 10, 1, 50);
  const requestedMaxQueries = boundedInteger(
    maxQueriesOverride === undefined ? env.NEWS_SEARCH_MAX_QUERIES : String(maxQueriesOverride),
    4,
    1,
    32
  );
  const maxQueries =
    mode === "grok"
      ? Math.min(requestedMaxQueries, boundedInteger(env.NEWS_GROK_MAX_QUERIES, 1, 1, 8))
      : requestedMaxQueries;
  return { count, fallbackName, maxQueries, mode, supplementName };
}

/** The budget options a search provider reads from the environment, against its defaults. */
function searchBudgetOptions(
  env: NodeJS.ProcessEnv,
  defaults: (typeof searchBudgetDefaults)["grok" | "doubao"],
  now?: () => Date
) {
  return {
    stateFile: env.NEWS_SEARCH_STATE_FILE?.trim() || searchBudgetDefaults.stateFile,
    dailyLimit: boundedInteger(env.NEWS_SEARCH_DAILY_LIMIT, defaults.dailyLimit, 0, 100_000),
    monthlyLimit: boundedInteger(env.NEWS_SEARCH_MONTHLY_LIMIT, defaults.monthlyLimit, 0, 1_000_000),
    timezoneOffset: env.FEED_TIMEZONE_OFFSET ?? "+08:00",
    cacheTtlMs:
      boundedInteger(env.NEWS_SEARCH_CACHE_TTL_MINUTES, searchBudgetDefaults.cacheTtlMinutes, 0, 43_200) * 60_000,
    now
  };
}

function createSearch(
  env: NodeJS.ProcessEnv,
  mode: NewsSearchMode,
  now?: () => Date
): ReturnType<typeof createBudgetedNewsSearch> {
  if (mode === "grok") {
    const model = env.NEWS_GROK_MODEL?.trim() || undefined;
    if (model && !/^[a-zA-Z0-9._-]+$/u.test(model)) {
      throw new Error("Invalid NEWS_GROK_MODEL.");
    }
    const client = new GrokSearchClient({
      executable: env.NEWS_GROK_EXECUTABLE?.trim() || undefined,
      model,
      timeoutMs: boundedInteger(env.NEWS_GROK_TIMEOUT_MS, 120_000, 1_000, 180_000),
      timezoneOffset: env.FEED_TIMEZONE_OFFSET ?? "+08:00"
    });
    return createBudgetedNewsSearch({
      search: (input) => client.search(input),
      provider: `grok://cli/v1/${model ?? "default"}`,
      normalize: normalizeProvider,
      ...searchBudgetOptions(env, searchBudgetDefaults.grok, now)
    });
  }
  const apiKey = env.DOUBAO_SEARCH_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("DOUBAO_SEARCH_API_KEY is required for news briefs.");
  }
  const client = new DoubaoSearchClient({
    apiKey,
    baseUrl: env.DOUBAO_SEARCH_BASE_URL?.trim() || undefined,
    timeoutMs: boundedInteger(env.NEWS_SEARCH_TIMEOUT_MS, 15_000, 1_000, 60_000)
  });
  return createBudgetedNewsSearch({
    search: (input) => client.search(input),
    provider: env.DOUBAO_SEARCH_BASE_URL?.trim() || "https://open.feedcoopapi.com/search_api/web_search",
    ...searchBudgetOptions(env, searchBudgetDefaults.doubao, now)
  });
}

/**
 * DeepSeek keeps its own ledger beside the primary's state file, so supplement
 * and fallback spending can never exhaust the primary's budget (and vice
 * versa). Deployments override the location with DEEPSEEK_SEARCH_STATE_FILE.
 *
 * @internal
 */
export function deepSeekStateFile(env: NodeJS.ProcessEnv): string {
  const override = env.DEEPSEEK_SEARCH_STATE_FILE?.trim();
  if (override) {
    return override;
  }
  const primary = env.NEWS_SEARCH_STATE_FILE?.trim() || searchBudgetDefaults.stateFile;
  return join(dirname(primary), "deepseek-search.json");
}

/**
 * The DeepSeek search behind both the fallback and the supplement: budgeted
 * with its own ledger, limits and provider identity (the endpoint URL), then
 * retried like the primary.
 */
function createDeepSeekSearch(env: NodeJS.ProcessEnv, retry: SearchRetryOptions) {
  const apiKey = env.DEEPSEEK_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("DEEPSEEK_API_KEY is required for news briefs.");
  }
  const baseUrl = env.DEEPSEEK_SEARCH_BASE_URL?.trim() || "https://api.deepseek.com/v1/tools/search";
  const client = new DeepSeekSearchClient({
    apiKey,
    baseUrl,
    timeoutMs: boundedInteger(env.DEEPSEEK_SEARCH_TIMEOUT_MS, 15_000, 1_000, 60_000)
  });
  const budgeted = createBudgetedNewsSearch({
    search: (input) => client.search(input),
    stateFile: deepSeekStateFile(env),
    provider: baseUrl,
    dailyLimit: boundedInteger(env.DEEPSEEK_SEARCH_DAILY_LIMIT, searchBudgetDefaults.deepseek.dailyLimit, 0, 100_000),
    monthlyLimit: boundedInteger(
      env.DEEPSEEK_SEARCH_MONTHLY_LIMIT,
      searchBudgetDefaults.deepseek.monthlyLimit,
      0,
      1_000_000
    ),
    timezoneOffset: env.FEED_TIMEZONE_OFFSET ?? "+08:00",
    cacheTtlMs:
      boundedInteger(env.NEWS_SEARCH_CACHE_TTL_MINUTES, searchBudgetDefaults.cacheTtlMinutes, 0, 43_200) * 60_000,
    now: retry.now
  });
  return (input: NewsSearchInput) => retrySearchEffect(budgeted(input), { random: retry.random, sleep: retry.sleep });
}

/** The fallback flavor of the DeepSeek search: only policies it can serve. */
function createDeepSeekFallback(env: NodeJS.ProcessEnv, retry: SearchRetryOptions): FallbackSearchProvider {
  return { sourcePolicies: deepSeekSourcePolicies, search: createDeepSeekSearch(env, retry) };
}

/** Build the per-topic query request objects for a brief run. */
export function buildNewsRequests(
  topics: readonly NewsTopic[],
  options: {
    count: number;
    mode: NewsSearchMode;
    rotation: number;
    timezoneOffset: string;
    window: NewsTimeWindow & { day: string };
  }
): NewsSearchRequest[] {
  const { count, mode, rotation, timezoneOffset, window } = options;
  const sinceDay = calendarDayAtOffset(new Date(window.since).toISOString(), timezoneOffset);
  return topics.flatMap((topic) =>
    topic.queries.map((query) => {
      const queryText =
        mode !== "grok" && query.glm?.sourceQueries
          ? (query.glm.sourceQueries[query.glm.domains[rotation % query.glm.domains.length]!] ?? query.text)
          : query.text;
      const input: NewsSearchInput = {
        query: queryText,
        count,
        day: window.day,
        sinceDay,
        sourcePolicy: topic.sourcePolicy
      };
      if (mode === "grok") {
        input.window = {
          since: new Date(window.since).toISOString(),
          until: new Date(window.until).toISOString()
        };
      }
      return { query, topic, input };
    })
  );
}

/** Construct the primary, fallback, hybrid, and supplement search executors for one brief run. */
export function createNewsSearchRun(options: {
  config: NewsSearchConfig;
  env: NodeJS.ProcessEnv;
  glm?: GlmResearch;
  requests: readonly NewsSearchRequest[];
  retry: SearchRetryOptions;
  rotation: number;
  search?: (input: NewsSearchInput) => Promise<NewsSearchPage>;
  selectedQueryIds: ReadonlySet<string>;
  window: NewsTimeWindow;
}): {
  execute: ((request: NewsSearchRequest) => Promise<NewsSearchPage>) | undefined;
  newsSearch: (input: NewsSearchInput) => Effect.Effect<NewsSearchPage, unknown>;
  supplementSources: (request: NewsSearchRequest) => SearchSource[];
} {
  const { config, env, requests, retry, rotation, selectedQueryIds, window } = options;
  const managedSearch = options.search ? undefined : createSearch(env, config.mode, retry.now);
  // Only news briefs fall back to DeepSeek; X account collection cannot use
  // it because the endpoint cannot search posts by author.
  const fallbackSearch = options.search || !config.fallbackName ? undefined : createDeepSeekFallback(env, retry);
  // The supplement searches DeepSeek in parallel with the primary instead of
  // only after its failure.
  const supplementSearch = options.search || !config.supplementName ? undefined : createDeepSeekSearch(env, retry);

  const searchEffect = (input: NewsSearchInput): Effect.Effect<NewsSearchPage, unknown> =>
    options.search
      ? Effect.tryPromise({ try: () => options.search!(input), catch: (reason) => reason })
      : managedSearch!(input);
  const primarySearch = (input: NewsSearchInput) =>
    retrySearchEffect(searchEffect(input), { random: retry.random, sleep: retry.sleep });
  // Source outages hand the query to DeepSeek; local budget boundaries and
  // unsupported source policies keep the primary failure.
  const newsSearch = fallbackSearch
    ? withFallback(primarySearch, fallbackSearch, shouldFallbackOnSourceOutage)
    : primarySearch;

  const execute =
    config.mode === "hybrid" || config.mode === "combined"
      ? createHybridNewsSearch({
          search: (input) => runPluginEffect(newsSearch(input)),
          cachedSearch: managedSearch
            ? (input: NewsSearchInput) => runPluginEffect(managedSearch.cachedSearch(input))
            : undefined,
          glm: options.glm ?? createGlmResearch({ apiKey: env.GLM_CODING_API_KEY ?? "" }),
          window,
          maxSearches: boundedInteger(env.NEWS_GLM_MAX_SEARCHES, 14, 1, 64),
          queryIds: requests.filter(({ query }) => selectedQueryIds.has(query.id)).map(({ query }) => query.id),
          rotation,
          combine: config.mode === "combined",
          recency: (retry.now?.() ?? new Date()).getTime() - window.since > 7 * 86_400_000 ? "noLimit" : "oneWeek",
          maxReads: boundedInteger(env.NEWS_GLM_MAX_READS, 14, 1, 64)
        })
      : undefined;

  // One supplement request per configured keyword; official-policy topics and
  // queries without keywords never supplement.
  const supplementSources = (request: NewsSearchRequest): SearchSource[] =>
    !supplementSearch || !request.query.deepseek
      ? []
      : deepSeekSourcePolicies.includes(request.topic.sourcePolicy)
        ? request.query.deepseek.queries.map((keyword) => ({
            name: "deepseek",
            search: (input: NewsSearchInput) => supplementSearch({ ...input, query: keyword })
          }))
        : [];

  return { execute, newsSearch, supplementSources };
}
