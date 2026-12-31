import { Effect } from "effect";
import { describe, expect, it } from "vite-plus/test";

import { searchBudgetDefaults } from "../services/budget-defaults.js";
import { collectXAccountPosts, type OpenSearchBudget } from "./collect-x-posts.js";
import { NewsSearchError } from "../../domain/search/errors/search-error.js";
import type { BudgetedSearch } from "../services/with-budget.js";
import type { NewsSearchPage } from "../../domain/search/value-objects/search-page.js";

const since = "2026-08-16T00:00:00.000Z";
const until = "2026-08-17T00:00:00.000Z";
const usage = {
  source: "network" as const,
  fetchedAt: since,
  dailyUsed: 1,
  monthlyUsed: 1,
  dailyLimit: 12,
  monthlyLimit: 360
};

function budgetOf(run: (value: { query: string }) => Promise<NewsSearchPage>): BudgetedSearch {
  return Object.assign(
    (value: { query: string }) => Effect.tryPromise({ try: () => run(value), catch: (reason) => reason }),
    {
      cachedSearch: () => Effect.succeed(undefined),
      reserve: () => Effect.succeed({ usage }),
      remember: () => Effect.void
    }
  ) as unknown as BudgetedSearch;
}

describe("collectXAccountPosts", () => {
  it("returns before model validation when there are no handles", async () => {
    const openBudget: OpenSearchBudget = () => {
      throw new Error("budget opened");
    };
    await expect(
      Effect.runPromise(
        collectXAccountPosts({ handles: [], since, until }, { env: { NEWS_GROK_MODEL: "invalid/model" }, openBudget })
      )
    ).resolves.toEqual({ posts: [], audit: [] });
  });

  it("dedupes handles, uses the shared allowance, and records a search failure", async () => {
    const opened: Array<Parameters<OpenSearchBudget>[0]> = [];
    const openBudget: OpenSearchBudget = (options) => {
      opened.push(options);
      return budgetOf(async () => {
        throw new NewsSearchError("grok_timeout", "timed out", {
          grok: { nativeTools: [], rejectedResults: 0 }
        });
      });
    };
    const result = await Effect.runPromise(
      collectXAccountPosts(
        { handles: ["@ClaudeDevs", "claudedevs"], since, until },
        {
          env: {},
          openBudget,
          client: { search: async () => ({ resultCount: 0, results: [] }) }
        }
      )
    );
    expect(opened).toHaveLength(1);
    expect(opened[0]).toMatchObject({
      provider: "grok://cli/v1/default",
      stateFile: searchBudgetDefaults.stateFile,
      dailyLimit: searchBudgetDefaults.grok.dailyLimit,
      monthlyLimit: searchBudgetDefaults.grok.monthlyLimit,
      cacheTtlMs: searchBudgetDefaults.cacheTtlMinutes * 60_000
    });
    expect(result).toEqual({
      posts: [],
      audit: [
        expect.objectContaining({
          handle: "claudedevs",
          status: "failed",
          errorCode: "grok_timeout",
          acceptedCount: 0
        })
      ]
    });
    const search = opened[0]?.search;
    await expect(search?.()).resolves.toEqual({ resultCount: 0, results: [] });
  });

  it("asks the client for the historical account instruction", async () => {
    let instruction = "";
    let query = "";
    const openBudget: OpenSearchBudget = (options) =>
      budgetOf(async (value: { query: string }) => {
        query = value.query;
        const page = await options.search();
        return { ...page, searchUsage: usage } as NewsSearchPage;
      });
    const result = await Effect.runPromise(
      collectXAccountPosts(
        { handles: ["ClaudeDevs"], since, until },
        {
          env: {},
          openBudget,
          client: {
            search: async (value) => {
              instruction = value.instruction;
              return {
                resultCount: 1,
                results: [
                  {
                    id: "1",
                    title: "帖子",
                    url: "https://x.com/claudedevs/status/1",
                    summary: "摘要",
                    publishTime: since,
                    rankPosition: 1
                  }
                ]
              };
            }
          }
        }
      )
    );
    expect(instruction).toContain("from:claudedevs");
    expect(instruction).toContain("opinions, research and tutorials");
    expect(query).toBe(`x-account:v1:claudedevs:${since}:${until}`);
    expect(result.posts).toEqual([
      {
        id: "1",
        author: "claudedevs",
        url: "https://x.com/claudedevs/status/1",
        title: "帖子",
        summary: "摘要",
        publishedAt: since
      }
    ]);
    expect(result.audit[0]).toMatchObject({ status: "ok", acceptedCount: 1, limitReached: false });
  });

  it("rejects an invalid model and a non-search failure", async () => {
    const openBudget: OpenSearchBudget = () => {
      throw new Error("budget opened");
    };
    await expect(
      Effect.runPromise(
        collectXAccountPosts(
          { handles: ["someone"], since, until },
          { env: { NEWS_GROK_MODEL: "invalid/model" }, openBudget }
        )
      )
    ).rejects.toThrow("Invalid NEWS_GROK_MODEL.");
    await expect(
      Effect.runPromise(
        collectXAccountPosts(
          { handles: ["someone"], since, until },
          {
            env: { X_ACCOUNT_POSTS_PER_FETCH: "0" },
            openBudget,
            client: { search: async () => ({ resultCount: 0, results: [] }) }
          }
        )
      )
    ).rejects.toThrow("Numeric configuration must be an integer between 1 and 50.");
    await expect(
      Effect.runPromise(
        collectXAccountPosts(
          { handles: ["someone"], since, until },
          {
            env: {},
            openBudget: () => budgetOf(async () => Promise.reject(new Error("client exploded"))),
            client: { search: async () => ({ resultCount: 0, results: [] }) }
          }
        )
      )
    ).rejects.toThrow("client exploded");
  });
});

describe("cache key bucketing and window filtering", () => {
  it("produces the same hour-bucketed cache key for jitter within the same hour", async () => {
    const queries: string[] = [];
    const openBudget: OpenSearchBudget = () =>
      budgetOf(async (value) => {
        queries.push(value.query);
        return { resultCount: 0, results: [] };
      });
    await Effect.runPromise(
      collectXAccountPosts(
        { handles: ["ClaudeDevs"], since: "2026-08-16T01:02:03.456Z", until: "2026-08-17T01:02:03.456Z" },
        { env: {}, openBudget, client: { search: async () => ({ resultCount: 0, results: [] }) } }
      )
    );
    await Effect.runPromise(
      collectXAccountPosts(
        { handles: ["ClaudeDevs"], since: "2026-08-16T01:59:59.999Z", until: "2026-08-17T01:59:59.999Z" },
        { env: {}, openBudget, client: { search: async () => ({ resultCount: 0, results: [] }) } }
      )
    );
    expect(queries).toEqual([
      "x-account:v1:claudedevs:2026-08-16T01:00:00.000Z:2026-08-17T02:00:00.000Z",
      "x-account:v1:claudedevs:2026-08-16T01:00:00.000Z:2026-08-17T02:00:00.000Z"
    ]);
  });

  it("changes the cache key when advancing into the next hour", async () => {
    const queries: string[] = [];
    const openBudget: OpenSearchBudget = () =>
      budgetOf(async (value) => {
        queries.push(value.query);
        return { resultCount: 0, results: [] };
      });
    await Effect.runPromise(
      collectXAccountPosts(
        { handles: ["ClaudeDevs"], since: "2026-08-16T01:00:00.000Z", until: "2026-08-17T01:00:00.000Z" },
        { env: {}, openBudget, client: { search: async () => ({ resultCount: 0, results: [] }) } }
      )
    );
    await Effect.runPromise(
      collectXAccountPosts(
        { handles: ["ClaudeDevs"], since: "2026-08-16T01:00:00.000Z", until: "2026-08-17T01:01:00.000Z" },
        { env: {}, openBudget, client: { search: async () => ({ resultCount: 0, results: [] }) } }
      )
    );
    expect(queries[0]).toBe("x-account:v1:claudedevs:2026-08-16T01:00:00.000Z:2026-08-17T01:00:00.000Z");
    expect(queries[1]).toBe("x-account:v1:claudedevs:2026-08-16T01:00:00.000Z:2026-08-17T02:00:00.000Z");
  });

  it("keeps cacheSince < cacheUntil for sub-hour windows", async () => {
    let query = "";
    const openBudget: OpenSearchBudget = () =>
      budgetOf(async (value) => {
        query = value.query;
        return { resultCount: 0, results: [] };
      });
    await Effect.runPromise(
      collectXAccountPosts(
        { handles: ["ClaudeDevs"], since: "2026-08-16T01:10:00.000Z", until: "2026-08-16T01:25:00.000Z" },
        { env: {}, openBudget, client: { search: async () => ({ resultCount: 0, results: [] }) } }
      )
    );
    expect(query).toBe("x-account:v1:claudedevs:2026-08-16T01:00:00.000Z:2026-08-16T02:00:00.000Z");
  });

  it("passes the exact window to client.search and filters cached posts outside [since, until)", async () => {
    const exactSince = "2026-08-16T01:10:00.000Z";
    const exactUntil = "2026-08-16T02:20:00.000Z";
    let receivedWindow: { since: string; until: string } | undefined;
    const openBudget: OpenSearchBudget = (options) =>
      budgetOf(async () => {
        await options.search();
        return {
          resultCount: 4,
          results: [
            {
              id: "before",
              title: "before",
              url: "https://x.com/claudedevs/status/1",
              publishTime: "2026-08-16T01:09:59.999Z",
              rankPosition: 1
            },
            {
              id: "start",
              title: "start",
              url: "https://x.com/claudedevs/status/2",
              publishTime: exactSince,
              rankPosition: 2
            },
            {
              id: "inside",
              title: "inside",
              url: "https://x.com/claudedevs/status/3",
              publishTime: "2026-08-16T02:19:59.999Z",
              rankPosition: 3
            },
            {
              id: "end",
              title: "end",
              url: "https://x.com/claudedevs/status/4",
              publishTime: exactUntil,
              rankPosition: 4
            }
          ]
        };
      });
    const result = await Effect.runPromise(
      collectXAccountPosts(
        { handles: ["ClaudeDevs"], since: exactSince, until: exactUntil },
        {
          env: {},
          openBudget,
          client: {
            search: async (req) => {
              receivedWindow = { since: req.since, until: req.until };
              return { resultCount: 0, results: [] };
            }
          }
        }
      )
    );
    expect(receivedWindow).toEqual({ since: exactSince, until: exactUntil });
    expect(result.posts.map(({ id }) => id)).toEqual(["start", "inside"]);
    expect(result.audit[0]?.acceptedCount).toBe(2);
  });
});

describe("X_ACCOUNT_POSTS_PER_FETCH", () => {
  it("defaults to 10, flags limitReached at the native tool cap of 10, and keeps replies searchable", async () => {
    const requestedCounts: number[] = [];
    let instruction = "";
    const openBudget: OpenSearchBudget = (options) => budgetOf(async () => options.search());
    const defaultResult = await Effect.runPromise(
      collectXAccountPosts(
        { handles: ["ClaudeDevs"], since, until },
        {
          env: {},
          openBudget,
          client: {
            search: async (req) => {
              requestedCounts.push(req.count);
              instruction = req.instruction;
              return { resultCount: 10, results: [] };
            }
          }
        }
      )
    );
    expect(requestedCounts).toEqual([10]);
    expect(instruction).toContain("Exclude only pure reposts; do not add -filter:replies");
    expect(defaultResult.audit[0]?.limitReached).toBe(true);

    const belowCapResult = await Effect.runPromise(
      collectXAccountPosts(
        { handles: ["ClaudeDevs"], since, until },
        {
          env: {},
          openBudget,
          client: { search: async () => ({ resultCount: 9, results: [] }) }
        }
      )
    );
    expect(belowCapResult.audit[0]?.limitReached).toBe(false);

    // Even when X_ACCOUNT_POSTS_PER_FETCH exceeds the native tool's 10-result cap,
    // hitting 10 results still reports limitReached.
    const cappedResult = await Effect.runPromise(
      collectXAccountPosts(
        { handles: ["ClaudeDevs"], since, until },
        {
          env: { X_ACCOUNT_POSTS_PER_FETCH: "30" },
          openBudget,
          client: {
            search: async (req) => {
              requestedCounts.push(req.count);
              return { resultCount: 10, results: [] };
            }
          }
        }
      )
    );
    expect(requestedCounts).toEqual([10, 30]);
    expect(cappedResult.audit[0]?.limitReached).toBe(true);
  });

  it("bounds X_ACCOUNT_POSTS_PER_FETCH", async () => {
    const occurrence = "2026-08-11T01:00:00.000Z";
    await expect(
      Effect.runPromise(
        collectXAccountPosts(
          { handles: ["ClaudeDevs"], since: "2026-08-10T01:00:00Z", until: occurrence },
          {
            env: { X_ACCOUNT_POSTS_PER_FETCH: "0" },
            openBudget: () => {
              throw new Error("budget opened");
            },
            client: { search: async () => ({ resultCount: 0, results: [] }) }
          }
        )
      )
    ).rejects.toThrow("Numeric configuration must be an integer between 1 and 50.");
  });
});
