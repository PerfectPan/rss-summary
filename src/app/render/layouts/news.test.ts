import { describe, expect, it } from "vite-plus/test";

import type { SelectedNewsStory } from "../../../editorial/index.js";
import { newsView } from "./news.js";
import { renderViewMarkdown } from "../markdown.js";

describe("app/render/news-render", () => {
  it("renders noon edition headers and omits empty topic sections", () => {
    const stories: SelectedNewsStory[] = [
      {
        id: "s1",
        title: "Headline",
        canonicalUrl: "https://example.com/a",
        summary: "Body sentence one. Body sentence two.",
        siteName: "Example",
        publishTime: "2026-07-29T09:00:00+08:00",
        rankScore: 1,
        authInfoLevel: 2,
        topicIds: ["technology"],
        topicLabels: ["科技新闻"],
        queryIds: ["ai-release"],
        queries: ["AI"],
        queryHits: 1,
        scoreBreakdown: { rank: 16, authority: 8, freshness: 6, crossQuery: 0 },
        score: 100,
        selectedTopicId: "technology"
      }
    ];

    const markdown = renderViewMarkdown(
      newsView({
        day: "2026-07-29",
        edition: "noon",
        generatedAt: "2026-07-29T04:30:00.000Z",
        stories,
        topics: [
          {
            id: "technology",
            label: "科技新闻",
            icon: "💻",
            enabled: true,
            sourcePolicy: "authoritative",
            maxItems: 3,
            queries: [
              {
                id: "ai-release",
                text: "AI",
                intent: "model-release",
                subjectAny: ["AI"],
                eventAny: ["发布"],
                excludedAny: []
              }
            ]
          },
          {
            id: "empty",
            label: "空主题",
            icon: "📰",
            enabled: true,
            sourcePolicy: "authoritative",
            maxItems: 3,
            queries: [
              {
                id: "empty-query",
                text: "x",
                intent: "developer-change",
                subjectAny: ["x"],
                eventAny: ["发布"],
                excludedAny: []
              }
            ]
          }
        ],
        warnings: ["某源：1 个查询暂不可用"],
        windowLabel: "00:00–12:30"
      })
    );

    expect(markdown).toContain("# 午间热点 · 2026-07-29");
    expect(markdown).toContain("1 条重要动态 · 00:00–12:30");
    expect(markdown).toContain("**💻 科技 · 1**");
    expect(markdown).toContain("Headline");
    expect(markdown).not.toContain("空主题");
    expect(markdown).toContain("数据源状态：某源：1 个查询暂不可用");
  });
});

it("does not present incomplete collection as no news and keeps recovery informational", () => {
  const document = {
    day: "2026-09-29",
    edition: "noon" as const,
    generatedAt: "2026-09-29T04:30:00Z",
    stories: [],
    topics: [],
    warnings: [],
    windowLabel: "00:00–12:30"
  };
  const status = {
    state: "partial" as const,
    queries: 2,
    completed: 1,
    recovered: 0,
    incompleteTopics: ["安全"],
    notes: []
  };
  expect(renderViewMarkdown(newsView({ ...document, sourceStatus: status }))).toContain("部分来源尚未完成");
  const recovered = renderViewMarkdown(
    newsView({
      ...document,
      sourceStatus: { ...status, state: "recovered", notes: ["备用来源已完成"] }
    })
  );
  expect(recovered).toContain("采集说明：备用来源已完成");
  expect(recovered).not.toContain("数据源状态：");
  expect(
    newsView({
      ...document,
      sourceStatus: { ...status, state: "recovered", notes: ["备用来源已完成"] }
    }).trailing.at(-1)
  ).toEqual({ kind: "status", text: "采集说明：备用来源已完成" });
  expect(renderViewMarkdown(newsView({ ...document, sourceStatus: { ...status, state: "unavailable" } }))).toContain(
    "无法判断是否有新增"
  );
  const utcMarkdown = renderViewMarkdown(
    newsView({
      ...document,
      edition: "evening",
      windowLabel: "12:30–19:00",
      timezoneOffset: "+08:00",
      topics: [
        {
          id: "security",
          label: "基础设施与安全事件",
          icon: "🛡️",
          enabled: true,
          sourcePolicy: "news",
          maxItems: 2,
          queries: []
        }
      ],
      stories: [
        {
          id: "s-utc",
          title: "HashiCorp 供应链安全通告",
          canonicalUrl: "https://x.com/slowmist_team/status/1",
          summary: "通告摘要。",
          siteName: "@SlowMist_Team · X（Grok 整理）",
          publishTime: "2026-12-08T10:54:31.538Z",
          rankScore: 0,
          authInfoLevel: 4,
          topicIds: ["security"],
          topicLabels: ["基础设施与安全事件"],
          queryIds: ["open-source-security"],
          queries: ["open-source-security"],
          queryHits: 1,
          scoreBreakdown: { rank: 16, authority: 0, freshness: 8, crossQuery: 0 },
          score: 24,
          selectedTopicId: "security"
        }
      ]
    })
  );
  expect(utcMarkdown).toContain("@SlowMist_Team · X（Grok 整理） · 18:54");
});
