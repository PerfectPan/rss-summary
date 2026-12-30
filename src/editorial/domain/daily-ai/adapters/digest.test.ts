import { describe, expect, it } from "vite-plus/test";

import { DailyAiDraftValidationError } from "../errors/daily-ai-draft.js";
import type { DailyAiEvidence } from "../value-objects/daily-ai.js";
import { buildDailyAiDigest } from "./digest.js";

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

describe("buildDailyAiDigest adapter", () => {
  it("decodes unknown drafts before delegating to the pure digest builder", () => {
    expect(buildDailyAiDigest([evidence]).items).toEqual([]);
    expect(() => buildDailyAiDigest([evidence], { draft: "bad" })).toThrow(DailyAiDraftValidationError);
  });
});
