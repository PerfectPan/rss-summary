import { describe, expect, it, vi } from "vite-plus/test";

import {
  dailyAiCategories,
  dailyAiCategoryDefinitions,
  dailyAiEditorialPolicy,
  dailyAiReasonMaxLength
} from "../../../editorial/index.js";
import { dailyAiAutomation } from "./automation.js";
import type { DailyAiDigestResult } from "./flow.js";
import { createRivusDailyAiDigestExecutor, dailyAiToolDescriptor } from "./tool.js";

describe("Daily AI editorial policy and tool contract", () => {
  it("embeds all seven category definitions, negative examples, merge guidance, and optional reason", () => {
    for (const category of dailyAiCategories) {
      expect(dailyAiEditorialPolicy).toContain(`- ${category}：${dailyAiCategoryDefinitions[category]}`);
    }
    expect(dailyAiEditorialPolicy).toContain("七大栏目准入与边界");
    expect(dailyAiEditorialPolicy).toContain("「模型发布」写作与合并要求");
    expect(dailyAiEditorialPolicy).toContain("headline 仍须以模型为主语");
    expect(dailyAiEditorialPolicy).toContain(
      "同一份 release notes 既有新模型又有客户端变更时，仍合并为一条归入「模型发布」"
    );
    expect(dailyAiEditorialPolicy).toContain(
      "「模型发布」以模型首次公开为准；第三方推理框架或平台的「已支持/适配某模型」文章，如果模型本体不是当天新发布的，归入「开发生态」"
    );
    expect(dailyAiEditorialPolicy).toContain("典型错栏与写法反例");
    expect(dailyAiEditorialPolicy).toContain(
      "仅涉及已有模型的客户端默认切换、第三方平台接入或配额调整 → 开发生态，非模型发布"
    );
    expect(dailyAiEditorialPolicy).toContain("用量/额度重置或二次重置通知 → 额度重置，非产品应用或开发生态");
    expect(dailyAiEditorialPolicy).toContain("同一份 release notes 或同一条 evidence 必须合并为一条");
    expect(dailyAiEditorialPolicy).toContain(`reason（${dailyAiReasonMaxLength} 字以内`);
  });

  it("declares optional reason and quota-reset category in tool inputSchema without changing required draft fields", () => {
    const draftSchema = (
      dailyAiToolDescriptor.inputSchema as {
        properties: {
          draft: {
            items: {
              properties: Record<string, { enum?: string[]; maxLength?: number; type?: string }>;
              required: string[];
            };
          };
        };
      }
    ).properties.draft;

    expect(draftSchema.items.required).toEqual(["category", "headline", "refs"]);
    expect(draftSchema.items.properties.category?.enum).toEqual([...dailyAiCategories]);
    expect(draftSchema.items.properties.category?.enum).toContain("额度重置");
    expect(draftSchema.items.properties.reason).toEqual({
      description: expect.stringContaining(`${dailyAiReasonMaxLength}`),
      type: "string"
    });
    expect(draftSchema.items.properties.reason?.maxLength).toBeUndefined();
  });

  it("guides concise headlines, DevOps changelog filtering, clean X attribution, and @thsottiaux reset priority", () => {
    expect(dailyAiEditorialPolicy).toContain("「主语 + 做了什么 + 一个关键数字或影响」");
    expect(dailyAiEditorialPolicy).toContain("20–35 字");
    expect(dailyAiEditorialPolicy).toContain("避免用「并」「同时」堆砌次要从句");
    expect(dailyAiEditorialPolicy).toContain("纯云基础设施、WAF/网络规则或单个密钥扫描检测器等 DevOps 变更日志");
    expect(dailyAiEditorialPolicy).toContain("「@handle 称」");
    expect(dailyAiEditorialPolicy).toContain("不要在标题末尾重复标注「未独立核验」或「未经独立核验」");
    expect(dailyAiEditorialPolicy).not.toContain("X 内容经 Grok 整理，未独立核验");
    expect(dailyAiEditorialPolicy).toContain("重点关注 @thsottiaux（OpenAI Codex 负责人）关于额度/用量重置的发言");
    expect(dailyAiEditorialPolicy).toContain("归入「额度重置」");
    expect(dailyAiEditorialPolicy).toContain("该账号的节日问候、日常寒暄或与重置无关的普通短回复仍应跳过");
  });

  it("propagates the updated editorial policy and optional reason shape into the Rivus automation prompt", () => {
    const prompt = dailyAiAutomation("rss-digest").createInput({ occurrence: "2026-12-22T01:10:00.000Z" }).text;
    expect(prompt).toContain("Array<{category, headline, refs, reason?}>");
    expect(prompt).toContain(dailyAiEditorialPolicy);
  });
});

function collectedFixture() {
  return {
    day: "2026-08-11",
    windowLabel: "2026-08-10 09:00–2026-08-11 09:00 +08:00",
    generatedAt: "2026-08-11T01:00:00Z",
    evidence: [
      {
        id: "official:openai-codex-2",
        title: "Codex 2.0",
        url: "https://openai.com/news/codex-2",
        publishedAt: "2026-08-10T03:00:00Z",
        excerpt: "Codex 2.0 tool calling changes.",
        tier: "official" as const,
        sourceName: "OpenAI"
      }
    ],
    items: [],
    warnings: [],
    sourceAudit: { xAccounts: [] },
    audit: { decisions: [], editorialIssues: [] },
    deliveryReceipt: {
      id: "daily-ai:2026-08-11",
      occurrence: "2026-08-11T01:00:00Z",
      evidenceIds: [],
      committed: false as const
    }
  };
}

describe("Rivus Daily AI Tool", () => {
  it("keeps every evidence item while storing bulky audits outside model messages", async () => {
    const fixture: DailyAiDigestResult = collectedFixture();
    fixture.evidence = Array.from({ length: 12 }, (_, index) => ({
      ...fixture.evidence[0]!,
      id: `official:release-${index}`,
      title: `Tool ${index} release`,
      url: `https://example.com/releases/${index}`,
      excerpt: "Concrete release details. ".repeat(1500).trim()
    }));
    fixture.sourceAudit.industry = {
      version: 2,
      runId: "test",
      product: "frontier",
      generatedAt: fixture.generatedAt,
      sources: [{ id: "official", kind: "rss", name: "Official", status: "ok", itemCount: 12 }],
      counts: { fetched: 1012, inWindow: 1012, ranked: 1012, selected: 12, researchPending: 0 },
      candidates: Array.from({ length: 1000 }, (_, index) => ({
        key: `filtered-${index}`,
        label: "Unused candidate",
        score: 0,
        depth: "link",
        status: "filtered",
        reason: "Not publishable"
      }))
    };
    const saveDiagnostics = vi.fn<() => Promise<void>>(async () => {});
    const execute = createRivusDailyAiDigestExecutor({
      collect: async () => fixture,
      saveDiagnostics
    });
    const occurrence = fixture.deliveryReceipt.occurrence;
    const collected = await execute({ occurrence, phase: "collect" });
    if (collected.phase !== "collect") {
      throw new Error("Expected collect");
    }
    expect(collected.evidence).toEqual(fixture.evidence);
    expect(collected.sourceAudit.industry).toEqual({
      counts: fixture.sourceAudit.industry.counts,
      sources: fixture.sourceAudit.industry.sources
    });
    expect(saveDiagnostics).toHaveBeenCalledWith({ occurrence, phase: "collect", result: fixture });

    const rendered = await execute({
      occurrence,
      phase: "render",
      draft: fixture.evidence.map(({ id }, index) => ({
        category: "开发生态",
        headline: `工具 ${index} 增加新的调用功能`,
        refs: [id]
      }))
    });
    if (rendered.phase !== "render") {
      throw new Error("Expected render");
    }
    expect(rendered.itemCount).toBe(12);
    expect(rendered.deliveryReceipt.evidenceIds).toEqual(fixture.evidence.map(({ id }) => id));
    expect(rendered.markdown).toContain("工具 11 增加新的调用功能");
    expect(rendered).not.toHaveProperty("evidence");
    expect(rendered).not.toHaveProperty("sourceAudit");
    expect(rendered).not.toHaveProperty("items");
    expect(rendered.audit).not.toHaveProperty("decisions");
    expect(saveDiagnostics).toHaveBeenLastCalledWith({
      occurrence,
      phase: "render",
      result: expect.objectContaining({
        sourceAudit: fixture.sourceAudit,
        evidence: fixture.evidence,
        items: expect.any(Array),
        deliveryReceipt: rendered.deliveryReceipt
      })
    });
  });

  it("persists optional draft reason in diagnostics while omitting it from rendered Markdown", async () => {
    const fixture: DailyAiDigestResult = collectedFixture();
    const saveDiagnostics = vi.fn<() => Promise<void>>(async () => {});
    const execute = createRivusDailyAiDigestExecutor({
      collect: async () => fixture,
      saveDiagnostics
    });
    const occurrence = fixture.deliveryReceipt.occurrence;
    await execute({ occurrence, phase: "collect" });

    const rendered = await execute({
      occurrence,
      phase: "render",
      draft: [
        {
          category: "开发生态",
          headline: "Codex 2.0 调整工具调用机制",
          refs: ["official:openai-codex-2"],
          reason: "  面向开发者的工具调用变更，归入开发生态  "
        }
      ]
    });
    if (rendered.phase !== "render") {
      throw new Error("Expected render");
    }
    expect(rendered.itemCount).toBe(1);
    expect(rendered.markdown).toContain("Codex 2.0 调整工具调用机制");
    expect(rendered.markdown).not.toContain("面向开发者的工具调用变更");
    expect(saveDiagnostics).toHaveBeenLastCalledWith({
      occurrence,
      phase: "render",
      result: expect.objectContaining({
        items: [
          expect.objectContaining({
            category: "开发生态",
            headline: "Codex 2.0 调整工具调用机制",
            refs: ["official:openai-codex-2"],
            reason: "面向开发者的工具调用变更，归入开发生态"
          })
        ]
      })
    });
  });

  it("renders an intentionally empty selection without forcing release noise into delivery", async () => {
    const collect = vi.fn<() => Promise<ReturnType<typeof collectedFixture>>>(async () => collectedFixture());
    const execute = createRivusDailyAiDigestExecutor({ collect, saveDiagnostics: async () => {} });
    const occurrence = "2026-08-11T01:00:00Z";
    await execute({ occurrence, phase: "collect" });
    const rendered = await execute({ occurrence, phase: "render", draft: [] });
    expect(rendered).toMatchObject({
      phase: "render",
      itemCount: 0,
      deliveryReceipt: { evidenceIds: [] }
    });
    expect("markdown" in rendered && rendered.markdown).toContain("本日没有足够可信且具备明确事件信息");
    expect(collect).toHaveBeenCalledTimes(1);
  });

  it("collects evidence before validating and rendering an editorial draft", async () => {
    const collect = vi.fn<() => Promise<DailyAiDigestResult>>(async () => ({
      day: "2026-08-10",
      windowLabel: "2026-08-09 09:00–2026-08-10 09:00 +08:00",
      generatedAt: "2026-08-11T01:00:00Z",
      evidence: [
        {
          id: "official:openai-codex-2",
          title: "OpenAI 发布 Codex 2.0，工具调用延迟降低 30%",
          url: "https://openai.com/news/codex-2",
          publishedAt: "2026-08-10T03:00:00Z",
          excerpt: "OpenAI 发布 Codex 2.0，工具调用延迟降低 30%。",
          tier: "official" as const,
          sourceName: "OpenAI",
          topicId: "developer-tools"
        }
      ],
      items: [],
      warnings: [],
      sourceAudit: { xAccounts: [] },
      audit: { decisions: [], editorialIssues: [] },
      deliveryReceipt: {
        id: "daily-ai:2026-08-11",
        occurrence: "2026-08-11T01:00:00Z",
        evidenceIds: [],
        committed: false as const
      }
    }));
    const execute = createRivusDailyAiDigestExecutor({ collect, saveDiagnostics: async () => {} });

    const collected = await execute({
      occurrence: "2026-08-11T01:00:00Z",
      phase: "collect"
    });
    expect(collected).toMatchObject({ phase: "collect", day: "2026-08-10" });
    expect("markdown" in collected).toBe(false);

    const rendered = await execute({
      occurrence: "2026-08-11T01:00:00Z",
      phase: "render",
      draft: [
        {
          category: "开发生态",
          headline: "OpenAI 发布 Codex 2.0，工具调用延迟降低 30%",
          refs: ["official:openai-codex-2"]
        }
      ]
    });
    expect(rendered).toMatchObject({ phase: "render", itemCount: 1 });
    expect("markdown" in rendered && rendered.markdown).toContain("OpenAI 发布 Codex 2.0");
    expect(collect).toHaveBeenCalledTimes(1);
  });

  it("renders valid items while reporting invalid siblings", async () => {
    const collect = vi.fn<() => Promise<ReturnType<typeof collectedFixture>>>(async () => collectedFixture());
    const execute = createRivusDailyAiDigestExecutor({ collect, saveDiagnostics: async () => {} });

    await execute({ occurrence: "2026-08-11T01:00:00Z", phase: "collect" });
    const rendered = await execute({
      occurrence: "2026-08-11T01:00:00Z",
      phase: "render",
      draft: [
        {
          category: "开发生态",
          headline: "OpenAI 公布 Codex 2.0 的工具调用变化",
          refs: ["official:openai-codex-2"]
        },
        { category: "开发生态", headline: "无效引用", refs: ["missing"] }
      ]
    });

    expect(rendered).toMatchObject({
      phase: "render",
      itemCount: 1,
      audit: {
        editorialIssues: [expect.objectContaining({ reason: "unknown-reference" })]
      }
    });
    expect(collect).toHaveBeenCalledTimes(1);
  });

  it("keeps the collected snapshot when an all-invalid draft is retried", async () => {
    const collect = vi.fn<() => Promise<ReturnType<typeof collectedFixture>>>(async () => collectedFixture());
    const execute = createRivusDailyAiDigestExecutor({ collect, saveDiagnostics: async () => {} });
    const occurrence = "2026-08-11T01:00:00Z";

    await execute({ occurrence, phase: "collect" });
    await expect(
      execute({
        occurrence,
        phase: "render",
        draft: [{ category: "unknown", headline: "无效", refs: ["missing"] }]
      })
    ).rejects.toMatchObject({ code: "DAILY_AI_DRAFT_VALIDATION_FAILED" });

    const rendered = await execute({
      occurrence,
      phase: "render",
      draft: [
        {
          category: "开发生态",
          headline: "OpenAI 公布 Codex 2.0 的工具调用变化",
          refs: ["official:openai-codex-2"]
        }
      ]
    });

    expect(rendered).toMatchObject({ phase: "render", itemCount: 1 });
    expect(collect).toHaveBeenCalledTimes(1);
  });

  it("renders only one primary link in markdown while retaining all cited refs in receipt and diagnostics", async () => {
    const fixture: DailyAiDigestResult = collectedFixture();
    fixture.evidence = [
      {
        id: "x:openaidevs-1",
        title: "Codex update 1",
        url: "https://x.com/openaidevs/status/101",
        publishedAt: "2026-08-10T02:00:00Z",
        excerpt: "post 1",
        tier: "unverified",
        sourceName: "@openaidevs · X（Grok 整理）"
      },
      {
        id: "x:thsottiaux-1",
        title: "Codex update 2",
        url: "https://x.com/thsottiaux/status/202",
        publishedAt: "2026-08-10T02:05:00Z",
        excerpt: "post 2",
        tier: "unverified",
        sourceName: "@thsottiaux · X（Grok 整理）"
      },
      ...fixture.evidence
    ];
    const saveDiagnostics = vi.fn<() => Promise<void>>(async () => {});
    const execute = createRivusDailyAiDigestExecutor({
      collect: async () => fixture,
      saveDiagnostics
    });
    const occurrence = fixture.deliveryReceipt.occurrence;

    await execute({ occurrence, phase: "collect" });
    const rendered = await execute({
      occurrence,
      phase: "render",
      draft: [
        {
          category: "开发生态",
          headline: "OpenAI 发布 Codex 2.0，工具调用延迟降低 30%",
          refs: ["x:openaidevs-1", "x:thsottiaux-1", "official:openai-codex-2"]
        }
      ]
    });
    if (rendered.phase !== "render") {
      throw new Error("Expected render");
    }
    expect(rendered.markdown).toContain(
      "1. OpenAI 发布 Codex 2.0，工具调用延迟降低 30% [↗ OpenAI](https://openai.com/news/codex-2)"
    );
    expect(rendered.markdown).not.toContain("https://x.com/openaidevs/status/101");
    expect(rendered.markdown).not.toContain("https://x.com/thsottiaux/status/202");
    expect(rendered.deliveryReceipt.evidenceIds).toEqual([
      "x:openaidevs-1",
      "x:thsottiaux-1",
      "official:openai-codex-2"
    ]);
    expect(saveDiagnostics).toHaveBeenLastCalledWith({
      occurrence,
      phase: "render",
      result: expect.objectContaining({
        items: [
          expect.objectContaining({
            refs: ["x:openaidevs-1", "x:thsottiaux-1", "official:openai-codex-2"]
          })
        ]
      })
    });
  });
});
