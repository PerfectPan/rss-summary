import { join } from "node:path";

import { describe, expect, it } from "vite-plus/test";

import { buildNewsRequests, deepSeekStateFile, resolveNewsSearchConfig } from "./search.js";
import type { NewsTopic } from "./output.js";

const sampleTopic: NewsTopic = {
  id: "tools",
  label: "Tools",
  icon: "T",
  enabled: true,
  maxItems: 2,
  sourcePolicy: "news",
  queries: [
    {
      id: "ts",
      text: "TypeScript release",
      intent: "developer-change",
      glm: {
        query: "ts release",
        domains: ["devblogs.microsoft.com"],
        sourceQueries: { "devblogs.microsoft.com": "TypeScript devblog" }
      },
      subjectAny: ["TypeScript"],
      eventAny: ["release"],
      excludedAny: []
    }
  ]
};

describe("app/products/news/search", () => {
  it("validates search mode, fallback, supplement, and query caps", () => {
    expect(resolveNewsSearchConfig({}, undefined)).toEqual({
      count: 10,
      fallbackName: undefined,
      maxQueries: 1,
      mode: "grok",
      supplementName: undefined
    });
    expect(resolveNewsSearchConfig({ NEWS_SEARCH_MODE: "doubao" }, 6)).toEqual({
      count: 10,
      fallbackName: undefined,
      maxQueries: 6,
      mode: "doubao",
      supplementName: undefined
    });
    expect(() => resolveNewsSearchConfig({ NEWS_SEARCH_MODE: "web" }, undefined)).toThrow(
      "NEWS_SEARCH_MODE must be doubao, hybrid, combined or grok."
    );
    expect(() =>
      resolveNewsSearchConfig({ NEWS_SEARCH_FALLBACK: "deepseek", NEWS_SEARCH_SUPPLEMENT: "deepseek" }, undefined)
    ).toThrow("NEWS_SEARCH_SUPPLEMENT and NEWS_SEARCH_FALLBACK cannot be set together");
  });

  it("derives the DeepSeek state file beside the primary ledger unless overridden", () => {
    expect(deepSeekStateFile({ DEEPSEEK_SEARCH_STATE_FILE: " /tmp/custom.json " })).toBe("/tmp/custom.json");
    expect(deepSeekStateFile({ NEWS_SEARCH_STATE_FILE: "/var/data/primary.json" })).toBe(
      join("/var/data", "deepseek-search.json")
    );
  });

  it("builds grok window requests and rewrites non-grok queries with sourceQueries", () => {
    const window = {
      day: "2026-10-18",
      since: Date.parse("2026-10-17T16:00:00.000Z"),
      until: Date.parse("2026-10-18T04:00:00.000Z"),
      label: "00:00–12:00",
      timezoneOffset: "+08:00"
    };
    const [grok] = buildNewsRequests([sampleTopic], {
      count: 5,
      mode: "grok",
      rotation: 0,
      timezoneOffset: "+08:00",
      window
    });
    expect(grok?.input.query).toBe("TypeScript release");
    expect(grok?.input.window).toEqual({
      since: "2026-10-17T16:00:00.000Z",
      until: "2026-10-18T04:00:00.000Z"
    });

    const [doubao] = buildNewsRequests([sampleTopic], {
      count: 5,
      mode: "doubao",
      rotation: 0,
      timezoneOffset: "+08:00",
      window
    });
    expect(doubao?.input.query).toBe("TypeScript devblog");
    expect(doubao?.input.window).toBeUndefined();
  });
});
