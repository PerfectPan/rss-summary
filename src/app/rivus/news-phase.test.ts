import { describe, expect, it, vi } from "vite-plus/test";

import type { CollectedRivusNewsBrief } from "../products/news/flow.js";
import { createRivusNewsExecutor } from "./news-phase.js";

function newsCollectedFixture(): CollectedRivusNewsBrief {
  const topics = [
    {
      id: "ai-model-releases",
      label: "AI 模型与 Agent 发布",
      icon: "🤖",
      enabled: true,
      sourcePolicy: "news" as const,
      maxItems: 2,
      queries: [
        {
          id: "frontier-model-release",
          text: "OpenAI 发布新模型",
          intent: "model-release" as const,
          subjectAny: ["OpenAI"],
          eventAny: ["发布"],
          excludedAny: []
        }
      ]
    }
  ];
  const candidate = {
    id: "news-1",
    title: "OpenAI releases new reasoning model",
    canonicalUrl: "https://openai.com/news/new-reasoning-model",
    summary: "OpenAI released a new model today.",
    siteName: "OpenAI",
    publishTime: "2026-12-23T02:00:00Z",
    rankScore: 0.9,
    authInfoLevel: 1,
    topicIds: ["ai-model-releases"],
    topicLabels: ["AI 模型与 Agent 发布"],
    queryIds: ["frontier-model-release"],
    queries: ["OpenAI 发布新模型"],
    queryHits: 1,
    scoreBreakdown: { rank: 16, authority: 12, freshness: 6, crossQuery: 0 },
    score: 34
  };
  return {
    result: {
      audit: {
        queries: [],
        counts: {
          fetched: 1,
          acceptedHits: 1,
          rejectedHits: 0,
          canonicalDuplicates: 0,
          deduplicatedStories: 1,
          selectedStories: 1,
          duplicateTitleStories: 0,
          topicQuotaFilteredStories: 0,
          briefCapFilteredStories: 0
        }
      },
      day: "2026-12-23",
      edition: "noon",
      generatedAt: "2026-12-23T04:30:00Z",
      itemCount: 1,
      warnings: [],
      windowLabel: "00:00–12:30",
      stories: [{ ...candidate, selectedTopicId: "ai-model-releases" }],
      topics
    },
    candidates: [candidate]
  };
}

describe("Rivus news Tool two-phase workflow", () => {
  it("delegates legacy calls without phase directly to generate", async () => {
    const legacyOutput = { ...newsCollectedFixture().result, markdown: "# 午间热点 · 2026-12-23\n" };
    const collect = vi.fn<() => Promise<CollectedRivusNewsBrief>>();
    const generate = vi.fn<() => Promise<typeof legacyOutput>>(async () => legacyOutput);
    const execute = createRivusNewsExecutor({ collect, generate });

    const result = await execute({ edition: "noon", occurrence: "2026-12-23T04:30:00Z" });
    expect(result).toBe(legacyOutput);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(collect).not.toHaveBeenCalled();
  });

  it("collects evidence with normalized source names, rejects non-Chinese drafts, and keeps cache for retry", async () => {
    const collect = vi.fn<() => Promise<CollectedRivusNewsBrief>>(async () => newsCollectedFixture());
    const execute = createRivusNewsExecutor({ collect });
    const request = { edition: "noon", occurrence: "2026-12-23T04:30:00Z" };

    const collected = await execute({ ...request, phase: "collect" });
    expect(collected).toMatchObject({
      phase: "collect",
      evidence: [
        expect.objectContaining({
          id: "news-1",
          suggestedSourceName: "OpenAI 官方",
          authorityTier: "official"
        })
      ],
      editorialContract: {
        outputShape: "Array<{topicId, headline, summary, sourceName, refs}>",
        maxItems: 8
      }
    });

    await expect(
      execute({
        ...request,
        phase: "render",
        draft: [
          {
            topicId: "ai-model-releases",
            headline: "OpenAI releases new reasoning model today",
            summary: "OpenAI released a new model today with lower latency.",
            sourceName: "OpenAI",
            refs: ["news-1"]
          }
        ]
      })
    ).rejects.toMatchObject({ code: "NEWS_DRAFT_VALIDATION_FAILED" });

    const rendered = await execute({
      ...request,
      phase: "render",
      draft: [
        {
          topicId: "ai-model-releases",
          headline: "OpenAI 发布新一代推理模型并开放接口",
          summary: "新模型面向开发者开放调用，进一步降低推理延迟。",
          sourceName: "OpenAI 官方",
          refs: ["news-1"]
        }
      ]
    });

    expect(collect).toHaveBeenCalledTimes(1);
    expect(rendered).toMatchObject({
      phase: "render",
      itemCount: 1,
      editorialIssues: [],
      stories: [
        expect.objectContaining({
          title: "OpenAI 发布新一代推理模型并开放接口",
          siteName: "OpenAI 官方",
          selectedTopicId: "ai-model-releases"
        })
      ]
    });
    expect("markdown" in rendered ? rendered.markdown : "").toContain("OpenAI 官方");
  });

  it("renders an empty draft cleanly with itemCount 0", async () => {
    const collect = vi.fn<() => Promise<CollectedRivusNewsBrief>>(async () => newsCollectedFixture());
    const execute = createRivusNewsExecutor({ collect });
    const request = { edition: "evening", occurrence: "2026-12-23T11:00:00Z" };

    await execute({ ...request, phase: "collect" });
    const rendered = await execute({ ...request, phase: "render", draft: [] });
    expect(rendered).toMatchObject({ phase: "render", itemCount: 0, editorialIssues: [] });
  });

  it("throws NEWS_DRAFT_VALIDATION_FAILED on missing or non-array draft and keeps cache", async () => {
    const collect = vi.fn<() => Promise<CollectedRivusNewsBrief>>(async () => newsCollectedFixture());
    const execute = createRivusNewsExecutor({ collect });
    const request = { edition: "noon", occurrence: "2026-12-23T04:30:00Z" };

    await execute({ ...request, phase: "collect" });
    for (const draft of [undefined, null, {}, "bad"]) {
      await expect(execute({ ...request, phase: "render", draft })).rejects.toMatchObject({
        code: "NEWS_DRAFT_VALIDATION_FAILED"
      });
    }
    const rendered = await execute({ ...request, phase: "render", draft: [] });
    expect(rendered).toMatchObject({ phase: "render", itemCount: 0, editorialIssues: [] });
    expect(collect).toHaveBeenCalledTimes(1);
  });

  it("keeps cached evidence when render returns partial editorialIssues so retry does not re-collect", async () => {
    const collect = vi.fn<() => Promise<CollectedRivusNewsBrief>>(async () => newsCollectedFixture());
    const execute = createRivusNewsExecutor({ collect });
    const request = { edition: "noon", occurrence: "2026-12-23T04:30:00Z" };

    await execute({ ...request, phase: "collect" });
    const partial = await execute({
      ...request,
      phase: "render",
      draft: [
        {
          topicId: "ai-model-releases",
          headline: "OpenAI 发布新一代推理模型并开放接口",
          summary: "新模型面向开发者开放调用，进一步降低推理延迟。",
          sourceName: "OpenAI 官方",
          refs: ["news-1"]
        },
        {
          topicId: "ai-model-releases",
          headline: "无效引用条目会被退回修正",
          summary: "这条草稿引用了不存在的证据编号，应产生问题记录。",
          sourceName: "OpenAI 官方",
          refs: ["missing"]
        }
      ]
    });
    expect(partial).toMatchObject({
      phase: "render",
      itemCount: 1,
      editorialIssues: [expect.objectContaining({ reason: "unknown-reference" })]
    });

    const retried = await execute({
      ...request,
      phase: "render",
      draft: [
        {
          topicId: "ai-model-releases",
          headline: "OpenAI 发布新一代推理模型并开放接口",
          summary: "新模型面向开发者开放调用，进一步降低推理延迟。",
          sourceName: "OpenAI 官方",
          refs: ["news-1"]
        }
      ]
    });
    expect(retried).toMatchObject({ phase: "render", itemCount: 1, editorialIssues: [] });
    expect(collect).toHaveBeenCalledTimes(1);
  });

  it("disambiguates duplicate candidate ids when building evidence and mapping render output", async () => {
    const base = newsCollectedFixture();
    const duplicate = {
      ...base.candidates[0]!,
      title: "Second story with repeated provider id",
      canonicalUrl: "https://openai.com/news/second-model"
    };
    const fixture: CollectedRivusNewsBrief = {
      ...base,
      candidates: [base.candidates[0]!, duplicate]
    };
    const collect = vi.fn<() => Promise<CollectedRivusNewsBrief>>(async () => fixture);
    const execute = createRivusNewsExecutor({ collect });
    const request = { edition: "noon", occurrence: "2026-12-23T04:30:00Z" };

    const collected = await execute({ ...request, phase: "collect" });
    if (!("phase" in collected) || collected.phase !== "collect") {
      throw new Error("expected collect");
    }
    expect(collected.evidence.map(({ id }) => id)).toEqual(["news-1", "news-1#2"]);

    const rendered = await execute({
      ...request,
      phase: "render",
      draft: [
        {
          topicId: "ai-model-releases",
          headline: "OpenAI 发布第二个新模型并开放测试",
          summary: "该模型与前一条证据编号重复但链接不同，渲染须保留正确地址。",
          sourceName: "OpenAI 官方",
          refs: ["news-1#2"]
        }
      ]
    });
    expect(rendered).toMatchObject({
      phase: "render",
      stories: [expect.objectContaining({ canonicalUrl: "https://openai.com/news/second-model" })]
    });
  });
});
