import { describe, expect, it } from "vite-plus/test";

import { validateNewsEditorialDraft } from "../adapters/editorial-draft.js";
import type { NewsEvidence } from "../value-objects/news.js";

const topics = [
  { id: "ai-model-releases", maxItems: 2, enabled: true },
  { id: "infrastructure-security", maxItems: 2, enabled: true },
  { id: "disabled-topic", maxItems: 2, enabled: false }
];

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
  },
  {
    id: "ev-2",
    title: "Cloudflare Durable Objects outage",
    url: "https://www.cloudflarestatus.com/incidents/1",
    publishTime: "2026-12-23T03:00:00Z",
    summary: "Elevated error rates on Durable Objects.",
    siteName: "Cloudflare Status",
    suggestedSourceName: "Cloudflare 状态页",
    topicIds: ["infrastructure-security"],
    score: 28,
    authorityTier: "official"
  },
  {
    id: "ev-3",
    title: "Cloudflare outage status mirror",
    url: "https://status.example.com/cf",
    publishTime: "2026-12-23T03:10:00Z",
    summary: "Duplicate coverage of Cloudflare incident.",
    siteName: "Example",
    suggestedSourceName: "Example",
    topicIds: ["infrastructure-security"],
    score: 20,
    authorityTier: "unrated"
  },
  {
    id: "ev-4",
    title: "Another model update",
    url: "https://anthropic.com/news/claude",
    publishTime: "2026-12-23T04:00:00Z",
    summary: "Anthropic shipped a new update.",
    siteName: "Anthropic",
    suggestedSourceName: "Anthropic 官方",
    topicIds: ["ai-model-releases"],
    score: 26,
    authorityTier: "official"
  }
];

describe("validateNewsEditorialDraft", () => {
  it("accepts clean Simplified Chinese items with mixed technical terms and merged refs", () => {
    const result = validateNewsEditorialDraft(
      [
        {
          topicId: "ai-model-releases",
          headline: "OpenAI 发布 GPT-6.3 新模型并开放 API 调用",
          summary: "新模型降低推理延迟并覆盖开发场景，支持评估、权重分析、系统优化与安全监管规则。",
          sourceName: "OpenAI 官方",
          refs: ["ev-1"]
        },
        {
          topicId: "infrastructure-security",
          headline: "Cloudflare 报告 Durable Objects 服务异常并启动故障排查",
          summary: "故障影响部分边缘计算与下游服务请求，官方正在监控恢复进度并持续更新状态。",
          sourceName: "Cloudflare 状态页",
          refs: ["ev-2", "ev-3"]
        }
      ],
      evidence,
      topics
    );

    expect(result.issues).toEqual([]);
    expect(result.items).toHaveLength(2);
    expect(result.items[1]?.refs).toEqual(["ev-2", "ev-3"]);
  });

  it("does not flag common Simplified Chinese tech characters as Traditional Chinese", () => {
    const result = validateNewsEditorialDraft(
      [
        {
          topicId: "ai-model-releases",
          headline: "某厂商发布显卡芯片驱动优化方案并调整网络路由",
          summary: "本次更新改进计算效率与评估流程，补充领域算法条件、软件权重参数、场景背景及合规监管说明。",
          sourceName: "IT之家",
          refs: ["ev-1"]
        }
      ],
      evidence,
      topics
    );

    expect(result.issues).toEqual([]);
    expect(result.items).toHaveLength(1);
  });

  it("accepts Chinese tech headlines with multiple English product names", () => {
    const headlines = [
      "Google DeepMind 发布 Gemini 2.5 Pro 预览版",
      "GitHub Copilot 新增 Claude Sonnet 模型支持",
      "OpenAI 为 ChatGPT 推出 Deep Research 功能",
      "Cloudflare Workers 与 Durable Objects 出现大面积报错",
      "Anthropic 发布 Claude Code 2.1 更新"
    ];
    for (const headline of headlines) {
      const result = validateNewsEditorialDraft(
        [
          {
            topicId: "ai-model-releases",
            headline,
            summary: "本次更新面向开发者开放新能力，并同步补充性能与稳定性说明。",
            sourceName: "IT之家",
            refs: ["ev-1"]
          }
        ],
        evidence,
        topics
      );
      expect({ headline, issues: result.issues }).toEqual({ headline, issues: [] });
    }
  });

  it("rejects raw English headlines, summaries, untranslated clauses, and foreign/domain source names", () => {
    const result = validateNewsEditorialDraft(
      [
        {
          topicId: "ai-model-releases",
          headline: "Bun 1.5 arrives with precompiled execution support",
          summary: "本次更新大幅提升运行时启动性能并降低内存开销。",
          sourceName: "IT之家",
          refs: ["ev-1"]
        },
        {
          topicId: "infrastructure-security",
          headline: "Cloudflare 报告服务异常并启动应急排查",
          summary: "Durable Objects and downstream service errors are currently elevated across regions.",
          sourceName: "Cloudflare 状态页",
          refs: ["ev-2"]
        },
        {
          topicId: "ai-model-releases",
          headline: "OpenAI 推出 new precompiled execution engine for developers",
          summary: "本次更新面向开发者开放，进一步降低任务执行耗时。",
          sourceName: "OpenAI 官方",
          refs: ["ev-1"]
        },
        {
          topicId: "ai-model-releases",
          headline: "数字今日报道新一代大模型能力提升",
          summary: "报道称新模型在多项基准测试中取得明显进展。",
          sourceName: "디지털투데이",
          refs: ["ev-4"]
        },
        {
          topicId: "infrastructure-security",
          headline: "Cloudflare 确认故障进入恢复阶段",
          summary: "官方表示受影响地区的请求成功率正在逐步回升。",
          sourceName: "Cloudflare Status",
          refs: ["ev-3"]
        }
      ],
      evidence,
      topics
    );

    expect(result.items).toEqual([]);
    expect(result.issues.map(({ reason }) => reason)).toEqual([
      "non-chinese-text",
      "non-chinese-text",
      "non-chinese-text",
      "invalid-source-name",
      "invalid-source-name"
    ]);
  });

  it("rejects Traditional Chinese, clickbait punctuation, and scraped boilerplate", () => {
    const result = validateNewsEditorialDraft(
      [
        {
          topicId: "ai-model-releases",
          headline: "OpenAI 發布新一代推理模型並開放介面",
          summary: "該模型已在多個基準測試中表現突出。",
          sourceName: "力报",
          refs: ["ev-1"]
        },
        {
          topicId: "infrastructure-security",
          headline: "就在安全争议风口？两家大厂同日发布新模型！",
          summary: "多家厂商在同日公布了新一代模型能力与定价信息。",
          sourceName: "网易",
          refs: ["ev-2"]
        },
        {
          topicId: "ai-model-releases",
          headline: "OpenAI 公布新模型并开放开发者接口",
          summary: "# 标题 2026-12-23 07:04:07 来源: IT之家 山东 举报",
          sourceName: "IT之家",
          refs: ["ev-4"]
        },
        {
          topicId: "infrastructure-security",
          headline: "某安全平台披露高危漏洞修复进展",
          summary: "Last updated: 2026-12-23 厂商已完成应急补丁部署并提醒升级。",
          sourceName: "W3Cschool.cn",
          refs: ["ev-3"]
        }
      ],
      evidence,
      topics
    );

    expect(result.items).toEqual([]);
    expect(result.issues.map(({ reason }) => reason)).toEqual([
      "traditional-chinese",
      "clickbait-or-boilerplate",
      "clickbait-or-boilerplate",
      "clickbait-or-boilerplate"
    ]);
  });

  it("enforces disabled topics, duplicate refs across items, unknown refs, and topic quotas", () => {
    const result = validateNewsEditorialDraft(
      [
        {
          topicId: "disabled-topic",
          headline: "已禁用主题的新闻条目不会进入简报",
          summary: "该主题已被禁用，因此不应通过编辑草稿校验。",
          sourceName: "IT之家",
          refs: ["ev-1"]
        },
        {
          topicId: "ai-model-releases",
          headline: "OpenAI 发布全新推理模型并开放接口",
          summary: "新模型降低调用延迟，面向开发者开放标准接口服务。",
          sourceName: "OpenAI 官方",
          refs: ["ev-1"]
        },
        {
          topicId: "ai-model-releases",
          headline: "另一篇报道重复引用同一事件证据",
          summary: "同一条证据不能在两条不同的简报条目中被重复使用。",
          sourceName: "至顶网",
          refs: ["ev-1"]
        },
        {
          topicId: "ai-model-releases",
          headline: "不存在的证据引用条目将被直接过滤",
          summary: "草稿必须只引用采集阶段返回的真实证据编号。",
          sourceName: "律动",
          refs: ["ev-missing"]
        }
      ],
      evidence,
      topics
    );

    expect(result.items).toHaveLength(1);
    expect(result.issues.map(({ reason }) => reason)).toEqual([
      "invalid-topic",
      "duplicate-reference",
      "unknown-reference"
    ]);

    const quotaTopics = [{ id: "ai-model-releases", maxItems: 1, enabled: true }];
    const quotaResult = validateNewsEditorialDraft(
      [
        {
          topicId: "ai-model-releases",
          headline: "OpenAI 发布全新推理模型并开放接口",
          summary: "新模型降低调用延迟，面向开发者开放标准接口服务。",
          sourceName: "OpenAI 官方",
          refs: ["ev-1"]
        },
        {
          topicId: "ai-model-releases",
          headline: "Anthropic 推出新一代编程助手更新",
          summary: "此次更新增强长上下文处理能力并优化工具调用表现。",
          sourceName: "Anthropic 官方",
          refs: ["ev-4"]
        }
      ],
      evidence,
      quotaTopics
    );
    expect(quotaResult.items).toHaveLength(1);
    expect(quotaResult.issues).toEqual([expect.objectContaining({ reason: "topic-quota-exceeded" })]);
  });

  it("rejects malformed draft collections and items", () => {
    expect(validateNewsEditorialDraft("not-array", evidence, topics).issues).toEqual([
      expect.objectContaining({ reason: "invalid-draft" })
    ]);
    expect(validateNewsEditorialDraft([null], evidence, topics).issues).toEqual([
      expect.objectContaining({ reason: "invalid-item" })
    ]);
  });
});
