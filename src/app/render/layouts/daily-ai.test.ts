import { describe, expect, it } from "vite-plus/test";

import { dailyAiView } from "./daily-ai.js";
import { renderViewMarkdown } from "../markdown.js";

describe("Daily AI digest renderer", () => {
  it("renders source links as inline badges without a repeated source section", () => {
    const markdown = renderViewMarkdown(
      dailyAiView({
        day: "2026-08-10",
        windowLabel: "2026-08-09 09:00–2026-08-10 09:00 +08:00",
        items: [
          {
            category: "开发生态",
            headline: "OpenAI 发布 Codex 2.0，工具调用延迟降低 30%",
            refs: ["s1"]
          }
        ],
        evidence: [
          {
            id: "s1",
            title: "Codex 2.0",
            url: "https://openai.com/news/codex-2",
            publishedAt: "2026-08-10T03:00:00Z",
            excerpt: "release",
            tier: "official",
            sourceName: "OpenAI",
            topicId: "developer-tools"
          }
        ],
        warnings: []
      })
    );
    expect(markdown).toMatchInlineSnapshot(`
      "# Daily AI Digest · 2026-08-10

      1 条 AI 动态 · 2026-08-09 09:00–2026-08-10 09:00 +08:00

      ## 开发生态

      1. OpenAI 发布 Codex 2.0，工具调用延迟降低 30% [↗ #1](https://openai.com/news/codex-2)"
    `);
  });

  it("keeps a full six-section briefing scannable with global source numbering", () => {
    const categories = ["概览/要闻", "模型发布", "开发生态", "产品应用", "行业动态", "技术与洞察"] as const;
    const items = categories.flatMap((category, categoryIndex) =>
      [0, 1].map((itemIndex) => ({
        category,
        headline: `OpenAI 发布第 ${categoryIndex * 2 + itemIndex + 1} 项可信 AI 更新`,
        refs: [`s${categoryIndex * 2 + itemIndex + 1}`]
      }))
    );
    const evidence = items.map((item, index) => ({
      id: item.refs[0]!,
      title: item.headline,
      url: `https://openai.com/news/${index + 1}`,
      publishedAt: "2026-08-10T03:00:00Z",
      excerpt: item.headline,
      tier: "official" as const,
      sourceName: "OpenAI"
    }));

    const markdown = renderViewMarkdown(
      dailyAiView({
        day: "2026-08-10",
        windowLabel: "2026-08-09 09:00–2026-08-10 09:00 +08:00",
        items,
        evidence,
        warnings: []
      })
    );

    expect(markdown).toContain("12 条 AI 动态");
    categories.forEach((category) => expect(markdown).toContain(`## ${category}`));
    expect(markdown.match(/^\d+\. /gmu)).toHaveLength(12);
    expect(markdown.match(/\[↗ #\d+\]\(https:\/\/openai\.com\/news\/\d+\)/gu)).toHaveLength(12);
    expect(markdown).not.toContain("## 来源");
  });

  it("marks model-relayed X sources without claiming every item is verified", () => {
    const markdown = renderViewMarkdown(
      dailyAiView({
        day: "2026-10-14",
        windowLabel: "24h",
        warnings: [],
        items: [{ category: "开发生态", headline: "ClaudeDevs 分享开发经验", refs: ["x:123"] }],
        evidence: [
          {
            id: "x:123",
            title: "开发经验",
            url: "https://x.com/claudedevs/status/123",
            publishedAt: "2026-10-14T01:00:00Z",
            excerpt: "作者的经验",
            tier: "unverified",
            sourceName: "@claudedevs · X（Grok 整理）"
          }
        ]
      })
    );
    expect(markdown).toContain("[↗ #1 · X（Grok 整理）]");
    expect(markdown).not.toContain("条可信动态");
  });

  it("keeps optional category reason out of rendered Markdown", () => {
    const markdown = renderViewMarkdown(
      dailyAiView({
        day: "2026-12-22",
        windowLabel: "2026-12-21 09:10–2026-12-22 09:10 +08:00",
        items: [
          {
            category: "开发生态",
            headline: "Claude Code v2.1.354 切换默认模型并新增连接器本地文件支持",
            refs: ["s1"],
            reason: "属于客户端版本与默认模型变更，不计入模型发布"
          }
        ],
        evidence: [
          {
            id: "s1",
            title: "v2.1.354",
            url: "https://example.com/releases/v2.1.354",
            publishedAt: "2026-12-21T20:00:00Z",
            excerpt: "release notes",
            tier: "official",
            sourceName: "Claude Code"
          }
        ],
        warnings: []
      })
    );

    expect(markdown).toContain("Claude Code v2.1.354 切换默认模型并新增连接器本地文件支持");
    expect(markdown).not.toContain("不计入模型发布");
    expect(markdown).not.toContain("reason");
  });

  it("deduplicates rendered item refs by final anchor-stripped URL in order and reuses global numbers across items", () => {
    const markdown = renderViewMarkdown(
      dailyAiView({
        day: "2026-12-22",
        windowLabel: "2026-12-21 09:10–2026-12-22 09:10 +08:00",
        items: [
          {
            category: "模型发布",
            headline: "Claude Opus 5.6 与 Sonnet 5.6 发布，均支持 1M 上下文",
            refs: [
              "official:anthropic",
              "official:platform-opus",
              "official:platform-sonnet",
              "official:copilot",
              "official:platform-fast"
            ]
          },
          {
            category: "开发生态",
            headline: "Claude 平台新增结构化输出说明",
            refs: ["official:platform-structured"]
          }
        ],
        evidence: [
          {
            id: "official:anthropic",
            title: "Introducing Claude Opus 5.6 and Claude Sonnet 5.6",
            url: "https://www.anthropic.com/claude-opus-5-6-and-sonnet-5-6",
            publishedAt: "2026-12-21T12:00:00.000Z",
            excerpt: "launch",
            tier: "official",
            sourceName: "Anthropic News"
          },
          {
            id: "official:platform-opus",
            title: "Claude Opus 5.6",
            url: "https://platform.claude.com/docs/en/release-notes/overview#claude-opus-5-6",
            publishedAt: "2026-12-21T12:00:00.000Z",
            excerpt: "opus",
            tier: "official",
            sourceName: "Claude Platform Release Notes"
          },
          {
            id: "official:platform-sonnet",
            title: "Claude Sonnet 5.6",
            url: "https://platform.claude.com/docs/en/release-notes/overview#claude-sonnet-5-6",
            publishedAt: "2026-12-21T12:00:00.000Z",
            excerpt: "sonnet",
            tier: "official",
            sourceName: "Claude Platform Release Notes"
          },
          {
            id: "official:copilot",
            title: "Claude 5.6 in GitHub Copilot",
            url: "https://blog.github.com/changelog/2026-12-21-claude-opus-5-6-and-claude-sonnet-5-6-in-github-copilot",
            publishedAt: "2026-12-21T22:00:36.000Z",
            excerpt: "copilot",
            tier: "official",
            sourceName: "GitHub Changelog"
          },
          {
            id: "official:platform-fast",
            title: "Fast mode Opus 5.6",
            url: "https://platform.claude.com/docs/en/release-notes/overview",
            publishedAt: "2026-12-21T12:00:00.000Z",
            excerpt: "fast",
            tier: "official",
            sourceName: "Claude Platform Release Notes"
          },
          {
            id: "official:platform-structured",
            title: "Structured outputs",
            url: "https://platform.claude.com/docs/en/release-notes/overview#structured-outputs",
            publishedAt: "2026-12-21T12:00:00.000Z",
            excerpt: "structured",
            tier: "official",
            sourceName: "Claude Platform Release Notes"
          }
        ],
        warnings: []
      })
    );

    expect(markdown).toMatchInlineSnapshot(`
      "# Daily AI Digest · 2026-12-22

      2 条 AI 动态 · 2026-12-21 09:10–2026-12-22 09:10 +08:00

      ## 模型发布

      1. Claude Opus 5.6 与 Sonnet 5.6 发布，均支持 1M 上下文 [↗ #1](https://www.anthropic.com/claude-opus-5-6-and-sonnet-5-6) [↗ #2](https://platform.claude.com/docs/en/release-notes/overview) [↗ #3](https://blog.github.com/changelog/2026-12-21-claude-opus-5-6-and-claude-sonnet-5-6-in-github-copilot)

      ## 开发生态

      1. Claude 平台新增结构化输出说明 [↗ #2](https://platform.claude.com/docs/en/release-notes/overview)"
    `);
  });

  it("keeps source degradation warnings out of deliverable Markdown", () => {
    const markdown = renderViewMarkdown(
      dailyAiView({
        day: "2026-08-10",
        windowLabel: "2026-08-09 09:00–2026-08-10 09:00 +08:00",
        items: [],
        evidence: [],
        warnings: ["Doubao 搜索暂不可用：本期仅使用官方来源"]
      })
    );

    expect(markdown).not.toContain("数据源状态：");
    expect(markdown).not.toContain("质量不足不凑数");
    expect(markdown).toContain("本日没有足够可信且具备明确事件信息的 AI 动态。");
  });
});
