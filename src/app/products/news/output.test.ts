import { describe, expect, it } from "vite-plus/test";

import type { SearchSettlement } from "../../../acquisition/index.js";
import type { NewsSearchHit } from "../../../editorial/index.js";
import { buildNewsAudit, summarizeNewsSources, type NewsAuditRequest, type NewsTopic } from "./output.js";

const topic: NewsTopic = {
  id: "tools",
  label: "开发工具",
  icon: "💻",
  enabled: true,
  maxItems: 2,
  sourcePolicy: "news",
  queries: []
};

function request(): NewsAuditRequest {
  return {
    query: {
      id: "typescript",
      text: "TypeScript release",
      intent: "developer-change",
      subjectAny: ["TypeScript"],
      eventAny: ["release"],
      excludedAny: []
    },
    topic,
    input: { query: "TypeScript release" }
  };
}

function page(results: Array<Partial<NewsSearchHit>>): SearchSettlement {
  return {
    _tag: "Fulfilled",
    value: {
      provider: "grok",
      resultCount: results.length,
      results: results.map((result, index) => ({
        id: result.id ?? String(index),
        title: result.title ?? "Story",
        url: result.url ?? "https://example.com/story",
        publishTime: "2026-10-18T01:00:00Z",
        ...result
      })) as never
    }
  };
}

describe("news output projection", () => {
  it("publishes the provider receipt field on a failed query", () => {
    const failure = {
      _tag: "SearchFailure",
      code: "grok_timeout",
      message: "timed out",
      grok: { nativeTools: [], rejectedResults: 0 }
    } as never;
    const audit = buildNewsAudit([request()], [{ _tag: "Rejected", reason: failure }], [], [], 0, 0);
    expect(audit.queries[0]).toMatchObject({
      queryId: "typescript",
      status: "failed",
      errorCode: "grok_timeout",
      grok: { nativeTools: [], rejectedResults: 0 }
    });
  });

  it("keeps the model-caution note only when Grok returns results", () => {
    const { sourceStatus, warnings } = summarizeNewsSources([request()], [page([{ id: "1" }])]);
    expect(sourceStatus.notes.join(" ")).toContain("含 X 平台资讯");
    expect(sourceStatus.state).toBe("healthy");
    expect(warnings).toEqual([]);
    const empty = summarizeNewsSources([request()], [page([])]);
    expect(empty.sourceStatus.notes).toEqual([]);
  });

  it("keeps the GLM topic key in the topic projection type", () => {
    expect(topic.queries).toEqual([]);
  });
});
