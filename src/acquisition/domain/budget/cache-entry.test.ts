import { describe, expect, it } from "vite-plus/test";

import type { BudgetUsage, CacheRequest } from "./budget.js";
import { cacheablePage, isFresh, matchesRequest, presentCachedPage, type CacheEntry } from "./cache-entry.js";

function request(overrides: Partial<CacheRequest> = {}): CacheRequest {
  return {
    provider: "https://search.example/web",
    query: "release",
    count: 1,
    day: "2026-09-29",
    sinceDay: "2026-09-29",
    sourcePolicy: "news",
    ...overrides
  };
}

const entry: CacheEntry = {
  request: request({ sinceDay: "2026-09-25", day: "2026-09-30" }),
  fetchedAt: "2026-09-29T03:00:00.000Z",
  page: { resultCount: 0, results: [] }
};

const usage: BudgetUsage = {
  dailyUsed: 1,
  monthlyUsed: 1,
  dailyLimit: 4,
  monthlyLimit: 120
};

describe("cache entry", () => {
  it("expires at the TTL boundary", () => {
    const fetched = Date.parse(entry.fetchedAt);
    expect(isFresh(entry, fetched + 59_999, 60_000)).toBe(true);
    expect(isFresh(entry, fetched + 60_000, 60_000)).toBe(false);
    expect(isFresh(entry, fetched - 1, 60_000)).toBe(false);
  });

  it("matches a request its stored day range covers", () => {
    expect(matchesRequest(entry, request({ sinceDay: "2026-09-28" }))).toBe(true);
    expect(matchesRequest(entry, request({ sinceDay: "2026-09-24" }))).toBe(false);
    expect(matchesRequest(entry, request({ day: "2026-10-01" }))).toBe(false);
  });

  it("rejects a different search call", () => {
    expect(matchesRequest(entry, request({ provider: "https://search.example/other" }))).toBe(false);
    expect(matchesRequest(entry, request({ query: "other" }))).toBe(false);
    expect(matchesRequest(entry, request({ count: 2 }))).toBe(false);
    expect(matchesRequest(entry, request({ sourcePolicy: "official" }))).toBe(false);
    expect(
      matchesRequest(
        entry,
        request({
          window: { since: "2026-09-25T00:00:00.000Z", until: "2026-09-30T00:00:00.000Z" }
        })
      )
    ).toBe(false);
  });
});

it("caches only structurally cacheable pages, and a provider can opt out entirely", () => {
  const result = { id: "1", title: "T", url: "https://example.com", rankPosition: 1 };
  expect(cacheablePage({ resultCount: 1, results: [result] })).toBe(true);
  expect(cacheablePage({ provider: "doubao", resultCount: 1, results: [result] })).toBe(true);
  expect(cacheablePage({ provider: "grok", resultCount: 1, results: [result] })).toBe(true);
  expect(
    cacheablePage({
      provider: "doubao",
      resultCount: 1,
      results: [result],
      fallback: { reason: "empty", searched: true, reads: 0, warnings: [] }
    })
  ).toBe(false);
  expect(
    cacheablePage({
      resultCount: 1,
      results: [
        {
          ...result,
          sourceVerification: {
            method: "configured-domain",
            domain: "example.com",
            policy: "official"
          }
        }
      ]
    })
  ).toBe(false);

  // A provider whose pages must never be cached (a composed or unverified
  // source) declares that capability at the wiring; the budget composes it
  // with the structural rule instead of naming providers.
  const providerCacheable =
    (cacheable: boolean) =>
    (page: Parameters<typeof cacheablePage>[0]): boolean =>
      cacheable && cacheablePage(page);
  const glmPage = { provider: "glm", resultCount: 1, results: [result] };
  expect(providerCacheable(false)(glmPage)).toBe(false);
  expect(providerCacheable(true)(glmPage)).toBe(true);
});

it("clones a cached native-search receipt", () => {
  const nativeTools = ["x_keyword_search"];
  const cachedEntry = {
    request: {
      provider: "grok://cli/v1/default",
      query: "q",
      count: 1,
      day: "2026-08-16",
      sinceDay: "2026-08-16",
      sourcePolicy: "news" as const
    },
    fetchedAt: "2026-08-16T04:00:00.000Z",
    page: {
      provider: "grok" as const,
      resultCount: 0,
      results: [],
      grok: { nativeTools, rejectedResults: 0 }
    }
  } as CacheEntry;
  const page = presentCachedPage(cachedEntry, usage) as ReturnType<typeof presentCachedPage> & {
    grok?: { nativeTools: string[] };
  };
  page.grok?.nativeTools.push("x_thread_fetch");
  expect(nativeTools).toEqual(["x_keyword_search"]);
  expect(page.searchUsage).toEqual({
    ...usage,
    source: "cache",
    fetchedAt: "2026-08-16T04:00:00.000Z"
  });
});
