import { Option, Schema } from "effect";

import { omitUndefined } from "../../kernel/index.js";
import { dailyAiAutomation } from "../products/daily-ai/automation.js";
import {
  createDailyAiToolExecutor,
  dailyAiToolDescriptor,
  RSS_SUMMARY_DAILY_AI_TOOL_ID
} from "../products/daily-ai/tool.js";
import { frontierAutomation } from "../products/frontier/automation.js";
import {
  frontierToolDescriptor,
  generateRivusIndustryBrief,
  RSS_SUMMARY_INDUSTRY_TOOL_ID,
  type RivusIndustryBriefResult
} from "../products/frontier/tool.js";
import { eveningNewsAutomation, noonNewsAutomation } from "../products/news/automation.js";
import {
  createNewsToolExecutor,
  newsToolDescriptor,
  RSS_SUMMARY_NEWS_TOOL_ID,
  type RivusNewsBriefOutput
} from "../products/news/tool.js";
import {
  createArticleResearchExecutor,
  researchToolDescriptor,
  type RivusArticleResearchResult
} from "../products/research/tool.js";
import { RSS_SUMMARY_RESEARCH_TOOL_ID } from "../products/shared/tool-ids.js";
import {
  prepareSubscriptionArguments,
  subscriptionDeliveryText,
  subscriptionsAutomation
} from "../products/subscriptions/automation.js";
import {
  createSubscriptionsToolExecutor,
  RSS_SUMMARY_TOOL_ID,
  subscriptionsToolDescriptor,
  type RivusDigestResult
} from "../products/subscriptions/tool.js";
import {
  automationPresentationForText,
  type RssAutomationPresentation,
  type RssAutomationPresentationKind
} from "../render/automation.js";

export { createCodexResetSchedule } from "./codex-reset.js";

/** Native Rivus v2 ToolDefinition contract (structurally compatible with `@rivus/agent` v2). */
export interface RivusScheduleToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly jsonSchema?: Readonly<Record<string, unknown>>;
  readonly prepareArguments?: (
    input: unknown,
    context: { readonly scheduleId: string; readonly occurrence: string }
  ) => unknown;
  readonly execute: (
    input: unknown,
    context: { readonly scheduleId: string; readonly occurrence: string }
  ) => Promise<unknown>;
}

/** Native Rivus v2 ScheduleDeliveryRule contract (structurally compatible with `@rivus/agent` v2). */
export type RivusScheduleDeliveryRule =
  | {
      readonly type: "router";
      readonly channelId: string;
      readonly target: Readonly<Record<string, string>>;
    }
  | {
      readonly type: "operation";
      readonly channelId: string;
      readonly target: Readonly<Record<string, string>>;
      readonly operation: string;
      readonly onInvalid: "retry" | "fail" | "fallback-text";
      readonly payloadSource:
        | { readonly type: "agent_json" }
        | {
            readonly type: "renderer";
            readonly render: (context: { readonly occurrence: string; readonly text: string }) => unknown;
          };
    };

/** Native Rivus v2 ScheduleJob contract (structurally compatible with `@rivus/agent` v2). */
export interface RivusScheduleJob {
  readonly id: string;
  readonly cron?: string;
  readonly timeZone?: string;
  readonly suppressPrefix?: string;
  readonly run: {
    readonly type: "pi_job";
    readonly systemPrompt?: string;
    readonly tools?: readonly RivusScheduleToolDefinition[];
    readonly toolOutput?: {
      readonly name: string;
      readonly text: (result: unknown) => string | undefined;
    };
  };
  readonly delivery: RivusScheduleDeliveryRule;
  readonly createInput: (context: { readonly occurrence: string }) => { readonly text: string };
}

export interface CreateRssSummarySchedulesOptions {
  readonly channelId?: string;
  readonly target?: Readonly<Record<string, string>>;
  readonly timeZone?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly dependencies?: {
    readonly generateDigest?: (input: unknown) => Promise<RivusDigestResult>;
    readonly generateNewsBrief?: (input: unknown) => Promise<RivusNewsBriefOutput>;
    readonly generateIndustryBrief?: (input: unknown) => Promise<RivusIndustryBriefResult>;
    readonly generateDailyAiDigest?: (input: unknown) => Promise<unknown>;
    readonly researchArticle?: (input: unknown) => Promise<RivusArticleResearchResult>;
  };
}

const RSS_SCHEDULE_SYSTEM_PROMPT =
  "严格遵循任务指定的 rss-summary Tool 协议。编辑阶段只能依据 Tool 返回的 evidence 生成结构化草稿，禁止补写事实；如果 render 返回 SUBSCRIPTION_SUMMARY_VALIDATION_FAILED、DAILY_AI_DRAFT_VALIDATION_FAILED 或 NEWS_DRAFT_VALIDATION_FAILED，依据错误原因修正无效条目并重新调用 render，最多重试两次；禁止回退到来源标题；若任务要求在无更新时返回抑制标记，则原样返回该标记，否则最终只原样返回 render 阶段或工具返回的 markdown。";

const SAFE_TOOL_NAMES: Readonly<Record<string, string>> = {
  [RSS_SUMMARY_TOOL_ID]: "rss_summary_generate_digest",
  [RSS_SUMMARY_DAILY_AI_TOOL_ID]: "rss_summary_generate_daily_ai_digest",
  [RSS_SUMMARY_NEWS_TOOL_ID]: "rss_summary_generate_news_brief",
  [RSS_SUMMARY_RESEARCH_TOOL_ID]: "rss_summary_research_article",
  [RSS_SUMMARY_INDUSTRY_TOOL_ID]: "rss_summary_generate_industry_brief"
};

function rewriteLegacyToolIds(text: string): string {
  let out = text;
  for (const [legacyId, safeName] of Object.entries(SAFE_TOOL_NAMES)) {
    out = out.replaceAll(legacyId, safeName);
  }
  return out;
}

const decodeRecord = Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.Unknown));
const decodeString = Schema.decodeUnknownOption(Schema.String);

function resolveDefaultTarget(env: Readonly<Record<string, string | undefined>>): Readonly<Record<string, string>> {
  const rawJson = env.RIVUS_SCHEDULE_TARGET_JSON?.trim();
  if (rawJson) {
    try {
      const parsed: unknown = JSON.parse(rawJson);
      const decoded = decodeRecord(parsed);
      if (Option.isSome(decoded)) {
        const entries = Object.entries(decoded.value).flatMap(([key, val]) => {
          const text = decodeString(val);
          return Option.isSome(text) && text.value.trim().length > 0 ? [[key, text.value] as const] : [];
        });
        if (entries.length > 0) {
          return Object.fromEntries(entries);
        }
      }
    } catch {
      // Ignore malformed JSON and fall back to explicit target env vars.
    }
  }
  const chatId = env.RIVUS_SCHEDULE_FEISHU_CHAT_ID?.trim();
  if (chatId) {
    return { chatId };
  }
  return {};
}

function escapeFeishuMarkdown(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll(/([\\`*_{}[\]|])/gu, "\\$1");
}

/**
 * Projects a channel-neutral `RssAutomationPresentation` into a Feishu Card 2.0 `{ card }` payload,
 * matching the exact typography, padding, dividers, and link styling of the legacy Rivus card renderer.
 */
export function renderRssPresentationToFeishuCard(
  presentation: RssAutomationPresentation,
  fallbackTitle = "定时简报"
): { readonly card: Readonly<Record<string, unknown>> } {
  const title = (presentation.title || fallbackTitle).trim().slice(0, 120);
  const elements: Record<string, unknown>[] = [];
  const nonEmptySections = presentation.sections.filter((section) => section.items.length > 0);

  const emptyStateNoticeLines =
    nonEmptySections.length === 0 && !presentation.summary && presentation.meta.length > 1
      ? presentation.meta.slice(1)
      : [];
  const headerMeta = emptyStateNoticeLines.length > 0 ? [presentation.meta[0]!] : presentation.meta;

  if (headerMeta.length > 0) {
    elements.push({
      margin: "0px 0px 4px 0px",
      tag: "div",
      text: {
        content: headerMeta.map(escapeFeishuMarkdown).join(" · "),
        tag: "lark_md",
        text_color: "grey",
        text_size: "notation"
      }
    });
    if (presentation.summary || nonEmptySections.length > 0 || emptyStateNoticeLines.length > 0) {
      elements.push({ tag: "hr" });
    }
  }

  for (const notice of emptyStateNoticeLines) {
    elements.push({
      content: escapeFeishuMarkdown(notice),
      tag: "markdown",
      text_size: "normal"
    });
  }

  if (presentation.summary) {
    const heading = presentation.kind === "subscriptions" ? "先看这两条" : "今日概览";
    const summaryText = presentation.summary.trim();
    elements.push({
      content: summaryText === heading ? `**${heading}**` : `**${heading}**\n\n${escapeFeishuMarkdown(summaryText)}`,
      tag: "markdown",
      text_size: "normal"
    });
  }

  nonEmptySections.forEach((section, index) => {
    if (presentation.summary || index > 0) {
      elements.push({ tag: "hr" });
    }
    elements.push({
      content: `**${escapeFeishuMarkdown(section.title)}**`,
      margin: "8px 0px 2px 0px",
      tag: "markdown",
      text_size: "heading"
    });
    for (const item of section.items) {
      const sources = item.sources
        .filter((source) => /^https?:\/\//iu.test(source.url))
        .map((source) => `[${escapeFeishuMarkdown(source.label)} ↗](${source.url})`)
        .join(" ");
      const note = item.note ? `\n<font color='grey'>${escapeFeishuMarkdown(item.note)}</font>` : "";
      const headline = escapeFeishuMarkdown(item.headline);
      elements.push({
        content: `• ${headline}${sources ? ` ${sources}` : ""}${note}`,
        margin: "8px 0px 0px 0px",
        tag: "markdown",
        text_size: "normal"
      });
    }
  });

  if (elements.length === 0) {
    throw new Error("RSS presentation contains no renderable elements");
  }

  if (presentation.footnote) {
    elements.push(
      { tag: "hr" },
      {
        tag: "div",
        text: {
          content: escapeFeishuMarkdown(presentation.footnote),
          tag: "lark_md",
          text_color: "grey",
          text_size: "notation"
        }
      }
    );
  }

  elements.push({
    margin: "12px 0px 0px 0px",
    tag: "div",
    text: {
      content: "Rivus",
      tag: "lark_md",
      text_align: "right",
      text_color: "grey",
      text_size: "notation"
    }
  });

  return {
    card: {
      body: {
        direction: "vertical",
        elements,
        padding: "14px 14px 14px 14px",
        vertical_spacing: "small"
      },
      config: { update_multi: true },
      header: {
        padding: "12px 14px 12px 14px",
        template: "blue",
        title: { content: title, tag: "plain_text" }
      },
      schema: "2.0"
    }
  };
}

function asJsonSchema(value: unknown): Readonly<Record<string, unknown>> | undefined {
  return Option.getOrUndefined(decodeRecord(value));
}

function buildTool(
  legacyId: string,
  descriptor: { readonly description: string; readonly inputSchema?: unknown },
  execute: (input: unknown) => Promise<unknown>
): RivusScheduleToolDefinition {
  const jsonSchema = asJsonSchema(descriptor.inputSchema);
  return omitUndefined({
    name: SAFE_TOOL_NAMES[legacyId]!,
    description: descriptor.description,
    jsonSchema,
    execute: (input: unknown) => execute(input)
  });
}

/** Creates native Rivus v2 `ScheduleJob` declarations for all `rss-summary` scheduled digests. */
export function createRssSummarySchedules(options: CreateRssSummarySchedulesOptions = {}): {
  readonly jobs: readonly RivusScheduleJob[];
} {
  const env = options.env ?? process.env;
  const channelId = options.channelId ?? (env.RIVUS_SCHEDULE_CHANNEL_ID?.trim() || "feishu");
  const target = options.target ?? resolveDefaultTarget(env);
  const timeZone = options.timeZone ?? "Asia/Shanghai";
  const deps = options.dependencies ?? {};

  const executeDigest = createSubscriptionsToolExecutor(omitUndefined({ generateDigest: deps.generateDigest }));
  const executeDailyAi = deps.generateDailyAiDigest ?? createDailyAiToolExecutor();
  const executeNews = deps.generateNewsBrief ?? createNewsToolExecutor();
  const executeResearch = deps.researchArticle ?? createArticleResearchExecutor();
  const executeIndustry = deps.generateIndustryBrief ?? generateRivusIndustryBrief;

  const subscriptionsTool = {
    ...buildTool(RSS_SUMMARY_TOOL_ID, subscriptionsToolDescriptor, executeDigest),
    prepareArguments: prepareSubscriptionArguments
  };
  const dailyAiTool = buildTool(RSS_SUMMARY_DAILY_AI_TOOL_ID, dailyAiToolDescriptor, executeDailyAi);
  const newsTool = buildTool(RSS_SUMMARY_NEWS_TOOL_ID, newsToolDescriptor, executeNews);
  const researchTool = buildTool(RSS_SUMMARY_RESEARCH_TOOL_ID, researchToolDescriptor, executeResearch);
  const industryTool = buildTool(RSS_SUMMARY_INDUSTRY_TOOL_ID, frontierToolDescriptor, executeIndustry);

  const makeDelivery = (kind: RssAutomationPresentationKind, fallbackTitle: string): RivusScheduleDeliveryRule =>
    channelId === "feishu"
      ? {
          type: "operation",
          channelId,
          target,
          operation: "send_card",
          onInvalid: "fallback-text",
          payloadSource: {
            type: "renderer",
            render: ({ text }) =>
              renderRssPresentationToFeishuCard(automationPresentationForText(text, kind), fallbackTitle)
          }
        }
      : { type: "router", channelId, target };

  const subTemplate = subscriptionsAutomation("rss-digest");
  const aiTemplate = dailyAiAutomation("rss-digest");
  const noonTemplate = noonNewsAutomation("rss-digest");
  const eveningTemplate = eveningNewsAutomation("rss-digest");
  const industryTemplate = frontierAutomation("rss-digest");

  const jobs: readonly RivusScheduleJob[] = [
    {
      id: "morning-feed-digest",
      cron: "0 9 * * *",
      timeZone,
      suppressPrefix: "RIVUS_AUTOMATION_SUPPRESSED:",
      run: {
        type: "pi_job",
        systemPrompt: RSS_SCHEDULE_SYSTEM_PROMPT,
        tools: [subscriptionsTool, researchTool],
        toolOutput: { name: subscriptionsTool.name, text: subscriptionDeliveryText }
      },
      delivery: makeDelivery("subscriptions", "我的订阅"),
      createInput: ({ occurrence }) => ({ text: rewriteLegacyToolIds(subTemplate.createInput({ occurrence }).text) })
    },
    {
      id: "daily-ai-digest",
      cron: "10 9 * * *",
      timeZone,
      suppressPrefix: "RIVUS_AUTOMATION_SUPPRESSED:",
      run: { type: "pi_job", systemPrompt: RSS_SCHEDULE_SYSTEM_PROMPT, tools: [dailyAiTool] },
      delivery: makeDelivery("daily-ai", "Daily AI Digest"),
      createInput: ({ occurrence }) => ({ text: rewriteLegacyToolIds(aiTemplate.createInput({ occurrence }).text) })
    },
    {
      id: "noon-news-brief",
      cron: "30 12 * * *",
      timeZone,
      suppressPrefix: "RIVUS_AUTOMATION_SUPPRESSED:",
      run: { type: "pi_job", systemPrompt: RSS_SCHEDULE_SYSTEM_PROMPT, tools: [newsTool] },
      delivery: makeDelivery("news", "午间新闻简报"),
      createInput: ({ occurrence }) => ({ text: rewriteLegacyToolIds(noonTemplate.createInput({ occurrence }).text) })
    },
    {
      id: "evening-news-brief",
      cron: "0 19 * * *",
      timeZone,
      suppressPrefix: "RIVUS_AUTOMATION_SUPPRESSED:",
      run: { type: "pi_job", systemPrompt: RSS_SCHEDULE_SYSTEM_PROMPT, tools: [newsTool] },
      delivery: makeDelivery("news", "晚间新闻简报"),
      createInput: ({ occurrence }) => ({
        text: rewriteLegacyToolIds(eveningTemplate.createInput({ occurrence }).text)
      })
    },
    {
      id: "daily-industry-brief",
      cron: "30 9 * * *",
      timeZone,
      suppressPrefix: "RIVUS_AUTOMATION_SUPPRESSED:",
      run: { type: "pi_job", systemPrompt: RSS_SCHEDULE_SYSTEM_PROMPT, tools: [industryTool] },
      delivery: makeDelivery("industry", "行业前沿简报"),
      createInput: ({ occurrence }) => ({
        text: rewriteLegacyToolIds(industryTemplate.createInput({ occurrence }).text)
      })
    }
  ];

  return { jobs };
}

export const jobs: readonly RivusScheduleJob[] = createRssSummarySchedules().jobs;
