import { readFileSync } from "node:fs";

import { describe, expect, it } from "vite-plus/test";

import { buildNewsStoriesWithAudit, projectNewsHit } from "../../../editorial/index.js";
import { parseNewsTopics } from "./topics.js";

function rawQuery(id: string, text = "AI 正式发布") {
  return {
    id,
    text,
    intent: "model-release",
    subjectAny: ["AI"],
    eventAny: ["正式发布"],
    excludedAny: ["评测"]
  };
}

describe("news topics", () => {
  it("loads the curated daily brief topics within the eight-item and search budgets", () => {
    const topics = parseNewsTopics(readFileSync(new URL("../../../../news-topics.json", import.meta.url), "utf8"));

    expect(topics.map(({ id }) => id)).toEqual([
      "ai-model-releases",
      "developer-tools",
      "infrastructure-security",
      "tech-policy",
      "capital-industry"
    ]);
    expect(topics.reduce((total, { maxItems }) => total + maxItems, 0)).toBe(8);
    const queries = topics.flatMap(({ queries }) => queries);
    expect(queries).toHaveLength(7);
    expect(new Set(queries.map(({ id }) => id)).size).toBe(queries.length);
    expect(queries.every(({ subjectAny }) => subjectAny.length > 0)).toBe(true);
    expect(queries.every(({ eventAny }) => eventAny.length > 0)).toBe(true);
    expect(queries.every(({ excludedAny }) => excludedAny.length > 0)).toBe(true);
    expect(queries.map(({ text }) => text).join(" ")).not.toContain("产品 商业化 研发组织 小团队");
    expect(
      topics
        .filter(({ id }) => ["ai-model-releases", "developer-tools", "tech-policy"].includes(id))
        .every(({ sourcePolicy }) => sourcePolicy === "news")
    ).toBe(true);
    expect(
      topics
        .filter(({ id }) => ["infrastructure-security", "capital-industry"].includes(id))
        .every(({ sourcePolicy }) => sourcePolicy === "news")
    ).toBe(true);

    const window = {
      since: Date.parse("2026-12-08T00:00:00+08:00"),
      until: Date.parse("2026-12-08T19:00:00+08:00"),
      timezoneOffset: "+08:00"
    };
    const samples: Array<{ queryId: string; title: string; summary: string; url: string }> = [
      {
        queryId: "coding-agent-release",
        title: "Claude Code 发布 v2.1.340，新增组织锁定 effort 级别",
        summary: "Anthropic 更新 Claude Code，支持多项并发修复。",
        url: "https://x.com/claudedevs/status/1"
      },
      {
        queryId: "runtime-toolchain-change",
        title: "Node.js 24.10 发布，修复 HTTP 解析器漏洞",
        summary: "官方发布新版本并建议尽快升级。",
        url: "https://x.com/nodejs/status/2"
      },
      {
        queryId: "cloud-service-incident",
        title: "Cloudflare 欧美多地节点宕机",
        summary: "部分边缘网络请求报错，官方正在排查。",
        url: "https://x.com/cloudflare/status/3"
      },
      {
        queryId: "open-source-security",
        title: "Docker Sandboxes 曝严重漏洞",
        summary: "安全研究者披露第三方组件存在凭据窃取风险。",
        url: "https://x.com/sec/status/4"
      }
    ];
    for (const sample of samples) {
      const topic = topics.find((candidate) => candidate.queries.some((query) => query.id === sample.queryId))!;
      const query = topic.queries.find((candidate) => candidate.id === sample.queryId)!;
      const hit = projectNewsHit(
        {
          id: sample.queryId,
          title: sample.title,
          summary: sample.summary,
          url: sample.url,
          publishTime: "2026-12-08T10:00:00.000Z",
          rankPosition: 1
        },
        {
          topicId: topic.id,
          topicLabel: topic.label,
          sourcePolicy: topic.sourcePolicy,
          queryId: query.id,
          queryText: query.text,
          subjectAny: query.subjectAny,
          eventAny: query.eventAny,
          excludedAny: query.excludedAny
        },
        { tier: "unrated", rank: 4 }
      );
      expect(buildNewsStoriesWithAudit([hit], window).stories).toHaveLength(1);
    }
  });

  it("rejects duplicate topic ids and empty queries", () => {
    expect(() =>
      parseNewsTopics(
        JSON.stringify([
          {
            id: "technology",
            label: "科技",
            enabled: true,
            sourcePolicy: "authoritative",
            maxItems: 3,
            queries: [rawQuery("ai")]
          },
          {
            id: "technology",
            label: "重复",
            enabled: true,
            sourcePolicy: "official",
            maxItems: 3,
            queries: [rawQuery("policy")]
          }
        ])
      )
    ).toThrow(/duplicate.*technology/i);

    expect(() =>
      parseNewsTopics(
        JSON.stringify([
          {
            id: "technology",
            label: "科技",
            enabled: true,
            sourcePolicy: "authoritative",
            maxItems: 3,
            queries: [rawQuery("empty", "")]
          }
        ])
      )
    ).toThrow(/query/i);

    expect(() =>
      parseNewsTopics(
        JSON.stringify([
          {
            id: "technology",
            label: "科技",
            enabled: true,
            sourcePolicy: "authoritative",
            maxItems: 3,
            queries: [rawQuery("same"), rawQuery("same")]
          }
        ])
      )
    ).toThrow(/duplicate news query id/i);

    expect(() =>
      parseNewsTopics(
        JSON.stringify([
          {
            id: "technology",
            label: "科技",
            enabled: true,
            sourcePolicy: "authoritative",
            maxItems: 3,
            queries: [{ ...rawQuery("missing-event"), eventAny: [] }]
          }
        ])
      )
    ).toThrow(/eventAny.*non-empty/i);
  });

  it("bounds custom topic policies before they can fan out paid searches", () => {
    const queries = Array.from({ length: 9 }, (_, index) => rawQuery(`query-${index + 1}`));
    expect(() =>
      parseNewsTopics(
        JSON.stringify([
          {
            id: "technology",
            label: "科技",
            enabled: true,
            sourcePolicy: "authoritative",
            maxItems: 3,
            queries
          }
        ])
      )
    ).toThrow(/at most 8 queries/i);

    expect(() =>
      parseNewsTopics(
        JSON.stringify([
          {
            id: "technology",
            label: "科技",
            enabled: true,
            sourcePolicy: "authoritative",
            maxItems: 11,
            queries: [rawQuery("ai")]
          }
        ])
      )
    ).toThrow(/maxItems.*10/i);

    expect(() =>
      parseNewsTopics(
        JSON.stringify([
          {
            id: "technology",
            label: "科技",
            enabled: true,
            sourcePolicy: "authoritative",
            maxItems: 3,
            queries: [rawQuery("too-long", "a".repeat(101))]
          }
        ])
      )
    ).toThrow(/query 1 text.*100 characters/i);
  });
});

it("validates optional GLM query and trusted-source configuration", () => {
  const topic = {
    id: "tools",
    label: "Tools",
    icon: "x",
    enabled: true,
    sourcePolicy: "official",
    maxItems: 1,
    queries: [
      {
        id: "release",
        text: "TypeScript release",
        intent: "developer-change",
        subjectAny: ["TypeScript"],
        eventAny: ["release"],
        excludedAny: [],
        glm: { query: "TypeScript release", domains: ["devblogs.microsoft.com"] }
      }
    ]
  };
  expect(parseNewsTopics(JSON.stringify([topic]))[0]!.queries[0]!.glm?.domains).toEqual(["devblogs.microsoft.com"]);
  for (const domains of [[], ["https://example.com"], ["example.com/path"], ["host.local"], ["127.0.0.1"]]) {
    expect(() =>
      parseNewsTopics(
        JSON.stringify([{ ...topic, queries: [{ ...topic.queries[0], glm: { query: "release", domains } }] }])
      )
    ).toThrow(/glm domain/);
  }
});

it("rejects per-source queries that escape the configured domains or query limit", () => {
  const topic = {
    id: "test",
    label: "Test",
    sourcePolicy: "official",
    maxItems: 1,
    queries: [rawQuery("release")]
  };
  for (const sourceQueries of [{ "other.com": "release" }, { "example.com": "x".repeat(71) }]) {
    expect(() =>
      parseNewsTopics(
        JSON.stringify([
          {
            ...topic,
            queries: [
              {
                ...topic.queries[0],
                glm: { query: "release", domains: ["example.com"], sourceQueries }
              }
            ]
          }
        ])
      )
    ).toThrow(/source query/);
  }
});

function topicWith(query: ReturnType<typeof rawQuery> & { deepseek?: { queries: string[] } }) {
  return {
    id: "tools",
    label: "Tools",
    icon: "x",
    enabled: true,
    sourcePolicy: "news",
    maxItems: 1,
    queries: [query]
  };
}

it("parses optional DeepSeek supplement keywords with bounded length and count", () => {
  const query = {
    ...rawQuery("release"),
    deepseek: { queries: ["TypeScript release", "Node.js 发布"] }
  };
  expect(parseNewsTopics(JSON.stringify([{ ...topicWith(query) }]))[0]!.queries[0]!.deepseek).toEqual({
    queries: ["TypeScript release", "Node.js 发布"]
  });
  for (const queries of [[], ["a", "b", "c", "d", "e"], ["x".repeat(101)], ["  "]]) {
    expect(() => parseNewsTopics(JSON.stringify([{ ...topicWith({ ...query, deepseek: { queries } }) }]))).toThrow(
      /deepseek/
    );
  }
});
