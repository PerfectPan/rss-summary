import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assertRivusPluginConforms } from "@rivus/agent/testing";
import type {
  RivusAgentProfile,
  RivusAutomationTemplate,
  RivusPluginRegistry,
  RivusToolDescriptor,
  RivusToolExecutionContext
} from "@rivus/agent";
import { describe, expect, it, vi } from "vite-plus/test";

import rssSummaryPlugin, {
  createRssSummaryPlugin,
  RSS_SUMMARY_DAILY_AI_AUTOMATION_ID,
  RSS_SUMMARY_DAILY_AI_TOOL_ID,
  RSS_SUMMARY_EVENING_AUTOMATION_ID,
  RSS_SUMMARY_INDUSTRY_AUTOMATION_ID,
  RSS_SUMMARY_INDUSTRY_TOOL_ID,
  RSS_SUMMARY_MORNING_AUTOMATION_ID,
  RSS_SUMMARY_NEWS_TOOL_ID,
  RSS_SUMMARY_NOON_AUTOMATION_ID,
  RSS_SUMMARY_PROFILE_ID,
  RSS_SUMMARY_RESEARCH_TOOL_ID,
  RSS_SUMMARY_TOOL_ID
} from "./plugin.js";
import type { RssAutomationPresentation } from "../render/automation.js";
import { resolveHostPresentationAdapter } from "./profile.js";

function presentationTemplate(template: RivusAutomationTemplate): RivusAutomationTemplate & {
  createPresentation(output: { occurrence: string; text: string }): RssAutomationPresentation;
} {
  if (!("createPresentation" in template)) {
    throw new Error("Automation presentation adapter is missing");
  }
  return template as RivusAutomationTemplate & {
    createPresentation(output: { occurrence: string; text: string }): RssAutomationPresentation;
  };
}

function register(plugin: { register(registry: RivusPluginRegistry): void }): {
  automations: Map<string, RivusAutomationTemplate>;
  profile: RivusAgentProfile;
  tools: Map<string, RivusToolDescriptor>;
} {
  const profiles: RivusAgentProfile[] = [];
  const tools: RivusToolDescriptor[] = [];
  const automations: RivusAutomationTemplate[] = [];
  plugin.register({
    registerAgentProfile: (profile) => profiles.push(profile),
    registerAutomation: (automation) => automations.push(automation),
    registerSkill: () => undefined,
    registerTool: (tool) => tools.push(tool)
  });
  if (!profiles[0] || !tools[0] || !automations[0]) {
    throw new Error("Plugin registration is incomplete");
  }
  return {
    automations: new Map(automations.map((automation) => [automation.id, automation])),
    profile: profiles[0],
    tools: new Map(tools.map((tool) => [tool.id, tool]))
  };
}

function executionContext(toolId = RSS_SUMMARY_TOOL_ID): RivusToolExecutionContext {
  return {
    agentId: "rss-digest",
    callId: "call-1",
    instanceId: "rss-digest:cli",
    policyEpoch: 1,
    runId: "run-1",
    sessionKey: "local:rss-digest:test",
    toolId,
    toolVersion: "1.0.0"
  };
}

describe("rss-summary Rivus Plugin", () => {
  it("conforms as an external Plugin with five narrow read-only Tools", async () => {
    await expect(
      assertRivusPluginConforms({
        deployment: {
          agentId: "rss-digest",
          endpointIds: [],
          pluginId: "rss-summary",
          profileId: RSS_SUMMARY_PROFILE_ID,
          skills: { allow: [] },
          tools: {
            allow: [
              RSS_SUMMARY_TOOL_ID,
              RSS_SUMMARY_DAILY_AI_TOOL_ID,
              RSS_SUMMARY_RESEARCH_TOOL_ID,
              RSS_SUMMARY_NEWS_TOOL_ID,
              RSS_SUMMARY_INDUSTRY_TOOL_ID
            ]
          }
        },
        plugin: rssSummaryPlugin
      })
    ).resolves.toMatchObject({
      pluginId: "rss-summary",
      profileId: RSS_SUMMARY_PROFILE_ID,
      toolIds: [
        RSS_SUMMARY_DAILY_AI_TOOL_ID,
        RSS_SUMMARY_INDUSTRY_TOOL_ID,
        RSS_SUMMARY_NEWS_TOOL_ID,
        RSS_SUMMARY_RESEARCH_TOOL_ID,
        RSS_SUMMARY_TOOL_ID
      ].sort()
    });
  });

  it("delegates Tool execution to the rss-summary application adapter", async () => {
    const generateDigest = vi.fn<
      () => Promise<{
        candidateCount: number;
        generatedAt: string;
        markdown: string;
        paperCandidateCount: number;
        windowLabel: string;
      }>
    >(async () => ({
      candidateCount: 1,
      generatedAt: "2026-07-17T02:00:00.000Z",
      markdown: "# Feed Digest\n",
      paperCandidateCount: 0,
      windowLabel: "2026-07-17 +08:00"
    }));
    const registrations = register(createRssSummaryPlugin({ generateDigest }));
    const tool = registrations.tools.get(RSS_SUMMARY_TOOL_ID)!;

    const result = await tool
      .createExecutor({
        toolId: RSS_SUMMARY_TOOL_ID,
        toolVersion: "1.0.0"
      })
      .execute({ day: "2026-07-17", onlyNew: true }, executionContext());

    expect(generateDigest).toHaveBeenCalledWith({ day: "2026-07-17", onlyNew: true });
    expect(result).toMatchObject({ candidateCount: 1, markdown: "# Feed Digest\n" });
    expect(tool.risk).toBe("observe");
  });

  it("delegates news Tool execution to the bounded Doubao search adapter", async () => {
    const generateNewsBrief = vi.fn<
      () => Promise<{
        audit: {
          queries: never[];
          counts: {
            fetched: number;
            acceptedHits: number;
            rejectedHits: number;
            canonicalDuplicates: number;
            deduplicatedStories: number;
            selectedStories: number;
            duplicateTitleStories: number;
            topicQuotaFilteredStories: number;
            briefCapFilteredStories: number;
          };
        };
        day: string;
        edition: "noon";
        generatedAt: string;
        itemCount: number;
        markdown: string;
        warnings: never[];
        windowLabel: string;
        stories: never[];
        topics: never[];
      }>
    >(async () => ({
      audit: {
        queries: [],
        counts: {
          fetched: 0,
          acceptedHits: 0,
          rejectedHits: 0,
          canonicalDuplicates: 0,
          deduplicatedStories: 0,
          selectedStories: 0,
          duplicateTitleStories: 0,
          topicQuotaFilteredStories: 0,
          briefCapFilteredStories: 0
        }
      },
      day: "2026-07-29",
      edition: "noon" as const,
      generatedAt: "2026-07-29T04:30:00.000Z",
      itemCount: 2,
      markdown: "# 午间热点 · 2026-07-29\n",
      warnings: [],
      windowLabel: "00:00–12:30",
      stories: [],
      topics: []
    }));
    const registrations = register(createRssSummaryPlugin({ generateNewsBrief }));
    const tool = registrations.tools.get(RSS_SUMMARY_NEWS_TOOL_ID)!;

    const result = await tool
      .createExecutor({
        toolId: RSS_SUMMARY_NEWS_TOOL_ID,
        toolVersion: "1.1.0"
      })
      .execute({ edition: "noon", occurrence: "2026-07-29T04:30:00.000Z" }, executionContext(RSS_SUMMARY_NEWS_TOOL_ID));

    expect(generateNewsBrief).toHaveBeenCalledWith({
      edition: "noon",
      occurrence: "2026-07-29T04:30:00.000Z"
    });
    expect(result).toMatchObject({ itemCount: 2, markdown: "# 午间热点 · 2026-07-29\n" });
    expect(tool.risk).toBe("observe");
  });

  it("delegates article research to the bounded page extractor", async () => {
    const researchArticle = vi.fn<
      () => Promise<{
        content: string;
        fetchedUrl: string;
        ref: string;
        retrievedAt: string;
        status: "ok";
        title: string;
        url: string;
        tool: "article-research";
      }>
    >(async () => ({
      content: "正文内容足够长，用于验证 Agent 会拿到真正的文章内容，而不是 RSS 宣传语。",
      fetchedUrl: "https://example.com/article",
      ref: "article:1",
      retrievedAt: "2026-07-29T04:30:00.000Z",
      status: "ok" as const,
      title: "Useful article",
      url: "https://example.com/article",
      tool: "article-research" as const
    }));
    const registrations = register(createRssSummaryPlugin({ researchArticle }));
    const tool = registrations.tools.get(RSS_SUMMARY_RESEARCH_TOOL_ID)!;

    const result = await tool
      .createExecutor({
        toolId: RSS_SUMMARY_RESEARCH_TOOL_ID,
        toolVersion: "1.0.0"
      })
      .execute(
        { ref: "article:1", url: "https://example.com/article" },
        executionContext(RSS_SUMMARY_RESEARCH_TOOL_ID)
      );

    expect(researchArticle).toHaveBeenCalledWith({
      ref: "article:1",
      url: "https://example.com/article"
    });
    expect(result).toMatchObject({ ref: "article:1", status: "ok", title: "Useful article" });
    expect(tool.risk).toBe("observe");
  });

  it("uses the Node process environment when the Host invokes the packaged news Tool", async () => {
    const directory = await mkdtemp(join(tmpdir(), "news-plugin-budget-"));
    vi.stubEnv("DOUBAO_SEARCH_API_KEY", "runtime-key");
    vi.stubEnv("FEED_TIMEZONE_OFFSET", "+08:00");
    // The request count below describes the default Doubao-only path, so pin it
    // instead of inheriting an ambient hybrid/combined mode or GLM credentials.
    vi.stubEnv("NEWS_SEARCH_MODE", "doubao");
    vi.stubEnv("GLM_CODING_API_KEY", "");
    vi.stubEnv("NEWS_SEARCH_STATE_FILE", join(directory, "budget.json"));
    const fetch = vi.fn<(_url: string | URL | Request, _init?: RequestInit) => Promise<Response>>(
      async (_url: string | URL | Request, _init?: RequestInit) =>
        new Response(JSON.stringify({ ResponseMetadata: {}, Result: { WebResults: [] } }), {
          status: 200
        })
    );
    vi.stubGlobal("fetch", fetch);

    try {
      const registrations = register(rssSummaryPlugin);
      const tool = registrations.tools.get(RSS_SUMMARY_NEWS_TOOL_ID)!;
      const result = await tool
        .createExecutor({
          toolId: RSS_SUMMARY_NEWS_TOOL_ID,
          toolVersion: "1.1.0"
        })
        .execute(
          { edition: "evening", occurrence: "2026-07-29T11:00:00.000Z" },
          executionContext(RSS_SUMMARY_NEWS_TOOL_ID)
        );

      expect(result).toMatchObject({ edition: "evening", itemCount: 0 });
      expect(fetch).toHaveBeenCalledTimes(4);
      expect(fetch.mock.calls[0]?.[1]?.headers).toMatchObject({
        Authorization: "Bearer runtime-key"
      });
    } finally {
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("delegates industry Tool execution to the first-party source adapter", async () => {
    const generateIndustryBrief = vi.fn<
      () => Promise<{
        candidateCount: number;
        generatedAt: string;
        markdown: string;
        paperCandidateCount: number;
      }>
    >(async () => ({
      candidateCount: 3,
      generatedAt: "2026-08-09T01:00:00.000Z",
      markdown: "# 行业简报 · 2026-08-09\n",
      paperCandidateCount: 1
    }));
    const registrations = register(createRssSummaryPlugin({ generateIndustryBrief }));
    const tool = registrations.tools.get(RSS_SUMMARY_INDUSTRY_TOOL_ID)!;

    const result = await tool
      .createExecutor({
        toolId: RSS_SUMMARY_INDUSTRY_TOOL_ID,
        toolVersion: "1.1.0"
      })
      .execute({ occurrence: "2026-08-09T01:00:00.000Z" }, executionContext(RSS_SUMMARY_INDUSTRY_TOOL_ID));

    expect(generateIndustryBrief).toHaveBeenCalledWith({ occurrence: "2026-08-09T01:00:00.000Z" });
    expect(result).toMatchObject({
      candidateCount: 3,
      markdown: "# 行业简报 · 2026-08-09\n",
      paperCandidateCount: 1
    });
    expect(tool.risk).toBe("observe");
  });

  it("keeps subscriptions and Daily AI as separate Automations with exact Tool grants", () => {
    const registrations = register(rssSummaryPlugin);
    const occurrence = "2026-07-29T04:30:00.000Z";
    const morning = registrations.automations.get(RSS_SUMMARY_MORNING_AUTOMATION_ID)!;
    const dailyAi = registrations.automations.get(RSS_SUMMARY_DAILY_AI_AUTOMATION_ID)!;
    const noon = registrations.automations.get(RSS_SUMMARY_NOON_AUTOMATION_ID)!;
    const evening = registrations.automations.get(RSS_SUMMARY_EVENING_AUTOMATION_ID)!;
    const industry = registrations.automations.get(RSS_SUMMARY_INDUSTRY_AUTOMATION_ID)!;

    expect(registrations.profile.tools.allow).toEqual([
      RSS_SUMMARY_TOOL_ID,
      RSS_SUMMARY_DAILY_AI_TOOL_ID,
      RSS_SUMMARY_RESEARCH_TOOL_ID,
      RSS_SUMMARY_NEWS_TOOL_ID,
      RSS_SUMMARY_INDUSTRY_TOOL_ID
    ]);
    expect(registrations.automations).toHaveLength(5);
    expect(morning.requestedToolIds).toEqual([RSS_SUMMARY_TOOL_ID, RSS_SUMMARY_RESEARCH_TOOL_ID]);
    expect(dailyAi.requestedToolIds).toEqual([RSS_SUMMARY_DAILY_AI_TOOL_ID]);
    expect(noon.requestedToolIds).toEqual([RSS_SUMMARY_NEWS_TOOL_ID]);
    expect(evening.requestedToolIds).toEqual([RSS_SUMMARY_NEWS_TOOL_ID]);
    expect(industry.requestedToolIds).toEqual([RSS_SUMMARY_INDUSTRY_TOOL_ID]);
    expect(morning.createInput({ occurrence }).text).toContain(RSS_SUMMARY_TOOL_ID);
    expect(morning.createInput({ occurrence }).text).toContain('"window":"previous-calendar-day"');
    expect(morning.createInput({ occurrence }).text).toContain('"onlyNew":true');
    expect(morning.createInput({ occurrence }).text).toContain('"phase":"collect"');
    expect(morning.createInput({ occurrence }).text).toContain('"phase":"select"');
    expect(morning.createInput({ occurrence }).text).toContain('"phase":"render"');
    expect(morning.createInput({ occurrence }).text).toContain("第二轮 AI 精选");
    expect(morning.createInput({ occurrence }).text).toContain("RIVUS_AUTOMATION_SUPPRESSED");
    expect(morning.createInput({ occurrence }).text).toContain("summaryPolicy=none");
    expect(morning.createInput({ occurrence }).text).toContain(RSS_SUMMARY_RESEARCH_TOOL_ID);
    expect(morning.createInput({ occurrence }).text).toContain('mode:"auto"');
    const dailyAiPrompt = dailyAi.createInput({ occurrence }).text;
    expect(dailyAiPrompt).toContain(RSS_SUMMARY_DAILY_AI_TOOL_ID);
    expect(dailyAiPrompt).toContain('"phase":"collect"');
    expect(dailyAiPrompt).toContain('"phase":"render"');
    expect(dailyAiPrompt).toContain("仅依据 evidence 写作");
    expect(dailyAiPrompt).toContain("自主筛选、去重、归类并生成结构化草稿");
    expect(dailyAiPrompt).toContain("指定时间窗口内的候选内容");
    expect(dailyAiPrompt).toContain("根据错误信息修正对应条目并重试，最多两次");
    expect(dailyAiPrompt).toContain("最终回复只包含该字段内容");
    expect(dailyAiPrompt).toContain("不描述执行步骤、调用结果或校验过程");
    expect(dailyAiPrompt).toContain("不添加任何说明或代码围栏");
    expect(dailyAiPrompt).not.toContain("第一个字符必须是 #");
    expect(morning.createInput({ occurrence }).text).toContain("对齐 Daily AI Digest");
    expect(noon.createInput({ occurrence }).text).toContain('"edition":"noon"');
    expect(noon.createInput({ occurrence }).text).toContain('"phase":"collect"');
    expect(noon.createInput({ occurrence }).text).toContain('"phase":"render"');
    expect(noon.createInput({ occurrence }).text).toContain("简体中文");
    expect(evening.createInput({ occurrence }).text).toContain('"edition":"evening"');
    expect(evening.createInput({ occurrence }).text).toContain('"phase":"collect"');
    expect(evening.createInput({ occurrence }).text).toContain('"phase":"render"');
    expect(industry.createInput({ occurrence }).text).toContain('"onlyNew":true');
    expect(noon.createInput({ occurrence }).text).toContain("原样返回");
    expect(
      presentationTemplate(dailyAi).createPresentation({
        occurrence,
        text: "# Daily AI Digest · 2026-07-29\n\n1 条可信动态\n\n## 模型发布\n\n1. 新模型上线 [↗ #1](https://example.test/model)"
      })
    ).toMatchObject({
      schemaVersion: 2,
      sections: [{ items: [{ headline: "新模型上线" }], title: "模型发布" }]
    });
  });

  it("adapts automation presentations across v2, v1, legacy, and unknown host decoders", () => {
    const registrations = register(rssSummaryPlugin);
    const dailyAi = registrations.automations.get(RSS_SUMMARY_DAILY_AI_AUTOMATION_ID)!;
    const sample = {
      occurrence: "2026-07-29T04:30:00.000Z",
      text: "# Daily AI Digest · 2026-07-29\n\n1 条可信动态\n\n## 模型发布\n\n1. 新模型上线 [↗ #1](https://example.test/model)"
    };
    const v2 = resolveHostPresentationAdapter((value) => {
      if ((value as { schemaVersion?: number }).schemaVersion !== 2) {
        throw new Error("expected v2");
      }
      return value;
    })(dailyAi);
    expect(presentationTemplate(v2).createPresentation(sample).schemaVersion).toBe(2);

    const v1 = resolveHostPresentationAdapter((value) => {
      if ((value as { schemaVersion?: number }).schemaVersion !== 1) {
        throw new Error("expected v1");
      }
      return value;
    })(dailyAi);
    expect(presentationTemplate(v1).createPresentation(sample).schemaVersion).toBe(1);

    const legacy = resolveHostPresentationAdapter(undefined)(dailyAi);
    expect(presentationTemplate(legacy).createPresentation(sample).schemaVersion).toBe(1);

    const future = resolveHostPresentationAdapter(() => {
      throw new Error("unsupported schema");
    })(dailyAi);
    expect(future.createPresentation).toBeUndefined();
  });
});
