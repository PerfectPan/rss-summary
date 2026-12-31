import { describe, expect, it } from "vite-plus/test";

import { buildDailyAiDigest, type DailyAiEvidence } from "../../../index.js";
import { DailyAiDraftValidationError } from "../errors/draft-validation-error.js";
import { isDailyAiPaperSource, isWithinDailyAiWindow, resolveDailyAiWindow, xPostEvidence } from "./daily-ai.js";

const evidence = (overrides: Partial<DailyAiEvidence> = {}): DailyAiEvidence => ({
  id: "source-1",
  title: "Path to Astra",
  url: "https://openai.com/index/path-to-astra",
  publishedAt: "2026-09-01T13:00:00.000Z",
  excerpt: "OpenAI says Astra meets the Critical cybersecurity capability threshold.",
  tier: "official",
  sourceName: "OpenAI",
  topicId: "developer-tools",
  ...overrides
});

describe("Daily AI editorial domain", () => {
  it("fails generation instead of rendering no-news when every draft item is invalid", () => {
    expect(() =>
      buildDailyAiDigest([evidence()], {
        draft: [{ category: "unknown", headline: "Astra", refs: ["missing"] }]
      })
    ).toThrow(DailyAiDraftValidationError);
  });

  it("resolves rolling 24-hour windows and formats labels at the configured offset", () => {
    const until = Date.parse("2026-08-11T01:10:00.000Z");
    const resolved = resolveDailyAiWindow(until, "+08:00");
    expect(resolved).toEqual({
      day: "2026-08-11",
      since: Date.parse("2026-08-10T01:10:00.000Z"),
      until,
      window: {
        since: "2026-08-10T01:10:00.000Z",
        until: "2026-08-11T01:10:00.000Z"
      },
      windowLabel: "2026-08-10 09:10–2026-08-11 09:10 +08:00"
    });
    expect(() => resolveDailyAiWindow(Number.NaN, "+08:00")).toThrow("occurrence must be a valid date-time.");
  });

  it("checks half-open window membership and rejects invalid timestamps", () => {
    const since = Date.parse("2026-08-10T01:00:00.000Z");
    const until = Date.parse("2026-08-11T01:00:00.000Z");
    expect(isWithinDailyAiWindow(Date.parse("2026-08-10T01:00:00.000Z"), since, until)).toBe(true);
    expect(isWithinDailyAiWindow(Date.parse("2026-08-10T00:59:59.999Z"), since, until)).toBe(false);
    expect(isWithinDailyAiWindow(Date.parse("2026-08-11T01:00:00.000Z"), since, until)).toBe(false);
    expect(isWithinDailyAiWindow(Number.NaN, since, until)).toBe(false);
  });

  it("maps X posts into unverified evidence with cleaned titles and Grok attribution", () => {
    expect(
      xPostEvidence([
        {
          id: "123",
          author: "claudedevs",
          title: "  Claude   Update。 ",
          url: "https://x.com/claudedevs/status/123",
          publishedAt: "2026-08-10T02:00:00.000Z",
          summary: "Summary text"
        }
      ])
    ).toEqual([
      {
        id: "x:123",
        title: "Claude Update",
        url: "https://x.com/claudedevs/status/123",
        publishedAt: "2026-08-10T02:00:00.000Z",
        excerpt: "Summary text",
        tier: "unverified",
        sourceName: "@claudedevs · X（Grok 整理）"
      }
    ]);
  });

  it("identifies paper sources by arXiv host or paper/academic tag", () => {
    expect(isDailyAiPaperSource({ url: "https://arxiv.org/list", tags: [] })).toBe(true);
    expect(isDailyAiPaperSource({ url: "https://export.arxiv.org/rss", tags: [] })).toBe(true);
    // The URL parser lowercases hostnames, so an uppercase host matches without an extra toLowerCase.
    expect(isDailyAiPaperSource({ url: "https://ARXIV.org/list", tags: [] })).toBe(true);
    expect(isDailyAiPaperSource({ url: "https://example.com/feed", tags: ["papers"] })).toBe(true);
    expect(isDailyAiPaperSource({ url: "https://example.com/feed", tags: ["Academic"] })).toBe(true);
    expect(isDailyAiPaperSource({ url: "https://example.com/feed", tags: ["releases"] })).toBe(false);
    expect(() => isDailyAiPaperSource({ url: "not a url", tags: [] })).toThrow(TypeError);
  });
});
