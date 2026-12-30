import { describe, expect, it } from "vite-plus/test";

import type { NewsEvidence } from "../value-objects/news.js";
import { decodeNewsDraft, validateNewsEditorialDraft } from "./editorial-draft.js";

const topics = [{ id: "ai-model-releases", maxItems: 2, enabled: true }];
const evidence: NewsEvidence[] = [
  {
    id: "ev-1",
    title: "OpenAI releases new model",
    url: "https://openai.com/news/model",
    publishTime: "2026-12-23T02:00:00Z",
    summary: "OpenAI announced a new reasoning model.",
    siteName: "OpenAI",
    suggestedSourceName: "OpenAI 官方",
    topicIds: ["ai-model-releases"],
    score: 30,
    authorityTier: "official"
  }
];

describe("news editorial draft adapter", () => {
  it("decodes non-array and non-object inputs into invalid markers", () => {
    expect(decodeNewsDraft("bad")).toEqual({ kind: "invalid" });
    expect(decodeNewsDraft([null, 1])).toEqual({
      kind: "array",
      entries: [{ kind: "invalid" }, { kind: "invalid" }]
    });
    expect(validateNewsEditorialDraft("bad", evidence, topics).issues).toEqual([
      { index: -1, refs: [], reason: "invalid-draft", message: "editorial output must be an array" }
    ]);
  });

  it("drops non-string refs and keeps valid entries", () => {
    const result = validateNewsEditorialDraft(
      [
        {
          topicId: "ai-model-releases",
          headline: "OpenAI 发布全新推理模型并开放接口",
          summary: "新模型降低调用延迟，面向开发者开放标准接口服务。",
          sourceName: "OpenAI 官方",
          refs: ["ev-1", 42, "  "]
        }
      ],
      evidence,
      topics
    );
    expect(result.issues).toEqual([]);
    expect(result.items[0]?.refs).toEqual(["ev-1"]);
  });
});
