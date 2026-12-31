import { describe, expect, it } from "vite-plus/test";

import {
  dailyAiCategories,
  dailyAiCategoryDefinitions,
  dailyAiReasonMaxLength,
  validateEditorialDraft,
  type DailyAiEvidence
} from "../../../index.js";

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
  it("validates structural fields and known evidence references", () => {
    const result = validateEditorialDraft(
      [
        {
          category: "行业动态",
          headline: "梅卡曼德在港交所主板挂牌上市",
          refs: ["source-1"]
        },
        {
          category: "模型发布",
          headline: "Astra 全面可用，默认要求采用更严格的安全措施",
          refs: ["source-1"]
        },
        {
          category: "额度重置",
          headline: "@thsottiaux 称当天重置将于太平洋时间下午 1 点前完成",
          refs: ["source-1"]
        }
      ],
      [evidence()]
    );

    expect(result).toMatchObject({ issues: [], items: expect.any(Array) });
    expect(result.items).toHaveLength(3);
  });

  it("rejects malformed items independently and deduplicates accepted headlines", () => {
    const result = validateEditorialDraft(
      [
        {
          category: "模型发布",
          headline: "OpenAI 公布 Astra",
          refs: ["source-1"]
        },
        {
          category: "模型发布",
          headline: "OpenAI 公布 Astra",
          refs: ["source-1"]
        },
        { category: "unknown", headline: "错误栏目", refs: ["source-1"] },
        { category: "模型发布", headline: "", refs: ["source-1"] }
      ],
      [evidence()]
    );

    expect(result.items).toHaveLength(1);
    expect(result.issues).toEqual([
      expect.objectContaining({ index: 2, reason: "invalid-category" }),
      expect.objectContaining({ index: 3, reason: "invalid-headline" })
    ]);
  });

  it("preserves optional category reason for diagnostics and caps it at 240 code points", () => {
    const longReason = "理".repeat(dailyAiReasonMaxLength + 25);
    const result = validateEditorialDraft(
      [
        {
          category: "开发生态",
          headline: "Claude Code 更新默认模型与沙箱授权",
          refs: ["source-1"],
          reason: "  属于客户端与开发工具版本更新，非模型首次发布  "
        },
        {
          category: "技术与洞察",
          headline: "OpenAI 发布安全与对齐研究披露",
          refs: ["source-1"],
          reason: longReason
        },
        {
          category: "产品应用",
          headline: "Claude 应用新增交互视图功能",
          refs: ["source-1"],
          reason: "   "
        }
      ],
      [evidence()]
    );

    expect(result.issues).toEqual([]);
    expect(result.items[0]?.reason).toBe("属于客户端与开发工具版本更新，非模型首次发布");
    expect(Array.from(result.items[1]?.reason ?? "").length).toBe(dailyAiReasonMaxLength);
    expect(result.items[2]?.reason).toBeUndefined();
  });

  it("defines all seven Daily AI categories with mutually exclusive criteria", () => {
    expect(Object.keys(dailyAiCategoryDefinitions)).toEqual([...dailyAiCategories]);
    expect(dailyAiCategoryDefinitions["概览/要闻"]).toContain("1–3 条最具影响力的头条级动态");
    expect(dailyAiCategoryDefinitions["概览/要闻"]).toContain("重要新模型发布");
    expect(dailyAiCategoryDefinitions["概览/要闻"]).toContain("留空");
    expect(dailyAiCategoryDefinitions["额度重置"]).toContain("用量/额度重置");
    expect(dailyAiCategoryDefinitions["额度重置"]).toContain("@thsottiaux");
    expect(dailyAiCategoryDefinitions["额度重置"]).toContain("不含常规订阅方案");
    expect(dailyAiCategoryDefinitions["模型发布"]).toContain("新模型出现或开放即归本栏");
    expect(dailyAiCategoryDefinitions["模型发布"]).toContain("预览须标明预览");
    expect(dailyAiCategoryDefinitions["模型发布"]).toContain("headline 必须以模型为主语");
    expect(dailyAiCategoryDefinitions["模型发布"]).toContain("不含已有模型的客户端默认变更或平台接入");
    expect(dailyAiCategoryDefinitions["开发生态"]).toContain("仅涉及已有模型的客户端默认切换");
    expect(dailyAiCategoryDefinitions["开发生态"]).toContain("不含用量/额度重置公告");
    expect(dailyAiCategoryDefinitions["产品应用"]).toContain("终端用户或企业业务场景");
    expect(dailyAiCategoryDefinitions["产品应用"]).toContain("不含用量/额度重置公告");
    expect(dailyAiCategoryDefinitions["行业动态"]).toContain("不含单品订阅促销");
    expect(dailyAiCategoryDefinitions["技术与洞察"]).toContain("不含一般云基础设施");
  });
});
