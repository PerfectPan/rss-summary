import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { describe, expect, it, vi } from "vite-plus/test";

import { AllNewsQueriesFailedError, generateRivusNewsBrief, type RivusNewsBriefResult } from "./flow.js";
import type { NewsTopicQuery } from "./output.js";
import { NewsSearchError, type NewsSearchInput, type NewsSearchResult } from "../../../acquisition/index.js";
import { resolveNewsEditionWindow } from "../../../editorial/index.js";
import { DoubaoSearchError } from "../../../integrations/doubao/index.js";
import { GrokSearchClient } from "../../../integrations/grok/index.js";
import { newsView } from "../../render/layouts/news.js";
import { renderViewMarkdown } from "../../render/markdown.js";
import { requestUrl } from "../../../../tests/support/request-url.js";

function requestBodyText(init?: RequestInit): string {
  return typeof init?.body === "string" ? init.body : "";
}

function withNewsMarkdown(result: RivusNewsBriefResult) {
  return {
    ...result,
    markdown: renderViewMarkdown(
      newsView({
        day: result.day,
        edition: result.edition,
        generatedAt: result.generatedAt,
        stories: result.stories,
        topics: result.topics,
        warnings: result.warnings,
        windowLabel: result.windowLabel
      })
    )
  };
}

function newsQuery(id: string, text: string, eventAny = ["安全更新"], subjectAny = [text]): NewsTopicQuery {
  return {
    id,
    text,
    intent: "developer-change",
    subjectAny,
    eventAny,
    excludedAny: ["评测"]
  };
}

function newsTopic(id: string, queryIds: string[]) {
  return {
    id,
    label: id,
    icon: "📰",
    enabled: true,
    sourcePolicy: "authoritative" as const,
    maxItems: 3,
    queries: queryIds.map((queryId) => newsQuery(queryId, queryId))
  };
}

describe("Rivus news brief Tool adapter", () => {
  it("rotates four of seven queries and reports deferred coverage", async () => {
    const queryIds = ["one", "two", "three", "four", "five", "six", "seven"];
    const covered = new Set<string>();
    for (const occurrence of ["2026-10-04T12:30:00+08:00", "2026-10-05T12:30:00+08:00", "2026-10-06T12:30:00+08:00"]) {
      const search = vi.fn<() => Promise<{ resultCount: number; results: never[] }>>(async () => ({
        resultCount: 0,
        results: []
      }));
      const result = await Effect.runPromise(
        generateRivusNewsBrief(
          { edition: "noon", occurrence },
          {
            env: { NEWS_SEARCH_MODE: "doubao" },
            search,
            topics: [newsTopic("technology", queryIds)]
          }
        )
      );
      expect(search).toHaveBeenCalledTimes(4);
      expect(result.audit.queries.filter(({ status }) => status === "skipped")).toHaveLength(3);
      expect(result.sourceStatus?.state).toBe("partial");
      expect(result.warnings.join(" ")).toContain("4/7");
      for (const query of result.audit.queries) {
        if (query.status === "ok") {
          covered.add(query.queryId);
        }
      }
    }
    expect([...covered].sort()).toEqual([...queryIds].sort());
  });

  it.each(["2026-10-04T00:00:00+08:00", "2026-10-04T16:00:00+08:00"])(
    "uses the complete explicit window at %s regardless of edition cutoff",
    async (occurrence) => {
      const until = Date.parse(occurrence);
      const search = vi.fn<() => Promise<{ resultCount: number; results: NewsSearchResult[] }>>(async () => ({
        resultCount: 2,
        results: [
          {
            id: "inside",
            title: "TypeScript release",
            url: "https://example.com/inside",
            publishTime: new Date(until - 60_000).toISOString(),
            authInfoLevel: 1,
            rankPosition: 1
          },
          {
            id: "boundary",
            title: "TypeScript release at boundary",
            url: "https://example.com/boundary",
            publishTime: occurrence,
            authInfoLevel: 1,
            rankPosition: 2
          }
        ]
      }));
      const result = await Effect.runPromise(
        generateRivusNewsBrief(
          { occurrence, edition: "noon", since: new Date(until - 86_400_000).toISOString() },
          {
            env: { NEWS_SEARCH_MODE: "doubao" },
            search,
            topics: [
              {
                ...newsTopic("technology", []),
                queries: [newsQuery("typescript", "TypeScript release", ["TypeScript"], ["release"])]
              }
            ]
          }
        )
      );
      expect(result.stories.map(({ canonicalUrl }) => canonicalUrl)).toEqual(["https://example.com/inside"]);
      expect(search).toHaveBeenCalledWith(expect.objectContaining({ sinceDay: "2026-10-03", day: "2026-10-04" }));
    }
  );

  it("counts HTTP retries across invocations and explains a local cap without GLM fallback", async () => {
    const directory = await mkdtemp(join(tmpdir(), "news-budget-integration-"));
    const stateFile = join(directory, "budget.json");
    const fetch = vi.fn<() => Promise<Response>>(async () => new Response("rate limit", { status: 429 }));
    const glm = {
      search: vi.fn<() => Promise<never[]>>(async () => []),
      read: vi.fn<() => Promise<never>>(async () => {
        throw new Error("unused");
      })
    };
    vi.stubGlobal("fetch", fetch);
    try {
      const dependencies = {
        env: {
          DOUBAO_SEARCH_API_KEY: "test",
          NEWS_SEARCH_STATE_FILE: stateFile,
          NEWS_SEARCH_DAILY_LIMIT: "2",
          NEWS_SEARCH_MODE: "hybrid"
        },
        now: () => new Date("2026-10-04T12:30:00+08:00"),
        sleep: async () => undefined,
        glm,
        topics: [newsTopic("technology", ["one"])]
      };
      const input = { edition: "noon", occurrence: "2026-10-04T12:30:00+08:00" };
      const first = await Effect.runPromise(generateRivusNewsBrief(input, dependencies));
      const next = await Effect.runPromise(generateRivusNewsBrief(input, dependencies));
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(glm.search).not.toHaveBeenCalled();
      expect(glm.read).not.toHaveBeenCalled();
      for (const result of [first, next]) {
        expect(result.sourceStatus?.state).toBe("unavailable");
        expect(result.audit.queries[0]).toMatchObject({
          status: "skipped",
          errorCode: "local_budget_exhausted"
        });
        expect(result.warnings.join(" ")).toContain("预算已用完");
      }
      expect(await readFile(stateFile, "utf8")).not.toContain("test");
    } finally {
      vi.unstubAllGlobals();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("preserves cache timestamps and discloses that later updates were not searched", async () => {
    const searchUsage = {
      source: "cache" as const,
      fetchedAt: "2026-10-04T01:10:00Z",
      dailyUsed: 6,
      monthlyUsed: 56,
      dailyLimit: 14,
      monthlyLimit: 420
    };
    const result = await Effect.runPromise(
      generateRivusNewsBrief(
        { edition: "noon", occurrence: "2026-10-04T12:30:00+08:00" },
        {
          env: { NEWS_SEARCH_MODE: "doubao" },
          topics: [newsTopic("technology", ["one"])],
          search: async () => ({ results: [], resultCount: 0, searchUsage })
        }
      )
    );
    expect(result.audit.queries[0]?.searchUsage).toEqual(searchUsage);
    expect(result.sourceStatus?.state).toBe("partial");
    expect(result.warnings.join(" ")).toContain("不代表此后没有更新");
    expect(result.warnings.join(" ")).toContain(searchUsage.fetchedAt);
  });

  it("checks the shared local cap even after the provider quota circuit opens", async () => {
    const directory = await mkdtemp(join(tmpdir(), "news-quota-circuit-"));
    const fetch = vi.fn<() => Promise<Response>>(
      async () =>
        new Response(
          JSON.stringify({
            ResponseMetadata: { Error: { Code: "10406", Message: "free quota exhausted" } }
          }),
          { status: 200 }
        )
    );
    const glm = {
      search: vi.fn<() => Promise<never[]>>(async () => []),
      read: vi.fn<() => Promise<never>>(async () => {
        throw new Error("unused");
      })
    };
    vi.stubGlobal("fetch", fetch);
    try {
      const topic = newsTopic("technology", ["one", "two"]);
      const result = await Effect.runPromise(
        generateRivusNewsBrief(
          { edition: "noon", occurrence: "2026-10-04T12:30:00+08:00" },
          {
            env: {
              DOUBAO_SEARCH_API_KEY: "test",
              NEWS_SEARCH_STATE_FILE: join(directory, "budget.json"),
              NEWS_SEARCH_DAILY_LIMIT: "1",
              NEWS_SEARCH_MODE: "hybrid"
            },
            now: () => new Date("2026-10-04T12:30:00+08:00"),
            glm,
            topics: [
              {
                ...topic,
                queries: topic.queries.map((query) => ({
                  ...query,
                  glm: { query: query.text, domains: ["example.com"] }
                }))
              }
            ]
          }
        )
      );
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(glm.search).toHaveBeenCalledTimes(1);
      expect(result.audit.queries[1]).toMatchObject({
        status: "skipped",
        errorCode: "local_budget_exhausted"
      });
    } finally {
      vi.unstubAllGlobals();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("resolves non-overlapping noon and evening windows in the configured offset", () => {
    expect(resolveNewsEditionWindow(Date.parse("2026-07-29T04:30:00.000Z"), "+08:00", "noon")).toMatchObject({
      day: "2026-07-29",
      since: Date.parse("2026-07-29T00:00:00+08:00"),
      until: Date.parse("2026-07-29T12:30:00+08:00")
    });
    expect(resolveNewsEditionWindow(Date.parse("2026-07-29T11:00:00.000Z"), "+08:00", "evening")).toMatchObject({
      day: "2026-07-29",
      since: Date.parse("2026-07-29T12:30:00+08:00"),
      until: Date.parse("2026-07-29T19:00:00+08:00")
    });
  });

  it("searches every enabled topic query and renders one bounded mobile brief", async () => {
    const search = vi.fn<
      ({
        query
      }: {
        query: string;
      }) => Promise<{ logId: string; resultCount: number; timeCostMs: number; results: NewsSearchResult[] }>
    >(async ({ query }: { query: string }) => {
      const siteName = query.includes("政策") ? "权威政务媒体" : "Technology News";
      return {
        logId: `log:${query}`,
        resultCount: 1,
        timeCostMs: 20,
        results: [
          {
            id: query,
            title: `${query} headline`,
            url: `https://example.com/${encodeURIComponent(query)}`,
            summary: `${query} headline ${siteName} 2026-07-29 09:00:00 ${query} headline。苹果集中推送系统安全更新，覆盖手机、平板和电脑等产品线。此次更新修复多项高危漏洞，用户应尽快升级设备。这里是不会进入卡片的第三句冗长背景。`,
            siteName,
            publishTime: "2026-07-29T09:00:00+08:00",
            rankScore: 0.9,
            authInfoLevel: query.includes("政策") ? 1 : 2,
            authInfoDescription: query.includes("政策") ? "非常权威" : "正常权威",
            rankPosition: 1
          }
        ]
      };
    });

    const result = withNewsMarkdown(
      await Effect.runPromise(
        generateRivusNewsBrief(
          { edition: "noon", occurrence: "2026-07-29T04:30:00.000Z" },
          {
            env: {
              NEWS_SEARCH_MODE: "doubao",
              DOUBAO_SEARCH_API_KEY: "test",
              FEED_TIMEZONE_OFFSET: "+08:00"
            },
            search,
            topics: [
              {
                id: "technology",
                label: "科技新闻",
                icon: "💻",
                enabled: true,
                sourcePolicy: "authoritative",
                maxItems: 3,
                queries: [newsQuery("ai-agent", "AI Agent"), newsQuery("developer-tools", "开发工具")]
              },
              {
                id: "politics",
                label: "政治新闻",
                icon: "🌍",
                enabled: true,
                sourcePolicy: "official",
                maxItems: 3,
                queries: [newsQuery("policy", "中国重要政策")]
              }
            ]
          }
        )
      )
    );

    expect(search).toHaveBeenCalledTimes(3);
    expect(search).toHaveBeenCalledWith(expect.objectContaining({ day: "2026-07-29", sourcePolicy: "official" }));
    expect(result).toMatchObject({ edition: "noon", itemCount: 3, day: "2026-07-29" });
    expect(result.audit).toMatchObject({
      counts: { fetched: 3, acceptedHits: 3, rejectedHits: 0, selectedStories: 3 },
      queries: [
        { queryId: "ai-agent", status: "ok", fetched: 1, accepted: 1 },
        { queryId: "developer-tools", status: "ok", fetched: 1, accepted: 1 },
        { queryId: "policy", status: "ok", fetched: 1, accepted: 1 }
      ]
    });
    expect(result.markdown).toContain("# 午间热点 · 2026-07-29");
    expect(result.markdown).toContain("**💻 科技 · 2**");
    expect(result.markdown).toContain("**🌍 政治 · 1**");
    expect(result.markdown).toContain("**1. [AI Agent headline](https://example.com/AI%20Agent)**");
    expect(result.markdown).toContain(
      "苹果集中推送系统安全更新，覆盖手机、平板和电脑等产品线。此次更新修复多项高危漏洞，用户应尽快升级设备。"
    );
    expect(result.markdown).toContain("Technology News · 09:00");
    expect(result.markdown).not.toContain("发生了什么");
    expect(result.markdown).not.toContain("为什么看");
    expect(result.markdown).not.toContain("建议：");
    expect(result.markdown).not.toContain("查看原文");
    expect(result.markdown).not.toContain("这里是不会进入卡片的第三句冗长背景");
    expect(result.markdown).not.toContain("utm_source");
  });

  it("continues after a partial query failure but fails when every query fails", async () => {
    const topics = [
      {
        id: "technology",
        label: "科技新闻",
        icon: "💻",
        enabled: true,
        sourcePolicy: "authoritative" as const,
        maxItems: 3,
        queries: [newsQuery("working", "working"), newsQuery("broken", "broken")]
      }
    ];
    const partial = await Effect.runPromise(
      generateRivusNewsBrief(
        { edition: "noon", occurrence: "2026-07-29T04:30:00.000Z" },
        {
          env: {
            NEWS_SEARCH_MODE: "doubao",
            DOUBAO_SEARCH_API_KEY: "test",
            FEED_TIMEZONE_OFFSET: "+08:00"
          },
          topics,
          search: async ({ query }) => {
            if (query === "broken") {
              throw new Error("temporary search failure");
            }
            return { logId: "ok", resultCount: 0, timeCostMs: 10, results: [] };
          }
        }
      )
    );
    expect(partial.warnings).toEqual(["部分主题采集失败：科技新闻"]);
    expect(partial.audit.queries).toEqual([
      expect.objectContaining({ queryId: "working", status: "ok" }),
      expect.objectContaining({
        queryId: "broken",
        status: "failed",
        error: "temporary search failure"
      })
    ]);

    const failure = await Effect.runPromise(
      Effect.flip(
        generateRivusNewsBrief(
          { edition: "noon", occurrence: "2026-07-29T04:30:00.000Z" },
          {
            env: {
              NEWS_SEARCH_MODE: "doubao",
              DOUBAO_SEARCH_API_KEY: "test",
              FEED_TIMEZONE_OFFSET: "+08:00"
            },
            topics,
            search: async () => {
              throw new DoubaoSearchError("10406", "free quota exhausted");
            }
          }
        )
      )
    );
    expect(failure).toMatchObject({
      name: AllNewsQueriesFailedError.name,
      result: {
        audit: {
          queries: [
            expect.objectContaining({
              queryId: "working",
              status: "failed",
              errorCode: "10406"
            }),
            expect.objectContaining({
              queryId: "broken",
              status: "failed",
              errorCode: "10406"
            })
          ]
        },
        stories: []
      }
    });
  });

  it("limits search concurrency to two while preserving query audit order", async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const releases: Array<() => void> = [];
    const search = vi.fn<() => Promise<{ resultCount: number; results: [] }>>(
      async () =>
        new Promise<{ resultCount: number; results: [] }>((resolve) => {
          inFlight += 1;
          maxInFlight = Math.max(maxInFlight, inFlight);
          releases.push(() => {
            inFlight -= 1;
            resolve({ resultCount: 0, results: [] });
          });
        })
    );
    const resultPromise = Effect.runPromise(
      generateRivusNewsBrief(
        { edition: "noon", occurrence: "2026-07-29T04:30:00.000Z" },
        {
          env: {
            NEWS_SEARCH_MODE: "doubao",
            DOUBAO_SEARCH_API_KEY: "test",
            FEED_TIMEZONE_OFFSET: "+08:00"
          },
          search,
          maxQueries: 5,
          topics: [newsTopic("technology", ["one", "two", "three", "four", "five"])]
        }
      )
    );

    await vi.waitFor(() => expect(search).toHaveBeenCalledTimes(2));
    releases.shift()!();
    await vi.waitFor(() => expect(search).toHaveBeenCalledTimes(3));
    releases.shift()!();
    await vi.waitFor(() => expect(search).toHaveBeenCalledTimes(4));
    releases.splice(0).forEach((release) => release());
    await vi.waitFor(() => expect(search).toHaveBeenCalledTimes(5));
    releases.splice(0).forEach((release) => release());

    const result = await resultPromise;
    expect(maxInFlight).toBe(2);
    expect(result.audit.queries.map(({ queryId }) => queryId)).toEqual(["one", "two", "three", "four", "five"]);
  });

  it("does not classify query configuration failures as provider unavailability", async () => {
    const failure = await Effect.runPromise(
      Effect.flip(
        generateRivusNewsBrief(
          { edition: "noon", occurrence: "2026-07-29T04:30:00.000Z" },
          {
            env: {
              NEWS_SEARCH_MODE: "doubao",
              DOUBAO_SEARCH_API_KEY: "test",
              FEED_TIMEZONE_OFFSET: "+08:00"
            },
            search: async () => {
              throw new Error("invalid query configuration");
            },
            topics: [newsTopic("technology", ["invalid"])]
          }
        )
      )
    );

    expect(failure).toBeInstanceOf(AggregateError);
    expect(failure).not.toBeInstanceOf(AllNewsQueriesFailedError);
  });

  it("retries a transient Doubao rate limit and succeeds", async () => {
    const sleep = vi.fn<() => Promise<undefined>>(async () => undefined);
    const search = vi
      .fn<() => Promise<{ logId: string; resultCount: number; results: never[] }>>()
      .mockRejectedValueOnce(new DoubaoSearchError("rate_limit_exceeded", "rate limit exceeded"))
      .mockResolvedValueOnce({ logId: "retry-ok", resultCount: 0, results: [] });

    const result = await Effect.runPromise(
      generateRivusNewsBrief(
        { edition: "noon", occurrence: "2026-07-29T04:30:00.000Z" },
        {
          env: {
            NEWS_SEARCH_MODE: "doubao",
            DOUBAO_SEARCH_API_KEY: "test",
            FEED_TIMEZONE_OFFSET: "+08:00"
          },
          random: () => 0.5,
          search,
          sleep,
          topics: [newsTopic("technology", ["retryable"])]
        }
      )
    );

    expect(search).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(result.warnings).toEqual([]);
    expect(result.audit.queries[0]).toMatchObject({ queryId: "retryable", status: "ok" });
  });

  it("marks an exhausted rate limit unavailable after three attempts", async () => {
    const sleepDelays: number[] = [];
    const sleep = vi.fn<(milliseconds: number) => Promise<void>>(async (milliseconds: number) => {
      sleepDelays.push(milliseconds);
    });
    const search = vi.fn<({ query }: { query: string }) => Promise<{ resultCount: number; results: never[] }>>(
      async ({ query }: { query: string }) => {
        if (query === "limited") {
          throw new DoubaoSearchError("rate_limit_exceeded", "rate limit exceeded");
        }
        return { resultCount: 0, results: [] };
      }
    );

    const result = await Effect.runPromise(
      generateRivusNewsBrief(
        { edition: "noon", occurrence: "2026-07-29T04:30:00.000Z" },
        {
          env: {
            NEWS_SEARCH_MODE: "doubao",
            DOUBAO_SEARCH_API_KEY: "test",
            FEED_TIMEZONE_OFFSET: "+08:00"
          },
          random: () => 0,
          search,
          sleep,
          topics: [newsTopic("technology", ["limited"]), newsTopic("policy", ["working"])]
        }
      )
    );

    expect(search).toHaveBeenCalledTimes(4);
    expect(sleep).toHaveBeenCalledTimes(2);
    expect(sleepDelays).toEqual([125, 250]);
    expect(result.warnings).toEqual(["部分主题采集失败：technology"]);
    expect(result.audit.queries).toEqual([
      expect.objectContaining({ queryId: "limited", status: "failed" }),
      expect.objectContaining({ queryId: "working", status: "ok" })
    ]);
  });

  it("does not retry non-transient search errors", async () => {
    const sleep = vi.fn<() => Promise<undefined>>(async () => undefined);
    const search = vi.fn<({ query }: { query: string }) => Promise<{ resultCount: number; results: never[] }>>(
      async ({ query }: { query: string }) => {
        if (query === "invalid") {
          throw new Error("Doubao search query is invalid");
        }
        return { resultCount: 0, results: [] };
      }
    );

    const result = await Effect.runPromise(
      generateRivusNewsBrief(
        { edition: "noon", occurrence: "2026-07-29T04:30:00.000Z" },
        {
          env: {
            NEWS_SEARCH_MODE: "doubao",
            DOUBAO_SEARCH_API_KEY: "test",
            FEED_TIMEZONE_OFFSET: "+08:00"
          },
          search,
          sleep,
          topics: [newsTopic("technology", ["invalid", "working"])]
        }
      )
    );

    expect(search).toHaveBeenCalledTimes(2);
    expect(sleep).not.toHaveBeenCalled();
    expect(result.audit.queries.map(({ queryId, status }) => ({ queryId, status }))).toEqual([
      { queryId: "invalid", status: "failed" },
      { queryId: "working", status: "ok" }
    ]);
  });

  it("honors Retry-After without jitter", async () => {
    const sleep = vi.fn<() => Promise<undefined>>(async () => undefined);
    const search = vi
      .fn<() => Promise<{ resultCount: number; results: never[] }>>()
      .mockRejectedValueOnce(
        new DoubaoSearchError("rate_limit_exceeded", "rate limit exceeded", {
          retryAfterMs: 1_500
        })
      )
      .mockResolvedValueOnce({ resultCount: 0, results: [] });

    await Effect.runPromise(
      generateRivusNewsBrief(
        { edition: "noon", occurrence: "2026-07-29T04:30:00.000Z" },
        {
          env: {
            NEWS_SEARCH_MODE: "doubao",
            DOUBAO_SEARCH_API_KEY: "test",
            FEED_TIMEZONE_OFFSET: "+08:00"
          },
          random: () => 0,
          search,
          sleep,
          topics: [newsTopic("technology", ["retry-after"])]
        }
      )
    );

    expect(sleep).toHaveBeenCalledWith(1_500);
  });

  it("audits invalid publication dates without alarming on routine filtering", async () => {
    const result = await Effect.runPromise(
      generateRivusNewsBrief(
        { edition: "noon", occurrence: "2026-07-29T04:30:00.000Z" },
        {
          env: {
            NEWS_SEARCH_MODE: "doubao",
            DOUBAO_SEARCH_API_KEY: "test",
            FEED_TIMEZONE_OFFSET: "+08:00"
          },
          search: async () => ({
            logId: "ok",
            resultCount: 2,
            timeCostMs: 10,
            results: [
              {
                id: "fine",
                title: "Fine headline",
                url: "https://example.com/fine",
                summary: "fine summary",
                siteName: "Tech",
                publishTime: "2026-07-29T09:00:00+08:00",
                rankScore: 0.9,
                authInfoLevel: 2,
                authInfoDescription: "正常权威",
                rankPosition: 1
              },
              {
                id: "no-time",
                title: "No publish time",
                url: "https://example.com/no-time",
                summary: "no time summary",
                siteName: "Tech",
                rankScore: 0.8,
                authInfoLevel: 2,
                authInfoDescription: "正常权威",
                rankPosition: 2
              }
            ]
          }),
          topics: [
            {
              id: "technology",
              label: "科技新闻",
              icon: "💻",
              enabled: true,
              sourcePolicy: "authoritative",
              maxItems: 3,
              queries: [newsQuery("ai-agent", "AI Agent", ["summary"], ["fine"])]
            }
          ]
        }
      )
    );

    expect(result.warnings).toEqual([]);
    expect(result.audit).toMatchObject({
      counts: { fetched: 2, acceptedHits: 1, rejectedHits: 1 },
      queries: [
        {
          queryId: "ai-agent",
          rejected: { "invalid-publish-time": 1 }
        }
      ]
    });
  });
});

it("runs hybrid search through the news application, merges evidence and preserves quota state", async () => {
  const url = "https://devblogs.microsoft.com/typescript/release";
  const publishedAt = "2026-07-29T01:00:00Z";
  const search = vi.fn<() => Promise<{ resultCount: number; results: NewsSearchResult[] }>>(async () => ({
    resultCount: 1,
    results: [
      {
        id: "primary",
        title: "TypeScript released",
        url,
        summary: "TypeScript released a new compiler.",
        publishTime: publishedAt,
        authInfoLevel: 1,
        rankPosition: 1
      }
    ]
  }));
  search.mockImplementationOnce(async () => ({
    resultCount: 1,
    results: [
      {
        id: "primary",
        title: "TypeScript released",
        url,
        summary: "TypeScript released a new compiler.",
        publishTime: publishedAt,
        authInfoLevel: 1,
        rankPosition: 1
      }
    ]
  }));
  search.mockImplementation(async () => {
    throw new DoubaoSearchError("10406", "quota exhausted");
  });
  const glm = {
    search: vi.fn<() => Promise<Array<{ title: string; url: string; snippet: string }>>>(async () => [
      { title: "TypeScript released", url, snippet: "TypeScript released a compiler" }
    ]),
    read: vi.fn<
      () => Promise<{ title: string; url: string; content: string; truncated: boolean; publishedAt: string }>
    >(async () => ({
      title: "TypeScript released",
      url,
      content: "TypeScript released a new compiler.",
      truncated: false,
      publishedAt
    }))
  };
  const result = await Effect.runPromise(
    generateRivusNewsBrief(
      { edition: "noon", occurrence: "2026-07-29T04:30:00Z" },
      {
        env: { NEWS_SEARCH_MODE: "hybrid" },
        search,
        glm,
        topics: [
          {
            id: "tools",
            label: "开发工具",
            icon: "💻",
            enabled: true,
            sourcePolicy: "official",
            maxItems: 3,
            queries: ["primary", "fallback", "skip-quota"].map((id) => ({
              id,
              text: id,
              intent: "developer-change",
              subjectAny: ["TypeScript"],
              eventAny: ["released"],
              excludedAny: [],
              glm: { query: "TypeScript released", domains: ["devblogs.microsoft.com"] }
            }))
          }
        ]
      }
    )
  );
  expect(search).toHaveBeenCalledTimes(2);
  expect(glm.search).toHaveBeenCalledTimes(2);
  expect(glm.read).toHaveBeenCalledTimes(1);
  expect(result.itemCount).toBe(1);
  expect(result.stories[0]!.queryHits).toBe(3);
  expect(result.audit.counts).toMatchObject({ acceptedHits: 3, canonicalDuplicates: 2 });
  expect(result.audit.queries.map(({ provider }) => provider)).toEqual(["doubao", "glm", "glm"]);
  expect(result.warnings).toEqual([]);
  expect(result.sourceStatus?.state).toBe("recovered");
});

it("does not warn when both providers successfully return no candidates", async () => {
  const result = await Effect.runPromise(
    generateRivusNewsBrief(
      { edition: "noon", occurrence: "2026-07-29T12:30:00+08:00" },
      {
        env: { NEWS_SEARCH_MODE: "hybrid" },
        search: async () => ({ results: [], resultCount: 0 }),
        glm: {
          search: async () => [],
          read: async () => {
            throw new Error("unused");
          }
        },
        topics: [
          {
            id: "test",
            label: "test",
            icon: "",
            enabled: true,
            maxItems: 2,
            sourcePolicy: "official",
            queries: [
              {
                ...newsQuery("empty", "empty", ["TypeScript"], ["release"]),
                glm: { query: "TypeScript release", domains: ["devblogs.microsoft.com"] }
              }
            ]
          }
        ]
      }
    )
  );
  expect(result.itemCount).toBe(0);
  expect(result.warnings).toEqual([]);
  expect(result.sourceStatus?.state).toBe("healthy");
});

it("recovers late-indexed and date-only articles in explicit catch-up without repeating delivered links", async () => {
  const make = (id: string, publishTime: string) => ({
    id,
    title: `TypeScript release ${id}`,
    summary: "TypeScript release",
    url: `https://example.com/${id}`,
    publishTime,
    authInfoLevel: 1,
    rankPosition: 1
  });
  const calls: NewsSearchInput[] = [];
  const result = await Effect.runPromise(
    generateRivusNewsBrief(
      {
        edition: "evening",
        occurrence: "2026-07-29T22:00:00+08:00",
        since: "2026-07-27T18:00:00+08:00",
        reportedUrls: ["https://example.com/delivered?utm_source=feed"]
      },
      {
        env: { NEWS_SEARCH_MODE: "doubao" },
        search: async (input) => {
          calls.push(input);
          return {
            results: [
              make("late", "2026-07-29T09:00:00+08:00"),
              make("date-only", "2026-07-28"),
              make("delivered", "2026-07-29T09:00:00+08:00"),
              make("uncertain", "2026-07-29")
            ],
            resultCount: 4
          };
        },
        topics: [
          {
            id: "test",
            label: "test",
            icon: "",
            enabled: true,
            maxItems: 4,
            sourcePolicy: "official",
            queries: [newsQuery("ts", "TypeScript release", ["TypeScript"], ["release"])]
          }
        ]
      }
    )
  );
  expect(calls[0]!.sinceDay).toBe("2026-07-27");
  expect(result.stories.map((s) => s.canonicalUrl).sort()).toEqual([
    "https://example.com/date-only",
    "https://example.com/late"
  ]);
  expect(result.audit.queries[0]!.rejected).toMatchObject({
    "already-reported": 1,
    "outside-window": 1
  });
});

it("rotates source plans between local noon and evening, including even-sized source lists", async () => {
  const calls: string[] = [];
  for (const [edition, occurrence] of [
    ["noon", "2026-07-29T12:30:00+08:00"],
    ["evening", "2026-07-29T18:00:00+08:00"],
    ["noon", "2026-07-30T12:30:00+08:00"],
    ["evening", "2026-07-30T18:00:00+08:00"]
  ] as const) {
    await Effect.runPromise(
      generateRivusNewsBrief(
        { edition, occurrence },
        {
          env: { NEWS_SEARCH_MODE: "doubao" },
          search: async (input) => {
            calls.push(input.query);
            return { results: [], resultCount: 0 };
          },
          topics: [
            {
              id: "test",
              label: "test",
              icon: "",
              enabled: true,
              maxItems: 1,
              sourcePolicy: "official",
              queries: [
                {
                  ...newsQuery("test", "broad", ["AI"], ["release"]),
                  glm: {
                    query: "release",
                    domains: ["a.com", "b.com", "c.com", "d.com"],
                    sourceQueries: {
                      "a.com": "A release",
                      "b.com": "B release",
                      "c.com": "C release",
                      "d.com": "D release"
                    }
                  }
                }
              ]
            }
          ]
        }
      )
    );
  }
  expect(new Set(calls).size).toBe(4);
});

it.each([{}, { NEWS_SEARCH_MODE: "grok" }, { DOUBAO_SEARCH_API_KEY: "unused" }])(
  "uses default or explicit Grok with bounded audit/cache for %j",
  async (env: NodeJS.ProcessEnv) => {
    const directory = await mkdtemp(join(tmpdir(), "news-grok-"));
    const grok = vi.spyOn(GrokSearchClient.prototype, "search").mockResolvedValue({
      provider: "grok",
      results: [],
      resultCount: 0,
      grok: { nativeTools: ["x_keyword_search"], rejectedResults: 2, costUsd: 0.01 }
    });
    try {
      const topics = [{ ...newsTopic("technology", ["one", "two", "three"]), sourcePolicy: "news" as const }];
      const options = {
        env: { ...env, NEWS_SEARCH_STATE_FILE: join(directory, "budget.json") },
        maxQueries: 6,
        topics,
        now: () => new Date("2026-10-08T04:30:00Z")
      };
      const run = () =>
        Effect.runPromise(generateRivusNewsBrief({ edition: "noon", occurrence: "2026-10-08T04:30:00Z" }, options));
      const result = await run();
      expect(grok).toHaveBeenCalledTimes(1);
      expect(result.audit.queries.filter(({ status }) => status === "skipped")).toHaveLength(2);
      expect(result.audit.queries.find(({ status }) => status === "ok")).toMatchObject({
        provider: "grok",
        grok: { rejectedResults: 2, costUsd: 0.01 },
        searchUsage: { dailyUsed: 1, dailyLimit: 12, monthlyLimit: 360 }
      });
      expect(result.warnings).toEqual(["本轮按预算轮换采集 1/3 组主题"]);
      const cached = await run();
      expect(grok).toHaveBeenCalledTimes(1);
      expect(cached.audit.queries.find(({ status }) => status === "ok")?.searchUsage?.source).toBe("cache");
    } finally {
      grok.mockRestore();
      await rm(directory, { recursive: true, force: true });
    }
  }
);

it("uses full topic text for Grok and records the model note only when Grok returns results", async () => {
  const query = {
    ...newsQuery("test", "OpenAI released", ["OpenAI"], ["released"]),
    glm: {
      query: "source",
      domains: ["openai.com"],
      sourceQueries: { "openai.com": "domain-specific" }
    }
  };
  const search = vi.fn<() => Promise<{ provider: "grok"; resultCount: number; results: NewsSearchResult[] }>>(
    async () => ({
      provider: "grok" as const,
      resultCount: 1,
      results: [
        {
          id: "grok-1",
          title: "OpenAI released",
          url: "https://x.com/openai/status/1",
          summary: "OpenAI released a new model.",
          publishTime: "2026-10-08T02:00:00.000Z",
          authInfoLevel: 4,
          rankPosition: 1
        }
      ]
    })
  );
  const result = await Effect.runPromise(
    generateRivusNewsBrief(
      { edition: "noon", occurrence: "2026-10-08T04:30:00Z" },
      {
        env: { NEWS_SEARCH_MODE: "grok" },
        search,
        topics: [{ ...newsTopic("test", []), queries: [query], sourcePolicy: "news" }]
      }
    )
  );
  expect(search).toHaveBeenCalledWith(expect.objectContaining({ query: "OpenAI released" }));
  expect(search).toHaveBeenCalledWith(
    expect.objectContaining({
      window: {
        since: "2026-10-07T16:00:00.000Z",
        until: "2026-10-08T04:30:00.000Z"
      }
    })
  );
  expect(result.sourceStatus?.state).toBe("healthy");
  expect(result.warnings).toEqual([]);
  expect(result.sourceStatus?.notes.join(" ")).toContain("未独立核验");
});

it.each([undefined, "grok"])("does not retry Grok failures or invoke fallback in mode %s", async (mode) => {
  const search = vi.fn<() => Promise<never>>(async () => {
    throw new NewsSearchError("grok_cli_failed", "CLI failed");
  });
  await expect(
    Effect.runPromise(
      generateRivusNewsBrief(
        { edition: "noon", occurrence: "2026-10-08T04:30:00Z" },
        { env: { NEWS_SEARCH_MODE: mode }, search, topics: [newsTopic("technology", ["one"])] }
      )
    )
  ).rejects.toThrow("新闻搜索未完成：Grok 调用失败");
  expect(search).toHaveBeenCalledTimes(1);
});

it("preserves safe Grok timeout diagnostics in the failed evening brief", async () => {
  const search = vi.fn<() => Promise<never>>(async () => {
    throw new NewsSearchError("grok_timeout", "private stderr", {
      grok: {
        nativeTools: ["x_keyword_search"],
        nativeCallCount: 1,
        elapsedMs: 120_000,
        rejectedResults: 0
      }
    });
  });
  const result = await Effect.runPromise(
    Effect.result(
      generateRivusNewsBrief(
        { edition: "evening", occurrence: "2026-10-08T11:00:00Z" },
        { env: { NEWS_SEARCH_MODE: "grok" }, search, topics: [newsTopic("technology", ["one"])] }
      )
    )
  );
  expect(search).toHaveBeenCalledWith(
    expect.objectContaining({
      window: {
        since: "2026-10-08T04:30:00.000Z",
        until: "2026-10-08T11:00:00.000Z"
      }
    })
  );
  expect(result).toMatchObject({
    _tag: "Failure",
    failure: {
      message: "新闻搜索未完成：Grok 搜索超时。本次未生成新闻简报。",
      result: {
        audit: {
          queries: [
            expect.objectContaining({
              errorCode: "grok_timeout",
              grok: {
                nativeTools: ["x_keyword_search"],
                nativeCallCount: 1,
                elapsedMs: 120_000,
                rejectedResults: 0
              }
            })
          ]
        }
      }
    }
  });
  expect(search).toHaveBeenCalledTimes(1);
});

describe("DeepSeek news fallback", () => {
  const doubaoUrl = "https://open.feedcoopapi.com/search_api/web_search";
  const occurrence = "2026-10-04T12:30:00+08:00";
  const publishedAt = "2026-10-04T04:00:00.000Z";

  const deepSeekPayload = JSON.stringify({
    results: [
      {
        rerank_score: 2.4,
        title: "TypeScript 正式发布 6.0",
        url: "https://devblogs.microsoft.com/typescript/release",
        snippet: "TypeScript 6.0 was released.",
        summary: "TypeScript 正式发布 6.0，包含编译器改进。",
        content: "",
        site_name: "Microsoft DevBlogs",
        site_icon: null,
        date: publishedAt,
        authority: 3
      }
    ]
  });

  async function withStubbedFetch<T>(
    respond: (url: string) => Response,
    run: (counts: { doubao: number; deepseek: number }) => Promise<T>
  ): Promise<T> {
    const counts = { doubao: 0, deepseek: 0 };
    const fetch = vi.fn<(input: RequestInfo | URL) => Promise<Response>>(
      async (input: RequestInfo | URL): Promise<Response> => {
        const url = requestUrl(input);
        if (url === doubaoUrl) {
          counts.doubao += 1;
          return respond(url);
        }
        counts.deepseek += 1;
        return respond(url);
      }
    );
    vi.stubGlobal("fetch", fetch);
    try {
      return await run(counts);
    } finally {
      vi.unstubAllGlobals();
    }
  }

  it("rejects an unsupported fallback provider name", async () => {
    const result = await Effect.runPromise(
      Effect.result(
        generateRivusNewsBrief(
          { edition: "noon", occurrence },
          {
            env: { NEWS_SEARCH_MODE: "doubao", NEWS_SEARCH_FALLBACK: "perplexity" },
            search: async () => ({ resultCount: 0, results: [] }),
            topics: [newsTopic("technology", ["one"])]
          }
        )
      )
    );
    expect(result).toMatchObject({
      _tag: "Failure",
      failure: { message: "NEWS_SEARCH_FALLBACK must be deepseek." }
    });
  });

  it("requires a DeepSeek key when the fallback is enabled", async () => {
    const result = await Effect.runPromise(
      Effect.result(
        generateRivusNewsBrief(
          { edition: "noon", occurrence },
          {
            env: {
              NEWS_SEARCH_MODE: "doubao",
              NEWS_SEARCH_FALLBACK: "deepseek",
              DOUBAO_SEARCH_API_KEY: "test"
            },
            topics: [newsTopic("technology", ["one"])]
          }
        )
      )
    );
    expect(result).toMatchObject({
      _tag: "Failure",
      failure: { message: "DEEPSEEK_API_KEY is required for news briefs." }
    });
  });

  it("recovers a Doubao server error through DeepSeek and discloses it", async () => {
    const directory = await mkdtemp(join(tmpdir(), "news-deepseek-fallback-"));
    try {
      const outcome = await withStubbedFetch(
        (url) =>
          url === doubaoUrl ? new Response("down", { status: 500 }) : new Response(deepSeekPayload, { status: 200 }),
        async (counts) => {
          const result = await Effect.runPromise(
            generateRivusNewsBrief(
              { edition: "noon", occurrence },
              {
                env: {
                  NEWS_SEARCH_MODE: "doubao",
                  NEWS_SEARCH_FALLBACK: "deepseek",
                  DOUBAO_SEARCH_API_KEY: "test",
                  DEEPSEEK_API_KEY: "test",
                  NEWS_SEARCH_STATE_FILE: join(directory, "budget.json")
                },
                now: () => new Date(occurrence),
                sleep: async () => undefined,
                topics: [
                  {
                    ...newsTopic("technology", ["one"]),
                    queries: [newsQuery("one", "TypeScript 正式发布", ["正式发布"], ["TypeScript"])]
                  }
                ]
              }
            )
          );
          return { counts, result };
        }
      );
      expect(outcome.counts).toEqual({ doubao: 1, deepseek: 1 });
      expect(outcome.result.audit.queries[0]).toMatchObject({
        status: "ok",
        provider: "deepseek",
        providerFallback: { triggeredBy: "http_500" },
        searchUsage: { source: "network", dailyLimit: 14, monthlyLimit: 420 }
      });
      expect(outcome.result.stories[0]).toMatchObject({ siteName: "Microsoft DevBlogs" });
      expect(outcome.result.sourceStatus?.notes.join(" ")).toContain("1 组查询由备用来源 DeepSeek 补查");
      expect(outcome.result.sourceStatus?.notes.join(" ")).toContain("已按发布时间重新核对窗口");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("keeps the primary failure for official topics DeepSeek cannot serve", async () => {
    const directory = await mkdtemp(join(tmpdir(), "news-deepseek-official-"));
    try {
      const outcome = await withStubbedFetch(
        () => new Response("down", { status: 500 }),
        async (counts) =>
          Effect.runPromise(
            Effect.result(
              generateRivusNewsBrief(
                { edition: "noon", occurrence },
                {
                  env: {
                    NEWS_SEARCH_MODE: "doubao",
                    NEWS_SEARCH_FALLBACK: "deepseek",
                    DOUBAO_SEARCH_API_KEY: "test",
                    DEEPSEEK_API_KEY: "test",
                    NEWS_SEARCH_STATE_FILE: join(directory, "budget.json")
                  },
                  now: () => new Date(occurrence),
                  sleep: async () => undefined,
                  topics: [
                    {
                      ...newsTopic("technology", ["one"]),
                      sourcePolicy: "official" as const,
                      queries: [newsQuery("one", "TypeScript 正式发布", ["正式发布"], ["TypeScript"])]
                    }
                  ]
                }
              )
            )
          ).then((result) => ({ counts, exit: result }))
      );
      expect(outcome.counts).toEqual({ doubao: 1, deepseek: 0 });
      expect(outcome.exit).toMatchObject({
        _tag: "Failure",
        failure: {
          result: {
            audit: {
              queries: [expect.objectContaining({ status: "failed", errorCode: "http_500" })]
            }
          }
        }
      });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("tries DeepSeek before GLM in hybrid mode and keeps GLM when both fail", async () => {
    const directory = await mkdtemp(join(tmpdir(), "news-deepseek-hybrid-"));
    const url = "https://devblogs.microsoft.com/typescript/release";
    const glm = {
      search: vi.fn<() => Promise<Array<{ title: string; url: string; snippet: string }>>>(async () => [
        { title: "TypeScript 正式发布 6.0", url, snippet: "TypeScript 6.0 was released." }
      ]),
      read: vi.fn<
        () => Promise<{ title: string; url: string; content: string; truncated: boolean; publishedAt: string }>
      >(async () => ({
        title: "TypeScript 正式发布 6.0",
        url,
        content: "TypeScript 正式发布 6.0，包含编译器改进。",
        truncated: false,
        publishedAt
      }))
    };
    try {
      const doubaoQuota = JSON.stringify({
        ResponseMetadata: { Error: { Code: "10406", Message: "free quota exhausted" } }
      });
      const outcome = await withStubbedFetch(
        (urlToRespond: string) =>
          urlToRespond === doubaoUrl
            ? new Response(doubaoQuota, { status: 200 })
            : new Response("down", { status: 503 }),
        async (counts) => {
          const result = await Effect.runPromise(
            generateRivusNewsBrief(
              { edition: "noon", occurrence },
              {
                env: {
                  NEWS_SEARCH_MODE: "hybrid",
                  NEWS_SEARCH_FALLBACK: "deepseek",
                  DOUBAO_SEARCH_API_KEY: "test",
                  DEEPSEEK_API_KEY: "test",
                  NEWS_SEARCH_STATE_FILE: join(directory, "budget.json")
                },
                now: () => new Date(occurrence),
                sleep: async () => undefined,
                glm,
                topics: [
                  {
                    ...newsTopic("technology", ["one"]),
                    queries: [
                      {
                        ...newsQuery("one", "TypeScript 正式发布", ["正式发布"], ["TypeScript"]),
                        glm: { query: "TypeScript release", domains: ["devblogs.microsoft.com"] }
                      }
                    ]
                  }
                ]
              }
            )
          );
          return { counts, result };
        }
      );
      expect(outcome.counts).toEqual({ doubao: 1, deepseek: 1 });
      expect(glm.search).toHaveBeenCalledTimes(1);
      expect(outcome.result.audit.queries[0]?.provider).toBe("glm");
      expect(outcome.result.stories.length).toBeGreaterThan(0);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("serves hybrid queries from DeepSeek without disturbing GLM when it recovers", async () => {
    const directory = await mkdtemp(join(tmpdir(), "news-deepseek-hybrid-ok-"));
    const glm = {
      search: vi.fn<() => Promise<never[]>>(async () => []),
      read: vi.fn<() => Promise<never>>(async () => {
        throw new Error("unused");
      })
    };
    try {
      const doubaoQuota = JSON.stringify({
        ResponseMetadata: { Error: { Code: "10406", Message: "free quota exhausted" } }
      });
      const outcome = await withStubbedFetch(
        (urlToRespond: string) =>
          urlToRespond === doubaoUrl
            ? new Response(doubaoQuota, { status: 200 })
            : new Response(deepSeekPayload, { status: 200 }),
        async (counts) => {
          const result = await Effect.runPromise(
            generateRivusNewsBrief(
              { edition: "noon", occurrence },
              {
                env: {
                  NEWS_SEARCH_MODE: "hybrid",
                  NEWS_SEARCH_FALLBACK: "deepseek",
                  DOUBAO_SEARCH_API_KEY: "test",
                  DEEPSEEK_API_KEY: "test",
                  NEWS_SEARCH_STATE_FILE: join(directory, "budget.json")
                },
                now: () => new Date(occurrence),
                sleep: async () => undefined,
                glm,
                topics: [
                  {
                    ...newsTopic("technology", ["one"]),
                    queries: [
                      {
                        ...newsQuery("one", "TypeScript 正式发布", ["正式发布"], ["TypeScript"]),
                        glm: { query: "TypeScript release", domains: ["devblogs.microsoft.com"] }
                      }
                    ]
                  }
                ]
              }
            )
          );
          return { counts, result };
        }
      );
      expect(outcome.counts).toEqual({ doubao: 1, deepseek: 1 });
      expect(glm.search).not.toHaveBeenCalled();
      expect(outcome.result.audit.queries[0]).toMatchObject({
        status: "ok",
        provider: "deepseek",
        providerFallback: { triggeredBy: "10406" }
      });
      expect(outcome.result.sourceStatus?.notes.join(" ")).toContain("备用来源 DeepSeek 补查");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});

describe("DeepSeek news supplement", () => {
  const doubaoUrl = "https://open.feedcoopapi.com/search_api/web_search";
  const occurrence = "2026-10-04T12:30:00+08:00";

  function supplementQuery(id: string, keywords: string[]): NewsTopicQuery {
    return {
      ...newsQuery(id, id, ["正式发布"], ["正式发布"]),
      deepseek: { queries: keywords }
    };
  }

  function deepSeekBody(url: string, title: string): string {
    return JSON.stringify({
      results: [
        {
          rerank_score: 2.4,
          title: `${title} 正式发布`,
          url,
          snippet: `${title} announced.`,
          summary: `${title} 正式发布，并开放 API。`,
          site_name: title,
          date: "2026-10-03T16:00:00Z",
          authority: 3
        }
      ]
    });
  }

  function doubaoBody(url: string, title: string): string {
    return JSON.stringify({
      ResponseMetadata: {},
      Result: {
        LogId: "log-supplement",
        ResultCount: 1,
        TimeCost: 9,
        WebResults: [
          {
            Id: `doubao-${title}`,
            Title: `${title} 正式发布`,
            Url: url,
            SiteName: title,
            Summary: `${title} 正式发布，并开放 API。`,
            PublishTime: "2026-10-04T09:00:00+08:00",
            RankScore: 0.9,
            SortId: 1,
            AuthInfoDes: "官方站点",
            AuthInfoLevel: 1
          }
        ]
      }
    });
  }

  it("rejects combining the supplement with the fallback", async () => {
    const result = await Effect.runPromise(
      Effect.result(
        generateRivusNewsBrief(
          { edition: "noon", occurrence },
          {
            env: {
              NEWS_SEARCH_MODE: "doubao",
              NEWS_SEARCH_FALLBACK: "deepseek",
              NEWS_SEARCH_SUPPLEMENT: "deepseek"
            },
            search: async () => ({ resultCount: 0, results: [] }),
            topics: [newsTopic("technology", ["one"])]
          }
        )
      )
    );
    expect(result).toMatchObject({
      _tag: "Failure",
      failure: { message: expect.stringContaining("cannot be set together") }
    });
  });

  it("rejects an unsupported supplement provider name", async () => {
    const result = await Effect.runPromise(
      Effect.result(
        generateRivusNewsBrief(
          { edition: "noon", occurrence },
          {
            env: { NEWS_SEARCH_MODE: "doubao", NEWS_SEARCH_SUPPLEMENT: "perplexity" },
            search: async () => ({ resultCount: 0, results: [] }),
            topics: [newsTopic("technology", ["one"])]
          }
        )
      )
    );
    expect(result).toMatchObject({
      _tag: "Failure",
      failure: { message: "NEWS_SEARCH_SUPPLEMENT must be deepseek." }
    });
  });

  it("merges the primary page with per-keyword DeepSeek pages and deduplicates", async () => {
    const directory = await mkdtemp(join(tmpdir(), "news-deepseek-supplement-"));
    const bodies: string[] = [];
    const fetch = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = requestUrl(input);
        if (url === doubaoUrl) {
          return new Response(doubaoBody("https://example.com/shared", "Doubao"), { status: 200 });
        }
        bodies.push(requestBodyText(init));
        const query = JSON.parse(requestBodyText(init)).query as string;
        if (query.startsWith("doubao-keyword")) {
          return new Response(deepSeekBody("https://example.com/shared?utm_source=feed", "DeepSeek A"), {
            status: 200
          });
        }
        return new Response(deepSeekBody("https://example.com/supplement-only", "DeepSeek B"), {
          status: 200
        });
      }
    );
    vi.stubGlobal("fetch", fetch);
    try {
      const result = await Effect.runPromise(
        generateRivusNewsBrief(
          { edition: "noon", occurrence },
          {
            env: {
              NEWS_SEARCH_MODE: "doubao",
              NEWS_SEARCH_SUPPLEMENT: "deepseek",
              DOUBAO_SEARCH_API_KEY: "test",
              DEEPSEEK_API_KEY: "test",
              NEWS_SEARCH_STATE_FILE: join(directory, "budget.json")
            },
            now: () => new Date(occurrence),
            topics: [
              {
                ...newsTopic("technology", []),
                queries: [supplementQuery("one", ["doubao-keyword", "deepseek-keyword"])]
              }
            ]
          }
        )
      );
      expect(fetch).toHaveBeenCalledTimes(3);
      expect([...bodies].sort()).toEqual([
        expect.stringContaining("deepseek-keyword after:2026-10-04"),
        expect.stringContaining("doubao-keyword after:2026-10-04")
      ]);
      expect(result.audit.queries[0]).toMatchObject({
        status: "ok",
        fetched: 2,
        mergedSources: [
          { source: "doubao", status: "ok", fetched: 1, contributed: 1 },
          { source: "deepseek", status: "ok", fetched: 1, contributed: 0 },
          { source: "deepseek", status: "ok", fetched: 1, contributed: 1 }
        ]
      });
      expect(result.stories.map(({ canonicalUrl }) => canonicalUrl).sort()).toEqual([
        "https://example.com/shared",
        "https://example.com/supplement-only"
      ]);
      expect(result.sourceStatus?.state).toBe("healthy");
    } finally {
      vi.unstubAllGlobals();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("keeps a failing supplement away from a successful primary", async () => {
    const directory = await mkdtemp(join(tmpdir(), "news-deepseek-supplement-budget-"));
    const fetch = vi.fn<(input: RequestInfo | URL) => Promise<Response>>(async (input: RequestInfo | URL) => {
      const url = requestUrl(input);
      if (url === doubaoUrl) {
        return new Response(doubaoBody("https://example.com/primary", "Doubao"), { status: 200 });
      }
      throw new Error("deepseek budget must not fetch");
    });
    vi.stubGlobal("fetch", fetch);
    try {
      const result = await Effect.runPromise(
        generateRivusNewsBrief(
          { edition: "noon", occurrence },
          {
            env: {
              NEWS_SEARCH_MODE: "doubao",
              NEWS_SEARCH_SUPPLEMENT: "deepseek",
              DOUBAO_SEARCH_API_KEY: "test",
              DEEPSEEK_API_KEY: "test",
              DEEPSEEK_SEARCH_DAILY_LIMIT: "0",
              NEWS_SEARCH_STATE_FILE: join(directory, "budget.json")
            },
            now: () => new Date(occurrence),
            topics: [
              {
                ...newsTopic("technology", []),
                queries: [supplementQuery("one", ["unused-keyword"])]
              }
            ]
          }
        )
      );
      expect(result.audit.queries[0]).toMatchObject({
        status: "ok",
        mergedSources: [
          { source: "doubao", status: "ok" },
          {
            source: "deepseek",
            status: "failed",
            code: "local_budget_exhausted"
          }
        ]
      });
      expect(result.stories).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("answers deferred queries with DeepSeek alone and discloses the deferral", async () => {
    const directory = await mkdtemp(join(tmpdir(), "news-deepseek-supplement-deferred-"));
    const fetch = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = requestUrl(input);
        if (url === doubaoUrl) {
          return new Response(doubaoBody("https://example.com/selected", "Doubao"), { status: 200 });
        }
        const query = JSON.parse(requestBodyText(init)).query as string;
        if (query.includes("selected-keyword")) {
          return new Response(deepSeekBody("https://example.com/selected-ds", "Selected"), {
            status: 200
          });
        }
        return new Response(deepSeekBody("https://example.com/deferred-only", "Deferred"), {
          status: 200
        });
      }
    );
    vi.stubGlobal("fetch", fetch);
    try {
      const result = await Effect.runPromise(
        generateRivusNewsBrief(
          { edition: "noon", occurrence },
          {
            env: {
              NEWS_SEARCH_MODE: "doubao",
              NEWS_SEARCH_SUPPLEMENT: "deepseek",
              DOUBAO_SEARCH_API_KEY: "test",
              DEEPSEEK_API_KEY: "test",
              NEWS_SEARCH_STATE_FILE: join(directory, "budget.json"),
              NEWS_SEARCH_MAX_QUERIES: "1"
            },
            maxQueries: 1,
            now: () => new Date(occurrence),
            topics: [
              {
                ...newsTopic("technology", []),
                queries: [
                  supplementQuery("selected", ["selected-keyword"]),
                  supplementQuery("deferred", ["deferred-keyword"])
                ]
              }
            ]
          }
        )
      );
      expect(result.audit.queries[0]).toMatchObject({
        queryId: "selected",
        status: "ok",
        mergedSources: [
          { source: "doubao", status: "ok", fetched: 1, contributed: 1 },
          { source: "deepseek", status: "ok", fetched: 1, contributed: 1 }
        ]
      });
      expect(result.audit.queries[0]!.providerFallback).toBeUndefined();
      expect(result.audit.queries[1]).toMatchObject({
        queryId: "deferred",
        status: "ok",
        provider: "deepseek",
        providerFallback: { triggeredBy: "query_deferred" },
        mergedSources: [{ source: "deepseek", status: "ok", fetched: 1, contributed: 1 }]
      });
      expect(result.sourceStatus?.notes.join(" ")).toContain("1 组查询由 DeepSeek 补充采集");
      expect(result.stories.map(({ canonicalUrl }) => canonicalUrl).sort()).toEqual([
        "https://example.com/deferred-only",
        "https://example.com/selected",
        "https://example.com/selected-ds"
      ]);
    } finally {
      vi.unstubAllGlobals();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("auto-enables DeepSeek supplement in Grok mode when DEEPSEEK_API_KEY is set", async () => {
    const directory = await mkdtemp(join(tmpdir(), "news-grok-ds-auto-"));
    const grok = vi.spyOn(GrokSearchClient.prototype, "search").mockResolvedValue({
      provider: "grok",
      resultCount: 0,
      results: []
    });
    const fetch = vi.fn<() => Promise<Response>>(
      async () => new Response(deepSeekBody("https://example.com/auto-supplement", "Auto"), { status: 200 })
    );
    vi.stubGlobal("fetch", fetch);
    try {
      const result = await Effect.runPromise(
        generateRivusNewsBrief(
          { edition: "noon", occurrence },
          {
            env: {
              NEWS_SEARCH_MODE: "grok",
              DEEPSEEK_API_KEY: "test",
              NEWS_SEARCH_STATE_FILE: join(directory, "news-search.json")
            },
            now: () => new Date(occurrence),
            topics: [
              {
                ...newsTopic("technology", []),
                sourcePolicy: "news" as const,
                queries: [supplementQuery("one", ["auto-keyword"])]
              }
            ]
          }
        )
      );
      expect(grok).toHaveBeenCalledTimes(1);
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(result.audit.queries[0]).toMatchObject({
        status: "ok",
        mergedSources: [
          { source: "grok", status: "ok", fetched: 0, contributed: 0 },
          { source: "deepseek", status: "ok", fetched: 1, contributed: 1 }
        ]
      });
    } finally {
      grok.mockRestore();
      vi.unstubAllGlobals();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("allows disabling the Grok DeepSeek auto-supplement with an empty NEWS_SEARCH_SUPPLEMENT", async () => {
    const directory = await mkdtemp(join(tmpdir(), "news-grok-ds-opt-out-"));
    const grok = vi.spyOn(GrokSearchClient.prototype, "search").mockResolvedValue({
      provider: "grok",
      resultCount: 0,
      results: []
    });
    const fetch = vi.fn<() => Promise<Response>>(async () => {
      throw new Error("should not call DeepSeek when disabled");
    });
    vi.stubGlobal("fetch", fetch);
    try {
      const result = await Effect.runPromise(
        generateRivusNewsBrief(
          { edition: "noon", occurrence },
          {
            env: {
              NEWS_SEARCH_MODE: "grok",
              NEWS_SEARCH_SUPPLEMENT: "",
              DEEPSEEK_API_KEY: "test",
              NEWS_SEARCH_STATE_FILE: join(directory, "news-search.json")
            },
            now: () => new Date(occurrence),
            topics: [
              {
                ...newsTopic("technology", []),
                sourcePolicy: "news" as const,
                queries: [supplementQuery("one", ["disabled-keyword"])]
              }
            ]
          }
        )
      );
      expect(grok).toHaveBeenCalledTimes(1);
      expect(fetch).not.toHaveBeenCalled();
      expect(result.audit.queries[0]?.mergedSources).toBeUndefined();
    } finally {
      grok.mockRestore();
      vi.unstubAllGlobals();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("does not auto-enable supplement when NEWS_SEARCH_FALLBACK=deepseek is set in Grok mode", async () => {
    const directory = await mkdtemp(join(tmpdir(), "news-grok-ds-fallback-coexist-"));
    const grok = vi.spyOn(GrokSearchClient.prototype, "search").mockResolvedValue({
      provider: "grok",
      resultCount: 0,
      results: []
    });
    const fetch = vi.fn<() => Promise<Response>>(async () => {
      throw new Error("should not call DeepSeek supplement when fallback is configured");
    });
    vi.stubGlobal("fetch", fetch);
    try {
      const result = await Effect.runPromise(
        generateRivusNewsBrief(
          { edition: "noon", occurrence },
          {
            env: {
              NEWS_SEARCH_MODE: "grok",
              NEWS_SEARCH_FALLBACK: "deepseek",
              DEEPSEEK_API_KEY: "test",
              NEWS_SEARCH_STATE_FILE: join(directory, "news-search.json")
            },
            now: () => new Date(occurrence),
            topics: [
              {
                ...newsTopic("technology", []),
                sourcePolicy: "news" as const,
                queries: [supplementQuery("one", ["coexist-keyword"])]
              }
            ]
          }
        )
      );
      expect(grok).toHaveBeenCalledTimes(1);
      expect(fetch).not.toHaveBeenCalled();
      expect(result.audit.queries[0]?.mergedSources).toBeUndefined();
    } finally {
      grok.mockRestore();
      vi.unstubAllGlobals();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("runs DeepSeek alone when the primary has a source outage", async () => {
    const directory = await mkdtemp(join(tmpdir(), "news-deepseek-supplement-outage-"));
    const fetch = vi.fn<(input: RequestInfo | URL) => Promise<Response>>(async (input: RequestInfo | URL) => {
      const url = requestUrl(input);
      if (url === doubaoUrl) {
        return new Response("down", { status: 500 });
      }
      return new Response(deepSeekBody("https://example.com/deepseek-only", "DeepSeek"), {
        status: 200
      });
    });
    vi.stubGlobal("fetch", fetch);
    try {
      const result = await Effect.runPromise(
        generateRivusNewsBrief(
          { edition: "noon", occurrence },
          {
            env: {
              NEWS_SEARCH_MODE: "doubao",
              NEWS_SEARCH_SUPPLEMENT: "deepseek",
              DOUBAO_SEARCH_API_KEY: "test",
              DEEPSEEK_API_KEY: "test",
              NEWS_SEARCH_STATE_FILE: join(directory, "budget.json")
            },
            now: () => new Date(occurrence),
            topics: [
              {
                ...newsTopic("technology", []),
                queries: [supplementQuery("one", ["outage-keyword"])]
              }
            ]
          }
        )
      );
      expect(result.audit.queries[0]).toMatchObject({
        status: "ok",
        provider: "deepseek",
        providerFallback: { triggeredBy: "http_500" }
      });
      expect(result.stories[0]).toMatchObject({
        canonicalUrl: "https://example.com/deepseek-only"
      });
      expect(result.sourceStatus?.notes.join(" ")).toContain("由备用来源 DeepSeek 补查");
    } finally {
      vi.unstubAllGlobals();
      await rm(directory, { recursive: true, force: true });
    }
  });
});

describe("DeepSeek independent budget ledger", () => {
  const occurrence = "2026-10-04T12:30:00+08:00";

  function supplementTopics() {
    return [
      {
        ...newsTopic("technology", []),
        sourcePolicy: "news" as const,
        queries: [
          {
            ...newsQuery("one", "OpenAI 正式发布", ["正式发布"], ["OpenAI"]),
            deepseek: { queries: ["OpenAI 新模型"] }
          }
        ]
      }
    ];
  }

  it("keeps the Grok leg running when DeepSeek exhausts its own ledger", async () => {
    const directory = await mkdtemp(join(tmpdir(), "news-ds-ledger-exhausted-"));
    const grok = vi.spyOn(GrokSearchClient.prototype, "search").mockResolvedValue({
      provider: "grok",
      resultCount: 1,
      results: [
        {
          id: "grok-post",
          title: "OpenAI 正式发布新模型",
          url: "https://x.com/OpenAI/status/1",
          summary: "OpenAI 正式发布新模型，并开放 API。",
          publishTime: "2026-10-04T03:00:00.000Z",
          authInfoLevel: 2,
          authInfoDescription: "正常权威",
          rankPosition: 1
        }
      ]
    });
    try {
      const result = await Effect.runPromise(
        generateRivusNewsBrief(
          { edition: "noon", occurrence },
          {
            env: {
              NEWS_SEARCH_MODE: "grok",
              NEWS_SEARCH_SUPPLEMENT: "deepseek",
              DEEPSEEK_API_KEY: "test",
              DEEPSEEK_SEARCH_DAILY_LIMIT: "0",
              NEWS_SEARCH_STATE_FILE: join(directory, "news-search.json")
            },
            now: () => new Date(occurrence),
            topics: supplementTopics()
          }
        )
      );
      expect(grok).toHaveBeenCalledTimes(1);
      expect(result.audit.queries[0]).toMatchObject({
        status: "ok",
        mergedSources: [
          { source: "grok", status: "ok", fetched: 1, contributed: 1 },
          { source: "deepseek", status: "failed", code: "local_budget_exhausted" }
        ]
      });
      expect(result.stories.map(({ canonicalUrl }) => canonicalUrl)).toEqual(["https://x.com/OpenAI/status/1"]);
      // The primary ledger carries only the Grok reservation and cache page;
      // DeepSeek's exhausted ledger never wrote a file.
      const primary = JSON.parse(await readFile(join(directory, "news-search.json"), "utf8")) as {
        daily: Record<string, number>;
        cache: Record<string, { request: { provider: string } }>;
      };
      expect(primary.daily).toEqual({ "2026-10-04": 1 });
      expect(Object.values(primary.cache).map((entry) => entry.request.provider)).toEqual(["grok://cli/v1/default"]);
      expect(existsSync(join(directory, "deepseek-search.json"))).toBe(false);
    } finally {
      grok.mockRestore();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("keeps the DeepSeek leg running when the primary exhausts its own ledger", async () => {
    const directory = await mkdtemp(join(tmpdir(), "news-primary-ledger-exhausted-"));
    const grok = vi.spyOn(GrokSearchClient.prototype, "search");
    const fetch = vi.fn<() => Promise<Response>>(
      async () =>
        new Response(
          JSON.stringify({
            results: [
              {
                rerank_score: 2.4,
                title: "OpenAI 正式发布新模型",
                url: "https://openai.com/news/new-model",
                summary: "OpenAI 正式发布新模型，并开放 API。",
                site_name: "OpenAI",
                date: "2026-10-03T16:00:00Z",
                authority: 3
              }
            ]
          }),
          { status: 200 }
        )
    );
    vi.stubGlobal("fetch", fetch);
    try {
      const result = await Effect.runPromise(
        generateRivusNewsBrief(
          { edition: "noon", occurrence },
          {
            env: {
              NEWS_SEARCH_MODE: "grok",
              NEWS_SEARCH_SUPPLEMENT: "deepseek",
              DEEPSEEK_API_KEY: "test",
              NEWS_SEARCH_DAILY_LIMIT: "0",
              NEWS_SEARCH_STATE_FILE: join(directory, "news-search.json")
            },
            now: () => new Date(occurrence),
            topics: supplementTopics()
          }
        )
      );
      expect(grok).not.toHaveBeenCalled();
      expect(result.audit.queries[0]).toMatchObject({
        status: "ok",
        provider: "deepseek",
        providerFallback: { triggeredBy: "local_budget_exhausted" },
        mergedSources: [
          { source: "grok", status: "failed", code: "local_budget_exhausted" },
          { source: "deepseek", status: "ok", fetched: 1, contributed: 1 }
        ]
      });
      expect(result.stories.map(({ canonicalUrl }) => canonicalUrl)).toEqual(["https://openai.com/news/new-model"]);
      // The primary ledger stopped the Grok caller before any request; only
      // DeepSeek's own ledger records the supplement attempt.
      expect(existsSync(join(directory, "news-search.json"))).toBe(false);
      const deepSeek = JSON.parse(await readFile(join(directory, "deepseek-search.json"), "utf8")) as {
        daily: Record<string, number>;
      };
      expect(deepSeek.daily).toEqual({ "2026-10-04": 1 });
    } finally {
      grok.mockRestore();
      vi.unstubAllGlobals();
      await rm(directory, { recursive: true, force: true });
    }
  });
});

it("runs the Grok leg after DeepSeek spending passes the primary's cap", async () => {
  const directory = await mkdtemp(join(tmpdir(), "news-ds-ledger-overspend-"));
  const grok = vi.spyOn(GrokSearchClient.prototype, "search").mockResolvedValue({
    provider: "grok",
    resultCount: 0,
    results: []
  });
  const fetch = vi.fn<() => Promise<Response>>(
    async () =>
      new Response(
        JSON.stringify({
          results: [
            {
              rerank_score: 2.4,
              title: "OpenAI 正式发布新模型",
              url: "https://openai.com/news/new-model",
              summary: "OpenAI 正式发布新模型，并开放 API。",
              site_name: "OpenAI",
              date: "2026-10-03T16:00:00Z",
              authority: 3
            }
          ]
        }),
        { status: 200 }
      )
  );
  vi.stubGlobal("fetch", fetch);
  try {
    const options = {
      env: {
        NEWS_SEARCH_MODE: "grok",
        NEWS_SEARCH_SUPPLEMENT: "deepseek",
        DEEPSEEK_API_KEY: "test",
        // The primary caller may only spend twice today; DeepSeek's own
        // allowance is far larger.
        NEWS_SEARCH_DAILY_LIMIT: "2",
        DEEPSEEK_SEARCH_DAILY_LIMIT: "100",
        NEWS_SEARCH_STATE_FILE: join(directory, "news-search.json")
      },
      now: () => new Date("2026-10-04T12:30:00+08:00"),
      topics: [
        {
          ...newsTopic("technology", []),
          sourcePolicy: "news" as const,
          queries: [
            {
              ...newsQuery("one", "OpenAI 正式发布", ["正式发布"], ["OpenAI"]),
              deepseek: { queries: ["OpenAI 新模型", "OpenAI new model", "OpenAI model launch"] }
            }
          ]
        }
      ]
    };
    // Noon: three keyword reservations already exceed the primary's cap of 2.
    const noon = await Effect.runPromise(
      generateRivusNewsBrief({ edition: "noon", occurrence: "2026-10-04T12:30:00+08:00" }, options)
    );
    expect(noon.audit.queries[0]).toMatchObject({ status: "ok" });
    expect(noon.audit.queries[0]!.mergedSources?.[0]).toMatchObject({
      source: "grok",
      status: "ok"
    });
    // Evening, same day and state files: the Grok leg must really run on its
    // last allowed slot, not fail with local_budget_exhausted.
    const evening = await Effect.runPromise(
      generateRivusNewsBrief({ edition: "evening", occurrence: "2026-10-04T19:00:00+08:00" }, options)
    );
    expect(grok).toHaveBeenCalledTimes(2);
    expect(evening.audit.queries[0]).toMatchObject({ status: "ok" });
    expect(evening.audit.queries[0]!.mergedSources?.[0]).toMatchObject({
      source: "grok",
      status: "ok",
      fetched: 0,
      contributed: 0
    });
    const primary = JSON.parse(await readFile(join(directory, "news-search.json"), "utf8")) as {
      daily: Record<string, number>;
    };
    const deepSeek = JSON.parse(await readFile(join(directory, "deepseek-search.json"), "utf8")) as {
      daily: Record<string, number>;
    };
    expect(primary.daily).toEqual({ "2026-10-04": 2 });
    expect(deepSeek.daily).toEqual({ "2026-10-04": 6 });
  } finally {
    grok.mockRestore();
    vi.unstubAllGlobals();
    await rm(directory, { recursive: true, force: true });
  }
});
