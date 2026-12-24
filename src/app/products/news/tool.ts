import type { RivusToolDescriptor } from "@rivus/agent";

import { generateRivusNewsBrief, type RivusNewsBriefOutput, type RivusNewsBriefResult } from "./flow.js";
import { newsView } from "../../render/layouts/news.js";
import { renderViewMarkdown } from "../../render/markdown.js";
import { createRivusNewsExecutor } from "../../rivus/news-phase.js";
import { runPluginEffect } from "../../runtime.js";

export const RSS_SUMMARY_NEWS_TOOL_ID = "rss-summary/generate-news-brief";
export type { RivusNewsBriefOutput };

export const newsEditorialPolicy = [
  "全部标题、摘要、来源名必须使用简体中文；外文可靠来源须翻译并重写为简体中文，但保留业界通用英文品牌与模型/技术专名（如 OpenAI、Claude Opus/Sonnet、Gemini Helium、Cloudflare、GitHub、Bun、CVE 编号），不要强行生硬意译或音译；低质量/无关/旧闻直接舍弃；",
  "标题采用陈述句、「主语 + 做了什么 + 一个关键数字或影响」，目标 20–35 字（最多 60 字），禁用问号/感叹号式标题党，不照搬原文或站内栏目名；",
  "摘要用一句干练简体中文交代核心影响或事实（不超过 90 字），不照搬 `# 标题`、`来源:`、`举报`、`浏览数` 等抓取原文噪声；",
  "来源名使用中文常见叫法（如 数字今日、IT之家、网易、至顶网、同花顺、Cloudflare 状态页、GitHub 官方、OpenAI 官方、律动），禁止韩文/日文/纯英文原名与域名后缀；",
  "同一事件的多篇报道必须合并为一条，优先引用一手官方或权威媒体，按主题 maxItems 与总计不超过 8 条筛选；文档页更新、教程文、旧版本回顾、股指行情一律不选；若无值得推送的新闻，返回空数组 []。"
].join("\n");

function withNewsMarkdown(result: RivusNewsBriefResult): RivusNewsBriefOutput {
  return {
    ...result,
    markdown: renderViewMarkdown(
      newsView({
        day: result.day,
        edition: result.edition,
        generatedAt: result.generatedAt,
        stories: result.stories,
        topics: result.topics,
        warnings: result.warnings,
        sourceStatus: result.sourceStatus,
        windowLabel: result.windowLabel,
        timezoneOffset: process.env.FEED_TIMEZONE_OFFSET ?? "+08:00"
      })
    )
  };
}

/** Legacy single-phase news Tool executor: run the brief flow and attach rendered Markdown. */
export async function executeNewsBrief(input: unknown): Promise<RivusNewsBriefOutput> {
  return withNewsMarkdown(await runPluginEffect(generateRivusNewsBrief(input)));
}

/** Default news Tool executor supporting both legacy single-phase and two-phase collect/render calls. */
export function createNewsToolExecutor() {
  return createRivusNewsExecutor();
}

export const newsToolDescriptor: Pick<
  RivusToolDescriptor,
  "description" | "digest" | "idempotency" | "inputSchema" | "risk" | "version"
> = {
  description: "Generate a read-only noon or evening Markdown news brief from bounded, configured news searches",
  digest: "sha256:rss-summary-generate-news-brief-v4",

  idempotency: "none",
  inputSchema: {
    additionalProperties: false,
    properties: {
      draft: {
        description:
          "Simplified-Chinese editorial Array<{topicId, headline, summary, sourceName, refs}> produced only from collect evidence; required for render; [] when no worthwhile news",
        items: {
          additionalProperties: false,
          properties: {
            headline: {
              description: "Simplified Chinese declarative sentence, at most 60 characters",
              maxLength: 60,
              type: "string"
            },
            refs: {
              description: "Exact evidence.id values from collect, never URLs",
              items: { type: "string" },
              minItems: 1,
              type: "array"
            },
            sourceName: {
              description: "Concise Simplified Chinese source name, at most 24 characters",
              maxLength: 24,
              type: "string"
            },
            summary: {
              description: "Concise Simplified Chinese summary, at most 120 characters",
              maxLength: 120,
              type: "string"
            },
            topicId: { minLength: 1, type: "string" }
          },
          required: ["topicId", "headline", "summary", "sourceName", "refs"],
          type: "object"
        },
        type: "array"
      },
      edition: { enum: ["noon", "evening"], type: "string" },
      occurrence: {
        description: "Scheduled occurrence as an ISO date-time",
        format: "date-time",
        type: "string"
      },
      phase: { enum: ["collect", "render"], type: "string" },
      reportedUrls: {
        type: "array",
        maxItems: 1000,
        items: { type: "string" },
        description: "URLs confirmed delivered; suppress duplicates during catch-up"
      },
      since: {
        type: "string",
        format: "date-time",
        description: "Optional catch-up start, at most 72 hours before occurrence"
      }
    },
    required: ["edition", "occurrence"],
    type: "object"
  },
  risk: "observe",
  version: "1.2.0"
};
