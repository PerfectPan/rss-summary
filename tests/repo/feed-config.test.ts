import { existsSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vite-plus/test";

import { parseFeedSubscriptions, parseIndustrySources } from "../../src/acquisition/index.js";

describe("repository feed configuration", () => {
  it("tracks one shared feeds.json file", () => {
    expect(existsSync(new URL("../../feeds.json", import.meta.url))).toBe(true);
    expect(existsSync(new URL("../../feeds.example.json", import.meta.url))).toBe(false);
    expect(readFileSync(new URL("../../.gitignore", import.meta.url), "utf8")).not.toMatch(/^feeds\.json$/mu);
  });

  it("keeps the shared feed list parseable and deduplicated", () => {
    const feeds = parseFeedSubscriptions(readFileSync(new URL("../../feeds.json", import.meta.url), "utf8"));
    const urls = feeds.map((feed) => feed.url);

    expect(feeds.length).toBeGreaterThan(0);
    expect(new Set(urls).size).toBe(urls.length);
    for (const feed of feeds) {
      expect(feed.name).not.toHaveLength(0);
      expect(feed.url).toMatch(/^https?:\/\//u);
    }
  });

  it("documents that feed additions and removals go through pull requests", () => {
    const skill = readFileSync(new URL("../../skills/rss-feed-management/SKILL.md", import.meta.url), "utf8");

    expect(skill).toContain("Feed additions and removals both go through pull requests.");
  });

  it("keeps first-party industry sources parseable and deduplicated", () => {
    const sources = parseIndustrySources(readFileSync(new URL("../../industry-feeds.json", import.meta.url), "utf8"));
    const urls = sources.map((source) => source.url);

    expect(sources.length).toBeGreaterThan(0);
    expect(new Set(urls).size).toBe(urls.length);
    expect(sources.some((source) => "type" in source)).toBe(true);
    expect(sources.find((source) => source.url === "https://www.anthropic.com/engineering")).toMatchObject({
      type: "page",
      pathPrefixes: expect.arrayContaining(["/research/"])
    });
    expect(
      sources.find((source) => source.url === "https://openai.com/safety-alignment/misalignment-reports/")
    ).toMatchObject({
      type: "page",
      name: "OpenAI Misalignment Reports",
      pathPrefixes: ["/safety-alignment/misalignment-reports/"]
    });
    expect(sources.find((source) => source.url === "https://antigravity.google/docs/changelog/")).toMatchObject({
      type: "page",
      name: "Antigravity Changelog",
      pathPrefixes: ["/releases"]
    });
    expect(sources.find((source) => source.url === "https://claude.dev/rss.xml")).toMatchObject({
      name: "claude.dev Blog"
    });
    expect(sources.find((source) => source.url === "https://research.meta.ai/")).toMatchObject({
      type: "page",
      name: "Meta AI Research",
      pathPrefixes: ["/blog/"]
    });
    expect(sources.find((source) => source.url === "https://www.zyphra.com/research/rss.xml")).toMatchObject({
      name: "Zyphra Research"
    });
    expect(sources.find((source) => source.url === "https://devin.ai/rss.xml")).toMatchObject({
      name: "Devin Blog"
    });
    expect(sources.find((source) => source.url === "https://alignment.anthropic.com/reports/")).toMatchObject({
      type: "page",
      name: "Anthropic Alignment",
      pathPrefixes: ["/reports/"]
    });
    expect(sources.find((source) => source.url === "https://www.kimi.ai/blog")).toMatchObject({
      type: "page",
      name: "Kimi Blog",
      pathPrefixes: ["/blog/"]
    });
    expect(sources.find((source) => source.url === "https://www.minimax.io/blog")).toMatchObject({
      type: "page",
      name: "MiniMax Blog",
      pathPrefixes: ["/blog/"]
    });
    expect(sources.find((source) => source.url === "https://www.deepseek.com/news/")).toMatchObject({
      type: "page",
      name: "DeepSeek News",
      pathPrefixes: ["/news/"]
    });
    expect(sources.find((source) => source.url === "https://api-docs.deepseek.com/updates/")).toMatchObject({
      type: "page",
      name: "DeepSeek API Updates",
      pathPrefixes: ["/updates", "/news/"]
    });
    expect(sources.find((source) => source.url === "https://docs.z.ai/release-notes/new-released")).toMatchObject({
      type: "page",
      name: "Z.AI Release Notes",
      pathPrefixes: ["/guides/"]
    });
    expect(sources.find((source) => source.url === "https://ernie.baidu.com/research/")).toMatchObject({
      type: "page",
      name: "Baidu ERNIE Research",
      pathPrefixes: ["/research/posts/", "/release/"]
    });
    const personalFeeds = parseFeedSubscriptions(readFileSync(new URL("../../feeds.json", import.meta.url), "utf8"));
    expect(personalFeeds.some((feed) => feed.url === "https://claude.dev/rss.xml")).toBe(true);
  });
});
