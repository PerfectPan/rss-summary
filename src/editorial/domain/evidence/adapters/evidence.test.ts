import { describe, expect, it } from "vite-plus/test";

import { SubscriptionDraftValidationError } from "../errors/subscription-draft.js";
import type { EvidenceDocument, EvidenceIdentity } from "../value-objects/evidence.js";
import { assembleSubscriptionEditorial } from "./evidence.js";

const identity: EvidenceIdentity = {
  identify: (candidate) => candidate.url ?? candidate.repo,
  fallbackUrl: (candidate) => candidate.url ?? "https://example.com"
};

const document: EvidenceDocument = {
  candidates: [
    {
      repo: "example:article",
      source: "rss",
      category: "article",
      score: 40,
      actors: ["Example"],
      eventTypes: ["article"],
      reasons: [],
      events: [
        {
          id: "a1",
          type: "article",
          source: "rss",
          actor: "Example",
          repo: "example:article",
          createdAt: "2026-08-15T11:00:00Z",
          title: "Post",
          summary: "A post about runtime updates.",
          htmlUrl: "https://example.com/post"
        }
      ],
      label: "Post",
      url: "https://example.com/post",
      description: "A post about runtime updates."
    }
  ]
};

describe("assembleSubscriptionEditorial adapter", () => {
  it("reports missing summary issues for invalid draft shapes and accepts valid drafts", () => {
    expect(() => assembleSubscriptionEditorial(document, identity, "not-array")).toThrow(
      SubscriptionDraftValidationError
    );
    const result = assembleSubscriptionEditorial(document, identity, [
      { ref: "https://example.com/post", summary: "这是一篇关于运行时更新的简短摘要。" }
    ]);
    expect(result.summaries.get("https://example.com/post")).toBe("这是一篇关于运行时更新的简短摘要。");
  });
});
