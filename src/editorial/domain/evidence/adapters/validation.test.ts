import { describe, expect, it } from "vite-plus/test";

import type { EvidenceDocument, EvidenceIdentity, SubscriptionEvidence } from "../services/evidence.js";
import { SubscriptionDraftValidationError } from "../services/validation.js";
import {
  assembleSubscriptionEditorial,
  decodeSubscriptionEditorialDraft,
  decodeSubscriptionResearch,
  decodeSubscriptionSelectionDraft,
  validateSubscriptionEditorialDraft,
  validateSubscriptionResearch,
  validateSubscriptionSelectionDraft
} from "./validation.js";

const evidence: SubscriptionEvidence[] = [
  {
    facts: [],
    id: "publication:https://example.com/post",
    kind: "article",
    rawText: "A post about runtime updates.",
    sourceName: "Example",
    summaryPolicy: "required",
    title: "Post",
    url: "https://example.com/post"
  }
];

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

describe("subscription evidence validation adapters", () => {
  it("distinguishes absent, invalid, and array inputs", () => {
    expect(decodeSubscriptionEditorialDraft(undefined)).toEqual({ kind: "absent" });
    expect(decodeSubscriptionEditorialDraft("bad")).toEqual({ kind: "invalid" });
    expect(decodeSubscriptionResearch(undefined)).toEqual({ kind: "absent" });
    expect(decodeSubscriptionResearch("bad")).toEqual({ kind: "invalid" });
    expect(decodeSubscriptionSelectionDraft("bad")).toEqual({ kind: "invalid" });

    expect(() => validateSubscriptionEditorialDraft("bad", evidence)).toThrow("editorial output must be an array");
    expect(() => validateSubscriptionEditorialDraft([null], evidence)).toThrow("editorial item must be an object");
    expect(validateSubscriptionResearch(undefined, evidence)).toEqual([]);
    expect(() => validateSubscriptionResearch("bad", evidence)).toThrow("research output must be an array");
    expect(() => validateSubscriptionResearch([null], evidence)).toThrow("research item must be an object");
    expect(() => validateSubscriptionSelectionDraft("bad", evidence)).toThrow("selection output must be an array");
    expect(() => validateSubscriptionSelectionDraft([null], evidence)).toThrow("selection item must be an object");
  });

  it("drops non-string and non-boolean fields so policy errors stay authoritative", () => {
    const ref = evidence[0]!.id;
    expect(() => validateSubscriptionEditorialDraft([{ ref, summary: 123 }], evidence)).toThrow(
      "summary must be a string"
    );
    expect(() =>
      validateSubscriptionSelectionDraft([{ ref, selected: "yes", reason: "valid reason" }], evidence)
    ).toThrow(`selection must specify selected: ${ref}`);
    expect(() => validateSubscriptionSelectionDraft([{ ref, selected: true, reason: 123 }], evidence)).toThrow(
      "selection reason must be a string"
    );
  });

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
