import { Effect } from "effect";
import { describe, expect, it, vi } from "vite-plus/test";

import { withBudget, type BudgetDriver } from "./with-budget.js";
import { SearchBudget } from "../../domain/budget/aggregates/search-budget.js";
import { cacheablePage } from "../../domain/budget/services/budget.js";
import type { BudgetLimits, CachedPage } from "../../domain/budget/value-objects/budget.js";
import { normalizeProvider } from "../../../integrations/grok/index.js";
import { NewsSearchError } from "../../domain/search/errors/search-error.js";
import type { SearchInput, SearchPage } from "../../domain/search/value-objects/search-page.js";

const input: SearchInput = {
  query: "release",
  count: 1,
  day: "2026-09-29",
  sourcePolicy: "news"
};
const page: SearchPage = {
  resultCount: 1,
  results: [{ id: "1", title: "Release", url: "https://example.com/release", rankPosition: 1 }]
};

function driver(dailyLimit = 2, cacheTtlMs = 60_000): BudgetDriver & { budget: () => SearchBudget } {
  const limits: BudgetLimits = {
    dailyLimit,
    monthlyLimit: 4,
    timezoneOffset: "+08:00",
    cacheTtlMs
  };
  const hash = (material: string) => material;
  let current = SearchBudget.empty(limits);
  return {
    stateFile: "memory.json",
    limits,
    provider: "https://search.example/web",
    now: () => new Date("2026-09-29T03:00:00.000Z"),
    hash,
    normalize: normalizeProvider,
    isCacheable: cacheablePage,
    decodePage: (value) =>
      ({
        resultCount: value.resultCount,
        results: value.results.map((result) => ({ ...result }))
      }) as CachedPage,
    load: () => Effect.succeed(current),
    save: (state) =>
      Effect.sync(() => {
        const restored = SearchBudget.restore(state, limits, {
          hash,
          normalize: normalizeProvider
        });
        if (restored._tag === "Err") {
          throw restored.error;
        }
        current = restored.value.state;
      }),
    withLock: (effect) => effect,
    budget: () => current
  };
}

describe("withBudget", () => {
  it("shares one in-flight page and does not reserve a second attempt", async () => {
    let resolve!: (value: SearchPage) => void;
    let calls = 0;
    const search = withBudget(() => {
      calls += 1;
      return new Promise<SearchPage>((settle) => {
        resolve = settle;
      });
    }, driver(1));
    const pending = Effect.runPromise(Effect.all([search(input), search(input)], { concurrency: "unbounded" }));
    await vi.waitFor(() => expect(calls).toBe(1));
    resolve(page);
    const [left, right] = await pending;
    expect(left).toBe(right);
    expect(left.searchUsage.dailyUsed).toBe(1);
  });

  it("keeps a failed attempt and serves a later cache hit without calling the provider again", async () => {
    const options = driver(2);
    let calls = 0;
    const search = withBudget(async () => {
      calls += 1;
      if (calls === 1) {
        throw new NewsSearchError("http_429", "rate limit");
      }
      return page;
    }, options);
    await expect(Effect.runPromise(search(input))).rejects.toMatchObject({ code: "http_429" });
    const stored = await Effect.runPromise(search(input));
    expect(stored.searchUsage).toMatchObject({
      source: "network",
      fetchedAt: "2026-09-29T03:00:00.000Z",
      dailyUsed: 2
    });
    const cached = await Effect.runPromise(search(input));
    expect(cached.searchUsage.source).toBe("cache");
    expect(cached.results[0]?.title).toBe("Release");
    expect(calls).toBe(2);
    expect(options.budget().persisted.daily).toEqual({ "2026-09-29": 2 });
  });

  it("probes a cache without creating a reservation or calling the provider", async () => {
    const options = driver(1);
    let calls = 0;
    const search = withBudget(async () => {
      calls += 1;
      return page;
    }, options);
    expect(await Effect.runPromise(search.cachedSearch(input))).toBeUndefined();
    expect(calls).toBe(0);
    expect(options.budget().persisted.daily).toEqual({});
    await Effect.runPromise(search(input));
    expect((await Effect.runPromise(search.cachedSearch(input)))?.searchUsage.source).toBe("cache");
    expect(calls).toBe(1);
  });

  it("throws an invalid window before reserving", () => {
    const search = withBudget(async () => page, driver());
    expect(() =>
      search({
        ...input,
        window: { since: "2026-09-29T04:00:00Z", until: "2026-09-29T04:00:00Z" }
      })
    ).toThrow("Invalid search time window.");
  });

  it("supports explicit per-key reserve and remember with honest daily counts", async () => {
    const options = driver(2);
    const search = withBudget(async () => page, options);
    const first = await Effect.runPromise(search.reserve({ ...input, query: "first" }));
    expect(first.cached).toBeUndefined();
    expect(first.usage.dailyUsed).toBe(1);
    await Effect.runPromise(search.remember({ ...input, query: "first" }, page, "2026-09-29T03:00:00.000Z"));

    const hit = await Effect.runPromise(search.reserve({ ...input, query: "first" }));
    expect(hit.cached?.searchUsage.source).toBe("cache");
    expect(hit.usage.dailyUsed).toBe(1);

    const second = await Effect.runPromise(search.reserve({ ...input, query: "second" }));
    expect(second.cached).toBeUndefined();
    expect(second.usage.dailyUsed).toBe(2);

    await expect(Effect.runPromise(search.reserve({ ...input, query: "third" }))).rejects.toMatchObject({
      code: "local_budget_exhausted"
    });
    expect(options.budget().persisted.daily).toEqual({ "2026-09-29": 2 });
  });
});
