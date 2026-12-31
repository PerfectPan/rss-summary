import { describe, expect, it } from "vite-plus/test";

import { DailyAiDraftValidationError } from "../errors/draft-validation-error.js";
import type { DailyAiEvidence } from "../value-objects/digest.js";
import { buildDailyAiDigest, decodeDailyAiDraft, validateEditorialDraft } from "./editorial-draft.js";

const evidence: DailyAiEvidence = {
  id: "source-1",
  title: "Path to Astra",
  url: "https://openai.com/index/path-to-astra",
  publishedAt: "2026-09-01T13:00:00.000Z",
  excerpt: "OpenAI says Astra meets the Critical cybersecurity capability threshold.",
  tier: "official",
  sourceName: "OpenAI",
  topicId: "developer-tools"
};

describe("daily-ai editorial draft adapter", () => {
  it("reports non-array drafts and non-object entries with historical reasons", () => {
    expect(decodeDailyAiDraft("not-array")).toEqual({ kind: "invalid" });
    expect(validateEditorialDraft("not-array", [evidence]).issues).toEqual([
      { index: -1, refs: [], reason: "invalid-draft", message: "editorial output must be an array" }
    ]);
    expect(validateEditorialDraft([null, 42], [evidence]).issues).toEqual([
      { index: 0, refs: [], reason: "invalid-item", message: "editorial item must be an object" },
      { index: 1, refs: [], reason: "invalid-item", message: "editorial item must be an object" }
    ]);
  });

  it("filters non-string refs and keeps valid items alongside invalid ones", () => {
    const result = validateEditorialDraft(
      [
        { category: "模型发布", headline: "OpenAI 公布 Astra", refs: ["source-1", 123], reason: 99 },
        { category: "模型发布", headline: "缺失", refs: ["missing"] }
      ],
      [evidence]
    );
    expect(result.items).toEqual([
      { category: "模型发布", headline: "OpenAI 公布 Astra", refs: ["source-1"], reason: undefined }
    ]);
    expect(result.issues).toEqual([
      { index: 1, refs: ["missing"], reason: "unknown-reference", message: "unknown reference" }
    ]);
  });

  it("decodes unknown drafts before delegating to the pure digest builder", () => {
    expect(buildDailyAiDigest([evidence]).items).toEqual([]);
    expect(() => buildDailyAiDigest([evidence], { draft: "bad" })).toThrow(DailyAiDraftValidationError);
  });
});
