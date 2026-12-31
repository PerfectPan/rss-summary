import { describe, expect, it } from "vite-plus/test";

import { NewsDraftValidationError, projectNewsEvidencePool, resolveNewsEditionWindow, type NewsStory } from "./news.js";

function story(overrides: Partial<NewsStory> = {}): NewsStory {
  return {
    id: "story-1",
    title: "OpenAI releases model",
    canonicalUrl: "https://openai.com/news/model",
    summary: "Summary.",
    siteName: "OpenAI",
    publishTime: "2026-07-29T09:00:00+08:00",
    rankScore: 0.9,
    authInfoLevel: 1,
    topicIds: ["ai-model-releases"],
    topicLabels: ["AI"],
    queryIds: ["q1"],
    queries: ["query"],
    queryHits: 1,
    scoreBreakdown: { rank: 16, authority: 12, freshness: 6, crossQuery: 0 },
    score: 34,
    ...overrides
  };
}

describe("NewsDraftValidationError", () => {
  it("exposes the stable validation code and preserves all issues", () => {
    const issues = [
      {
        index: 0,
        refs: ["ev-1"],
        reason: "non-chinese-text" as const,
        message: "headline must be written in Simplified Chinese"
      }
    ];
    const error = new NewsDraftValidationError(issues);

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("NewsDraftValidationError");
    expect(error.code).toBe("NEWS_DRAFT_VALIDATION_FAILED");
    expect(error.message).toContain("at least one valid item");
    expect(error.issues).toEqual(issues);
  });
});

describe("resolveNewsEditionWindow", () => {
  it("resolves non-overlapping noon and evening windows and rejects invalid or early occurrences", () => {
    expect(resolveNewsEditionWindow("2026-07-29T04:30:00.000Z", "+08:00", "noon")).toEqual({
      day: "2026-07-29",
      since: Date.parse("2026-07-29T00:00:00+08:00"),
      until: Date.parse("2026-07-29T12:30:00+08:00"),
      label: "00:00–12:30",
      timezoneOffset: "+08:00"
    });
    expect(resolveNewsEditionWindow("2026-07-29T11:00:00.000Z", "+08:00", "evening")).toEqual({
      day: "2026-07-29",
      since: Date.parse("2026-07-29T12:30:00+08:00"),
      until: Date.parse("2026-07-29T19:00:00+08:00"),
      label: "12:30–19:00",
      timezoneOffset: "+08:00"
    });
    expect(() => resolveNewsEditionWindow("not-a-date", "+08:00", "noon")).toThrow(
      "occurrence must be a valid date-time."
    );
    expect(() => resolveNewsEditionWindow("2026-07-29T04:00:00.000Z", "+08:00", "evening")).toThrow(
      "evening news occurrence is earlier than its delivery window."
    );
  });
});

describe("projectNewsEvidencePool", () => {
  it("caps evidence at 24 items, deduplicates colliding ids, and maps authority tiers", () => {
    const candidates = [
      story({ id: "dup", authInfoLevel: 1 }),
      story({ id: "dup", authInfoLevel: 2, siteName: "Example", canonicalUrl: "https://example.com/2" }),
      story({ id: "tier-3", authInfoLevel: 3, siteName: "Blog", canonicalUrl: "https://blog.example.com/3" }),
      ...Array.from({ length: 25 }, (_, index) =>
        story({
          id: `extra-${index}`,
          canonicalUrl: `https://example.com/extra-${index}`,
          siteName: "Example"
        })
      )
    ];

    const pool = projectNewsEvidencePool(candidates);
    expect(pool.evidence).toHaveLength(24);
    expect(
      pool.evidence.slice(0, 3).map(({ id, authorityTier, suggestedSourceName }) => ({
        id,
        authorityTier,
        suggestedSourceName
      }))
    ).toEqual([
      { id: "dup", authorityTier: "official", suggestedSourceName: "OpenAI 官方" },
      { id: "dup#2", authorityTier: "authoritative", suggestedSourceName: "Example" },
      { id: "tier-3", authorityTier: "unrated", suggestedSourceName: "Blog" }
    ]);
    expect(pool.candidateById.get("dup#2")?.canonicalUrl).toBe("https://example.com/2");
  });
});
