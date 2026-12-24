import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { createBudgetedNewsSearch, NewsSearchError } from "../../acquisition/index.js";
import { collectXAccountPosts } from "./x-account.js";
import { GrokXClient } from "./cli.js";
import type { AuditedSearchPage as NewsSearchPage } from "./audit.js";

const directories: string[] = [];
afterEach(async () => {
  await Promise.all(directories.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});
const since = "2026-10-13T01:00:00.000Z";
const until = "2026-10-14T01:00:00.000Z";
const now = () => new Date(until);
const input = { since, until, handles: ["ClaudeDevs"] };
const page: NewsSearchPage = {
  provider: "grok",
  resultCount: 1,
  grok: { nativeTools: ["x_keyword_search"], rejectedResults: 0 },
  results: [
    {
      id: "123",
      title: "作者分享开发经验",
      summary: "一条有上下文的使用经验",
      url: "https://x.com/claudedevs/status/123",
      publishTime: since,
      rankPosition: 1,
      authInfoLevel: 4
    }
  ]
};
async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), "x-accounts-test-"));
  directories.push(directory);
  const env = {
    NEWS_SEARCH_STATE_FILE: join(directory, "budget.json"),
    NEWS_SEARCH_DAILY_LIMIT: "12",
    NEWS_SEARCH_MONTHLY_LIMIT: "360"
  };
  const search = vi.fn<GrokXClient["search"]>().mockResolvedValue(page);
  return { env, search, dependencies: { env, now, client: { search } } };
}

describe("X account subscriptions", () => {
  it("collects original and quote commentary once per normalized account without news filtering", async () => {
    const { search, dependencies } = await fixture();
    const result = await Effect.runPromise(
      collectXAccountPosts({ ...input, handles: ["@ClaudeDevs", "claudedevs"] }, dependencies)
    );
    expect(search).toHaveBeenCalledTimes(1);
    expect(search.mock.calls[0]?.[0]).toMatchObject({ handle: "claudedevs", since, until });
    expect(search.mock.calls[0]?.[0].instruction).toContain("from:claudedevs");
    expect(search.mock.calls[0]?.[0].instruction).toContain("opinions, research and tutorials");
    expect(result.posts[0]).toMatchObject({ author: "claudedevs", title: page.results[0]!.title });
    expect(result.audit[0]).toMatchObject({
      status: "ok",
      acceptedCount: 1,
      limitReached: false,
      searchUsage: { source: "network", dailyUsed: 1 }
    });
  });

  it("reuses the same window without another charged attempt, but refreshes a later window", async () => {
    const { search, dependencies } = await fixture();
    await Effect.runPromise(collectXAccountPosts(input, dependencies));
    const replay = await Effect.runPromise(collectXAccountPosts(input, dependencies));
    expect(search).toHaveBeenCalledTimes(1);
    expect(replay.audit[0]?.searchUsage).toMatchObject({ source: "cache", dailyUsed: 1 });
    await Effect.runPromise(collectXAccountPosts({ ...input, until: "2026-10-14T01:01:00.000Z" }, dependencies));
    expect(search).toHaveBeenCalledTimes(2);
  });

  it("shares the news request ledger and refuses a new account when it is exhausted", async () => {
    const { env, search, dependencies } = await fixture();
    env.NEWS_SEARCH_DAILY_LIMIT = "1";
    const news = createBudgetedNewsSearch({
      search: async () => page,
      provider: "grok://cli/v1/default",
      stateFile: env.NEWS_SEARCH_STATE_FILE,
      dailyLimit: 1,
      monthlyLimit: 360,
      timezoneOffset: "+08:00",
      cacheTtlMs: 60_000,
      now
    });
    await Effect.runPromise(news({ query: "AI announcements", count: 10, day: "2026-10-14", sourcePolicy: "news" }));
    const result = await Effect.runPromise(collectXAccountPosts(input, dependencies));
    expect(search).not.toHaveBeenCalled();
    expect(result).toEqual({
      posts: [],
      audit: [
        {
          handle: "claudedevs",
          status: "failed",
          acceptedCount: 0,
          errorCode: "local_budget_exhausted"
        }
      ]
    });
  });

  it("records failed attempts without retries or refund and continues other accounts", async () => {
    const { env, search, dependencies } = await fixture();
    search.mockRejectedValueOnce(new NewsSearchError("grok_cli_failed", "private output"));
    const result = await Effect.runPromise(
      collectXAccountPosts({ ...input, handles: ["ClaudeDevs", "OpenAI"] }, dependencies)
    );
    expect(search).toHaveBeenCalledTimes(2);
    expect(result.audit.map(({ status }) => status)).toEqual(["failed", "ok"]);
    expect(JSON.stringify(result)).not.toContain("private output");
    expect(JSON.parse(await readFile(env.NEWS_SEARCH_STATE_FILE, "utf8")).daily["2026-10-14"]).toBe(2);
  });

  it("reports a saturated retrieval rather than claiming a complete timeline", async () => {
    const { env, dependencies } = await fixture();
    Object.assign(env, { X_ACCOUNT_POSTS_PER_FETCH: "1" });
    const result = await Effect.runPromise(collectXAccountPosts(input, dependencies));
    expect(result.audit[0]?.limitReached).toBe(true);
  });

  it("does not require Grok configuration when disabled", async () => {
    expect(
      await Effect.runPromise(
        collectXAccountPosts({ ...input, handles: [] }, { env: { NEWS_GROK_MODEL: "invalid/model" } })
      )
    ).toEqual({ posts: [], audit: [] });
  });

  it.each([
    [{ handles: ["ClaudeDevs OR OpenAI"] }, /Expected a string matching/],
    [{ since: until }, /non-empty time window/],
    [{ until: "invalid" }, /Expected <filter>/]
  ])("rejects invalid subscription input before consuming budget", async (change, message) => {
    const { env, search, dependencies } = await fixture();
    await expect(Effect.runPromise(collectXAccountPosts({ ...input, ...change }, dependencies))).rejects.toThrow(
      message
    );
    expect(search).not.toHaveBeenCalled();
    await expect(readFile(env.NEWS_SEARCH_STATE_FILE)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("runs multiple uncached accounts in one session, reserves per account honestly, and caches independently", async () => {
    const { env, search } = await fixture();
    const openAiPage: NewsSearchPage = {
      provider: "grok",
      resultCount: 1,
      grok: { nativeTools: ["x_keyword_search"], rejectedResults: 0 },
      results: [
        {
          id: "456",
          title: "OpenAI 更新",
          summary: "OpenAI 发布了更新。",
          url: "https://x.com/openaidevs/status/456",
          publishTime: since,
          rankPosition: 1,
          authInfoLevel: 4
        }
      ]
    };
    const searchAccounts = vi.fn<GrokXClient["searchAccounts"]>().mockResolvedValueOnce({
      accounts: [
        { handle: "claudedevs", status: "ok", page },
        { handle: "openaidevs", status: "failed", error: new NewsSearchError("grok_account_failed", "failed") },
        {
          handle: "mitchellh",
          status: "ok",
          page: {
            ...openAiPage,
            results: [{ ...openAiPage.results[0]!, id: "789", url: "https://x.com/mitchellh/status/789" }]
          }
        }
      ],
      session: { nativeTools: ["x_keyword_search"], nativeCallCount: 3, rejectedResults: 0, costUsd: 0.05 }
    });
    const client = { search, searchAccounts };

    const first = await Effect.runPromise(
      collectXAccountPosts({ ...input, handles: ["ClaudeDevs", "OpenAIDevs", "mitchellh"] }, { env, now, client })
    );
    expect(searchAccounts).toHaveBeenCalledTimes(1);
    expect(searchAccounts.mock.calls[0]?.[0].instruction).toContain(
      "do not pre-filter, drop, or omit short, greeting, or emoji replies"
    );
    expect(searchAccounts.mock.calls[0]?.[0].instruction).toContain(
      "leave low-information filtering to the downstream editorial stage"
    );
    expect(searchAccounts.mock.calls[0]?.[0].instruction).not.toContain("substantive replies");
    expect(search).not.toHaveBeenCalled();
    expect(first.audit.map(({ handle, status }) => [handle, status])).toEqual([
      ["claudedevs", "ok"],
      ["openaidevs", "failed"],
      ["mitchellh", "ok"]
    ]);
    expect(first.posts.map(({ author, id }) => [author, id])).toEqual([
      ["claudedevs", "123"],
      ["mitchellh", "789"]
    ]);
    expect(first.session).toMatchObject({ nativeCallCount: 3, costUsd: 0.05 });
    // Budget ledger counts all 3 reserved per-account searches (never hides 3 as 1).
    expect(JSON.parse(await readFile(env.NEWS_SEARCH_STATE_FILE, "utf8")).daily["2026-10-14"]).toBe(3);

    // Replaying hits cache for the 2 succeeded accounts and only runs 1 single-account search for the previously failed one.
    search.mockResolvedValueOnce(openAiPage);
    const second = await Effect.runPromise(
      collectXAccountPosts({ ...input, handles: ["ClaudeDevs", "OpenAIDevs", "mitchellh"] }, { env, now, client })
    );
    expect(searchAccounts).toHaveBeenCalledTimes(1);
    expect(search).toHaveBeenCalledTimes(1);
    expect(second.audit.map(({ handle, searchUsage }) => [handle, searchUsage?.source])).toEqual([
      ["claudedevs", "cache"],
      ["openaidevs", "network"],
      ["mitchellh", "cache"]
    ]);
    expect(JSON.parse(await readFile(env.NEWS_SEARCH_STATE_FILE, "utf8")).daily["2026-10-14"]).toBe(4);
  });

  it("limits a multi-account session to handles within remaining budget and keeps cached hits on process failure", async () => {
    const { env, search } = await fixture();
    env.NEWS_SEARCH_DAILY_LIMIT = "2";
    const searchAccounts = vi.fn<GrokXClient["searchAccounts"]>().mockResolvedValueOnce({
      accounts: [
        { handle: "claudedevs", status: "ok", page },
        {
          handle: "openaidevs",
          status: "ok",
          page: { ...page, results: [{ ...page.results[0]!, id: "456", url: "https://x.com/openaidevs/status/456" }] }
        }
      ],
      session: { nativeTools: ["x_keyword_search"], nativeCallCount: 2, rejectedResults: 0 }
    });
    const client = { search, searchAccounts };

    const bounded = await Effect.runPromise(
      collectXAccountPosts({ ...input, handles: ["ClaudeDevs", "OpenAIDevs", "mitchellh"] }, { env, now, client })
    );
    expect(searchAccounts).toHaveBeenCalledTimes(1);
    expect(searchAccounts.mock.calls[0]?.[0].handles).toEqual(["claudedevs", "openaidevs"]);
    expect(bounded.audit.map(({ handle, status, errorCode }) => [handle, status, errorCode])).toEqual([
      ["claudedevs", "ok", undefined],
      ["openaidevs", "ok", undefined],
      ["mitchellh", "failed", "local_budget_exhausted"]
    ]);

    // Raise limit so two new accounts run in a failing session while cached ClaudeDevs still succeeds.
    env.NEWS_SEARCH_DAILY_LIMIT = "5";
    searchAccounts.mockRejectedValueOnce(new NewsSearchError("grok_timeout", "timed out"));
    const partial = await Effect.runPromise(
      collectXAccountPosts({ ...input, handles: ["ClaudeDevs", "mitchellh", "bcherny"] }, { env, now, client })
    );
    expect(partial.audit.map(({ handle, status, errorCode }) => [handle, status, errorCode])).toEqual([
      ["claudedevs", "ok", undefined],
      ["mitchellh", "failed", "grok_timeout"],
      ["bcherny", "failed", "grok_timeout"]
    ]);
    expect(partial.posts.map(({ author }) => author)).toEqual(["claudedevs"]);
  });

  it("invokes a real GrokXClient instance searchAccounts method with preserved this binding", async () => {
    const directory = await mkdtemp(join(tmpdir(), "x-accounts-cli-"));
    directories.push(directory);
    const executable = join(directory, "grok");
    const firstId = ((BigInt(Date.parse(since)) - 1288834974657n) << 22n).toString();
    const secondId = (BigInt(firstId) + 1n).toString();
    const stdout = [
      { type: "tool_call", toolCallId: "s1", rawInput: { variant: "XSearch", backend: true } },
      { type: "tool_call_update", toolCallId: "s1", status: "completed", rawOutput: { name: "x_keyword_search" } },
      { type: "tool_call", toolCallId: "s2", rawInput: { variant: "XSearch", backend: true } },
      { type: "tool_call_update", toolCallId: "s2", status: "completed", rawOutput: { name: "x_keyword_search" } },
      {
        type: "text",
        data: JSON.stringify({
          accounts: [
            {
              handle: "ClaudeDevs",
              status: "ok",
              posts: [
                {
                  url: `https://x.com/ClaudeDevs/status/${firstId}`,
                  author: "@ClaudeDevs",
                  title: "Claude 动态",
                  summary: "Claude 发布了新功能。",
                  publishedAt: since
                }
              ]
            },
            {
              handle: "OpenAIDevs",
              status: "ok",
              posts: [
                {
                  url: `https://x.com/OpenAIDevs/status/${secondId}`,
                  author: "@OpenAIDevs",
                  title: "OpenAI 动态",
                  summary: "OpenAI 发布了更新。",
                  publishedAt: since
                }
              ]
            }
          ]
        })
      },
      { type: "end", stopReason: "end_turn", total_cost_usd: 0.01 }
    ]
      .map((event) => JSON.stringify(event))
      .join("\n");
    await writeFile(executable, `#!${process.execPath}\nprocess.stdout.write(${JSON.stringify(stdout)});`, {
      mode: 0o700
    });
    const env = {
      NEWS_GROK_EXECUTABLE: executable,
      NEWS_SEARCH_STATE_FILE: join(directory, "budget.json"),
      NEWS_SEARCH_DAILY_LIMIT: "12",
      NEWS_SEARCH_MONTHLY_LIMIT: "360"
    };
    const result = await Effect.runPromise(
      collectXAccountPosts({ ...input, handles: ["ClaudeDevs", "OpenAIDevs"] }, { env, now })
    );
    expect(result.audit.map(({ handle, status }) => [handle, status])).toEqual([
      ["claudedevs", "ok"],
      ["openaidevs", "ok"]
    ]);
    expect(result.posts.map(({ author, id }) => [author, id])).toEqual([
      ["claudedevs", firstId],
      ["openaidevs", secondId]
    ]);
    expect(result.session).toMatchObject({ nativeCallCount: 2, costUsd: 0.01 });
  });
});
