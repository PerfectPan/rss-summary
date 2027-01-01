import { describe, expect, it, vi } from "vite-plus/test";

import { generateDailyAiDigest } from "./flow.js";
import type { IndustryBriefDocument } from "../shared/industry.js";
import type { XAccountPosts } from "../../../acquisition/index.js";
import { requestUrl } from "../../../../tests/support/request-url.js";

const occurrence = "2026-08-11T01:00:00.000Z";
const withoutModels = { DAILY_AI_HF_MODELS: "0" };
/** One in-window official item, served for the DeepMind Research feed. */
const OFFICIAL_RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>DeepMind Research</title>
    <item>
      <title>OpenAI 发布 Codex 2.0</title>
      <link>https://openai.com/codex-2</link>
      <guid>https://openai.com/codex-2</guid>
      <pubDate>Mon, 10 Aug 2026 02:00:00 GMT</pubDate>
      <description>更可靠的工具调用</description>
    </item>
  </channel>
</rss>
`;
const emptyAccounts = async (): Promise<XAccountPosts> => ({ posts: [], audit: [] });
function post(id: string, publishedAt: string): XAccountPosts["posts"][number] {
  return {
    id,
    author: "claudedevs",
    publishedAt,
    title: `Claude ${id}`,
    summary: "作者分享工具使用经验",
    url: `https://x.com/claudedevs/status/${id}`
  };
}

function officialDocument(): IndustryBriefDocument {
  return {
    generatedAt: "2026-08-11T01:00:00Z",
    candidates: [
      {
        repo: "rss:openai",
        source: "rss" as const,
        category: "release" as const,
        score: 80,
        actors: ["OpenAI"],
        eventTypes: ["release"],
        reasons: [],
        events: [
          {
            id: "rss-1",
            type: "release" as const,
            source: "rss" as const,
            actor: "OpenAI",
            repo: "rss:openai",
            createdAt: "2026-08-10T02:00:00Z",
            title: "OpenAI 发布 Codex 2.0",
            summary: "更可靠的工具调用",
            htmlUrl: "https://openai.com/codex-2",
            sourceName: "OpenAI"
          }
        ],
        label: "OpenAI 发布 Codex 2.0",
        url: "https://openai.com/codex-2",
        description: "更可靠的工具调用"
      }
    ]
  };
}

describe("Daily AI subscriptions", () => {
  it("can render catalog evidence alone when both X and official feeds are empty", async () => {
    const record = {
      id: "example-lab/Model",
      createdAt: "2026-08-10T04:00:00Z",
      lastModified: "2026-08-10T05:00:00Z",
      private: false,
      gated: false,
      disabled: false
    };
    vi.stubGlobal("fetch", async () => Response.json([record]));
    try {
      const result = await generateDailyAiDigest(
        { occurrence },
        {
          env: { DAILY_AI_X_HANDLES: "" },
          industry: async () => ({ generatedAt: occurrence, candidates: [] }),
          draft: [
            {
              category: "开发生态",
              headline: "Example Lab 在 Hugging Face 新建模型仓库",
              refs: ["hf:example-lab/Model"]
            }
          ]
        }
      );
      expect(result.sourceAudit.huggingFace).toMatchObject({ status: "ok", acceptedCount: 1 });
      expect(result.deliveryReceipt.evidenceIds).toEqual(["hf:example-lab/Model"]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("keeps first-party evidence when the model catalog fails without using X search", async () => {
    const request = vi.fn<typeof fetch>(async () => new Response(null, { status: 429 }));
    vi.stubGlobal("fetch", request);
    try {
      const result = await generateDailyAiDigest(
        { occurrence },
        { env: { DAILY_AI_X_HANDLES: "" }, industry: async () => officialDocument() }
      );
      expect(request).toHaveBeenCalledOnce();
      expect(result.sourceAudit.huggingFace).toMatchObject({ status: "failed", error: "HTTP 429" });
      expect(result.warnings).toEqual(["Hugging Face 模型列表暂不可用"]);
      expect(result.evidence.map(({ id }) => id)).toEqual(["official:rss-1"]);
      expect(result.sourceAudit.xAccounts).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("excludes paper sources before fetching while retaining official research sources", async () => {
    const sources = [
      { name: "arXiv AI", url: "https://rss.arxiv.org/rss/cs.AI", tags: [] },
      { name: "arXiv CL", url: "https://arxiv.org/rss/cs.CL", tags: [] },
      { name: "Paper mirror", url: "https://example.com/papers", tags: ["Papers", "Academic"] },
      {
        name: "DeepMind Research",
        url: "https://deepmind.google/blog/rss.xml",
        tags: ["Research"]
      },
      {
        type: "page",
        name: "Anthropic Research",
        url: "https://www.anthropic.com/research",
        pathPrefixes: ["/research/"],
        tags: ["Research"]
      }
    ];
    const requested: string[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL): Promise<Response> => {
      const url = requestUrl(input);
      requested.push(url);
      if (url === "https://deepmind.google/blog/rss.xml") {
        return new Response(OFFICIAL_RSS, {
          status: 200,
          headers: { "content-type": "application/rss+xml" }
        });
      }
      return new Response("nope", { status: 404 });
    });
    try {
      const result = await generateDailyAiDigest(
        { occurrence },
        {
          xAccounts: emptyAccounts,
          env: {
            ...withoutModels,
            INDUSTRY_SOURCES: JSON.stringify(sources),
            RSS_FEEDS: "[]",
            INDUSTRY_STATE_FILE: "/nonexistent/daily-ai-paper-filter-test.json"
          }
        }
      );
      expect(requested.filter((url) => url === "https://deepmind.google/blog/rss.xml")).toHaveLength(1);
      expect(requested.filter((url) => url === "https://www.anthropic.com/research")).toHaveLength(1);
      expect(result.sourceAudit.industry?.sources.map(({ name }) => name)).toEqual([
        "DeepMind Research",
        "Anthropic Research"
      ]);
      expect(sources).toHaveLength(5);
      expect(result.evidence).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("uses one rolling window for official sources and the default Daily AI X accounts", async () => {
    const xAccounts = vi.fn<() => Promise<XAccountPosts>>(emptyAccounts);
    const industry = vi.fn<() => Promise<IndustryBriefDocument>>(async () => officialDocument());
    const env = { ...withoutModels, FEED_TIMEZONE_OFFSET: "+08:00" };
    const result = await generateDailyAiDigest({ occurrence }, { env, xAccounts, industry });
    const window = { since: "2026-08-10T01:00:00.000Z", until: occurrence };
    expect(xAccounts).toHaveBeenCalledExactlyOnceWith(
      {
        ...window,
        handles: [
          "ClaudeDevs",
          "OpenAIDevs",
          "thsottiaux",
          "bcherny",
          "Sam_McCandlish",
          "OfficialLoganK",
          "mitchellh",
          "Shijie_MiniMax",
          "SpaceXSI",
          "elonmusk"
        ]
      },
      { env, now: undefined }
    );
    expect(industry).toHaveBeenCalledExactlyOnceWith(window, env);
    expect(result.windowLabel).toBe("2026-08-10 09:00–2026-08-11 09:00 +08:00");
    expect(result.sourceAudit).toEqual({ xAccounts: [] });
  });

  it("never invokes broad news search, even with an invalid news mode and no search API keys", async () => {
    const fetchSpy = vi.fn<typeof fetch>(() => Promise.reject(new Error("unexpected network call")));
    vi.stubGlobal("fetch", fetchSpy);
    try {
      const result = await generateDailyAiDigest(
        { occurrence },
        {
          env: {
            ...withoutModels,
            DAILY_AI_X_HANDLES: "",
            NEWS_SEARCH_MODE: "invalid",
            DAILY_AI_NEWS_MAX_QUERIES: "32"
          },
          industry: async () => officialDocument()
        }
      );
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(result.evidence).toHaveLength(1);
      expect(result.sourceAudit.xAccounts).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("passes configured accounts without imposing a newsworthiness filter", async () => {
    const xAccounts = vi.fn<(_value: { handles: string[] }) => Promise<XAccountPosts>>(
      async (_value: { handles: string[] }): Promise<XAccountPosts> => ({
        posts: [post("experience", "2026-08-10T03:00:00Z")],
        audit: []
      })
    );
    const result = await generateDailyAiDigest(
      { occurrence },
      {
        env: { ...withoutModels, DAILY_AI_X_HANDLES: " ClaudeDevs, @Jason_Young1231 " },
        xAccounts,
        industry: async () => officialDocument()
      }
    );
    expect(xAccounts.mock.calls[0]?.[0]).toMatchObject({
      handles: ["ClaudeDevs", "@Jason_Young1231"]
    });
    expect(result.evidence).toHaveLength(2);
    expect(result.evidence.find(({ id }) => id === "x:experience")).toMatchObject({
      tier: "unverified",
      sourceName: "@claudedevs · X（Grok 整理）"
    });
    expect(result.items).toEqual([]);
    expect(result.deliveryReceipt.evidenceIds).toEqual([]);
  });

  it("filters both sources to the exact half-open window", async () => {
    const result = await generateDailyAiDigest(
      { occurrence },
      {
        env: withoutModels,
        industry: async () => officialDocument(),
        xAccounts: async () => ({
          posts: [
            post("before", "2026-08-10T00:59:59.999Z"),
            post("start", "2026-08-10T01:00:00.000Z"),
            post("end", occurrence)
          ],
          audit: []
        })
      }
    );
    expect(result.evidence.map(({ id }) => id)).toEqual(["x:start", "official:rss-1"]);
  });

  it("retains account failure audit and continues with official evidence without filler", async () => {
    const audit: XAccountPosts["audit"] = [
      { handle: "claudedevs", status: "failed", acceptedCount: 0, errorCode: "grok_cli_failed" }
    ];
    const result = await generateDailyAiDigest(
      { occurrence },
      {
        env: withoutModels,
        industry: async () => officialDocument(),
        xAccounts: async () => ({ posts: [], audit })
      }
    );
    expect(result.evidence.map(({ id }) => id)).toEqual(["official:rss-1"]);
    expect(result.sourceAudit.xAccounts).toEqual(audit);
    expect(result.warnings).toEqual([]);
  });

  it("keeps X evidence when official sources return no candidates", async () => {
    const result = await generateDailyAiDigest(
      { occurrence },
      {
        env: withoutModels,
        industry: async () => ({ generatedAt: occurrence, candidates: [] }),
        xAccounts: async () => ({ posts: [post("only", "2026-08-10T03:00:00Z")], audit: [] })
      }
    );
    expect(result.evidence.map(({ id }) => id)).toEqual(["x:only"]);
  });

  it("fails when all sources lack usable evidence", async () => {
    await expect(
      generateDailyAiDigest(
        { occurrence },
        {
          env: withoutModels,
          industry: async () => ({ generatedAt: occurrence, candidates: [] }),
          xAccounts: emptyAccounts
        }
      )
    ).rejects.toThrow("no usable evidence");
  });

  it("does not hide configuration errors as a source outage", async () => {
    await expect(
      generateDailyAiDigest(
        { occurrence },
        {
          env: { ...withoutModels, DAILY_AI_X_HANDLES: "invalid/query" },
          industry: async () => officialDocument()
        }
      )
    ).rejects.toThrow(/Expected/);
  });

  it("retains official source failure diagnostics", async () => {
    const result = await generateDailyAiDigest(
      { occurrence },
      {
        env: withoutModels,
        xAccounts: emptyAccounts,
        industry: async () => ({
          ...officialDocument(),
          audit: {
            version: 2,
            runId: "test",
            product: "frontier",
            generatedAt: occurrence,
            sources: [
              {
                id: "xai",
                kind: "web-page",
                name: "xAI News",
                status: "failed",
                itemCount: 0,
                error: "HTTP 403"
              },
              {
                id: "anthropic-news",
                kind: "web-page",
                name: "Anthropic News",
                status: "failed",
                itemCount: 0,
                error: "Web page Anthropic News returned no dated links matching its path prefixes"
              }
            ],
            counts: { fetched: 1, inWindow: 1, ranked: 1, selected: 1, researchPending: 0 },
            candidates: []
          }
        })
      }
    );
    expect(result.warnings).toEqual(["部分官方来源暂不可用：xAI News、Anthropic News"]);
    expect(result.sourceAudit.industry?.sources[0]?.error).toBe("HTTP 403");
  });
});
