import { describe, expect, it } from "vite-plus/test";

import { dailyAiView } from "./daily-ai.js";
import { renderViewMarkdown } from "../markdown.js";

describe("Daily AI digest renderer", () => {
  it("renders source-named inline badges without a repeated source section", () => {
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

      1. OpenAI 发布 Codex 2.0，工具调用延迟降低 30% [↗ OpenAI](https://openai.com/news/codex-2)"
    `);
  });

  it("keeps a full six-section briefing scannable with source-named badges", () => {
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
    expect(markdown.match(/\[↗ OpenAI\]\(https:\/\/openai\.com\/news\/\d+\)/gu)).toHaveLength(12);
    expect(markdown).not.toContain("## 来源");
  });

  it("renders X sources as X @handle without claiming every item is verified", () => {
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
    expect(markdown).toContain("[↗ X @claudedevs](https://x.com/claudedevs/status/123)");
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
            sourceName: "Claude Code Releases"
          }
        ],
        warnings: []
      })
    );

    expect(markdown).toContain(
      "Claude Code v2.1.354 切换默认模型并新增连接器本地文件支持 [↗ Claude Code Releases](https://example.com/releases/v2.1.354)"
    );
    expect(markdown).not.toContain("不计入模型发布");
    expect(markdown).not.toContain("reason");
  });

  it("deduplicates rendered refs by final anchor-stripped URL, reuses labels across items, and numbers repeated source names within an item", () => {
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
              "official:platform-fast",
              "x:1",
              "x:2"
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
            id: "x:1",
            title: "Opus 5.6 post 1",
            url: "https://x.com/claudedevs/status/1",
            publishedAt: "2026-12-21T20:00:00.000Z",
            excerpt: "post 1",
            tier: "unverified",
            sourceName: "@claudedevs · X（Grok 整理）"
          },
          {
            id: "x:2",
            title: "Opus 5.6 post 2",
            url: "https://x.com/claudedevs/status/2",
            publishedAt: "2026-12-21T21:00:00.000Z",
            excerpt: "post 2",
            tier: "unverified",
            sourceName: "X（Grok 整理）"
          },
          {
            id: "official:platform-structured",
            title: "Structured outputs",
            url: "https://platform.claude.com/docs/en/release-notes/overview#structured-outputs",
            publishedAt: "2026-12-21T12:00:00.000Z",
            excerpt: "structured",
            tier: "official",
            sourceName: "Renamed Alias"
          }
        ],
        warnings: []
      })
    );

    expect(markdown).toMatchInlineSnapshot(`
      "# Daily AI Digest · 2026-12-22

      2 条 AI 动态 · 2026-12-21 09:10–2026-12-22 09:10 +08:00

      ## 模型发布

      1. Claude Opus 5.6 与 Sonnet 5.6 发布，均支持 1M 上下文 [↗ Anthropic News](https://www.anthropic.com/claude-opus-5-6-and-sonnet-5-6) [↗ Claude Platform Release Notes](https://platform.claude.com/docs/en/release-notes/overview) [↗ GitHub Changelog](https://blog.github.com/changelog/2026-12-21-claude-opus-5-6-and-claude-sonnet-5-6-in-github-copilot) [↗ X @claudedevs #1](https://x.com/claudedevs/status/1) [↗ X @claudedevs #2](https://x.com/claudedevs/status/2)

      ## 开发生态

      1. Claude 平台新增结构化输出说明 [↗ Claude Platform Release Notes](https://platform.claude.com/docs/en/release-notes/overview)"
    `);
  });

  it("escapes brackets and falls back cleanly for blank source names, invalid URLs, and reserved X paths", () => {
    const markdown = renderViewMarkdown(
      dailyAiView({
        day: "2026-12-22",
        windowLabel: "24h",
        items: [
          {
            category: "开发生态",
            headline: "测试来源名称转义与兜底",
            refs: ["s1", "s2", "s3", "x:reserved", "x:other-host"]
          }
        ],
        evidence: [
          {
            id: "s1",
            title: "Bracketed",
            url: "https://example.com/a",
            publishedAt: "2026-12-21T12:00:00.000Z",
            excerpt: "a",
            tier: "official",
            sourceName: "Vendor [Official]"
          },
          {
            id: "s2",
            title: "Blank source name",
            url: "https://www.fallback.example/post",
            publishedAt: "2026-12-21T12:00:00.000Z",
            excerpt: "b",
            tier: "official",
            sourceName: "   "
          },
          {
            id: "s3",
            title: "Invalid URL",
            url: "not-a-url",
            publishedAt: "2026-12-21T12:00:00.000Z",
            excerpt: "c",
            tier: "official",
            sourceName: ""
          },
          {
            id: "x:reserved",
            title: "Reserved X path",
            url: "https://x.com/i/web/status/123",
            publishedAt: "2026-12-21T12:00:00.000Z",
            excerpt: "d",
            tier: "unverified",
            sourceName: "X（Grok 整理）"
          },
          {
            id: "x:other-host",
            title: "Non-X host",
            url: "https://mirror.example/someuser/status/456",
            publishedAt: "2026-12-21T12:00:00.000Z",
            excerpt: "e",
            tier: "unverified",
            sourceName: "X"
          }
        ],
        warnings: []
      })
    );

    expect(markdown).toContain("[↗ Vendor \\[Official\\]](https://example.com/a)");
    expect(markdown).toContain("[↗ fallback.example](https://www.fallback.example/post)");
    expect(markdown).toContain("[↗ 来源](not-a-url)");
    expect(markdown).toContain("[↗ X #1](https://x.com/i/web/status/123)");
    expect(markdown).toContain("[↗ X #2](https://mirror.example/someuser/status/456)");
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
