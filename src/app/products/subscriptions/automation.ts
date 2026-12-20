import type { RivusAutomationTemplate } from "@rivus/agent";
import { Option, Schema } from "effect";

import { subscriptionSummaryMaxLength } from "../../../editorial/index.js";
import { automationPresentationForText, type RssAutomationPresentation } from "../../render/automation.js";
import { RSS_SUMMARY_RESEARCH_TOOL_ID } from "../shared/tool-ids.js";
import { RSS_SUMMARY_TOOL_ID } from "./tool.js";

export const RSS_SUMMARY_MORNING_AUTOMATION_ID = "rss-summary/morning-feed-digest";
export const RSS_SUMMARY_AUTOMATION_SUPPRESSED = "RIVUS_AUTOMATION_SUPPRESSED: no high-value subscription updates";

const zhSentenceSegmenter = new Intl.Segmenter("zh", { granularity: "sentence" });

const decodeRecord = Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.Unknown));
const decodeDraftList = Schema.decodeUnknownOption(Schema.Array(Schema.Unknown));
const decodeDraftItem = Schema.decodeUnknownOption(
  Schema.StructWithRest(Schema.Struct({ summary: Schema.String }), [Schema.Record(Schema.String, Schema.Unknown)])
);

function subscriptionRequest(occurrence: string) {
  return { occurrence, window: "previous-calendar-day", onlyNew: true, rssOnly: false };
}

function completeSentences(summary: string): string {
  if (Array.from(summary).length <= subscriptionSummaryMaxLength) {
    return summary;
  }
  let prefix = "";
  for (const { index, segment } of zhSentenceSegmenter.segment(summary)) {
    const candidate = summary.slice(0, index + segment.length).trimEnd();
    // A newline or end of input can also end a segment. Never pass a fragment as a repaired sentence.
    if (
      Array.from(candidate).length > subscriptionSummaryMaxLength ||
      !/[。！？.!?][\p{Pe}\p{Pf}"']*$/u.test(candidate)
    ) {
      break;
    }
    prefix = candidate;
  }
  return prefix || summary;
}

export function prepareSubscriptionArguments(value: unknown, { occurrence }: { occurrence: string }): unknown {
  const decoded = decodeRecord(value);
  if (Option.isNone(decoded)) {
    return value;
  }
  const { day: _day, ...input } = decoded.value;
  if (input.phase === "render") {
    const draft = decodeDraftList(input.draft);
    if (Option.isSome(draft)) {
      return {
        ...input,
        draft: draft.value.map((item) => {
          const entry = decodeDraftItem(item);
          return Option.isSome(entry) ? { ...entry.value, summary: completeSentences(entry.value.summary) } : item;
        }),
        ...subscriptionRequest(occurrence)
      };
    }
  }
  return { ...input, ...subscriptionRequest(occurrence) };
}

const decodeRender = Schema.decodeUnknownOption(
  Schema.Struct({
    phase: Schema.Literal("render"),
    selectedCount: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
    markdown: Schema.String
  })
);

export function subscriptionDeliveryText(result: unknown): string | undefined {
  const rendered = decodeRender(result);
  if (Option.isNone(rendered)) {
    return undefined;
  }
  return rendered.value.selectedCount === 0 ? RSS_SUMMARY_AUTOMATION_SUPPRESSED : rendered.value.markdown;
}

/** Automation presentations reuse the subscriptions renderer's section titles. */
const subscriptionsPresentation = (text: string): RssAutomationPresentation =>
  automationPresentationForText(text, "subscriptions");

export function subscriptionsAutomation(profileId: string): RivusAutomationTemplate & {
  createPresentation(output: { occurrence: string; text: string }): RssAutomationPresentation;
} {
  return {
    createInput: ({ occurrence }) => ({
      text: `请严格按顺序完成“我的订阅”。select 和 render 沿用 collect 的 occurrence、window、onlyNew 和 rssOnly，不传 day（与 occurrence 互斥）。
1. 调用 ${RSS_SUMMARY_TOOL_ID}，输入 ${JSON.stringify({ ...subscriptionRequest(occurrence), phase: "collect" })}。
2. 基于 collect 返回的全部 evidence 做第二轮 AI 精选：逐条判断是否值得推送给用户，重点考虑实际影响、与用户订阅兴趣的相关性、信息新颖性和证据充分性；普通 star/watch、重复公告、低信息量改动、仅标题变化和无法说明价值的条目应 selected=false。必须为每条 evidence 输出一项 Array<{ref, selected, reason}>，reason 用简短中文说明取舍，不得补写事实。若没有任何值得推送的条目，全部 selected=false。
3. 再调用同一 Tool，输入 ${JSON.stringify({ ...subscriptionRequest(occurrence), phase: "select" })} 并增加 selection 字段，值为上一步的完整精选结果。
4. 对每个 selected=true 且有 URL 的 evidence 调用 ${RSS_SUMMARY_RESEARCH_TOOL_ID}，输入 {ref, url, mode:"auto"}；该 Tool 对文章优先读取浏览器正文并回退 HTTP；对视频调用 Summarize 获取字幕或转写音频，并由视觉模型分析抽取的关键帧。不要抓取未选中的条目。研究失败时该条目改为 selected=false，不要用猜测补写。
5. 只对研究成功的 selected=true evidence 生成摘要：摘要风格对齐 Daily AI Digest 的单条事件句，直接写主体、动作、具体变化或结果与影响；每条只写一个主题，中文约 300 字符，最多 ${subscriptionSummaryMaxLength} 个 Unicode 码点，含标点与空格。用完整句，超长时删去末句并复核长度，首句仍超长则重写。必须依据研究 Tool 返回的 content（正文、字幕/转写和带时间点的画面证据）；返回节选时仅概括节选支持的内容，画面仅经过关键帧抽样；visuals.status 为 partial 或 unavailable 时不得声称完整看过画面，也不能把图片路径或 OCR 文本当作视觉模型已查看的证据；只能依据证据，不得补写来源中没有的数字或事实，也不要为 summaryPolicy=none 的条目生成摘要。若 URL 指向一篇日报，只概括其中最有价值的一个主题，不把整篇拆成多条，也不要写“来源名发布原始标题”或宣传语。
6. 再调用同一 Tool，输入 ${JSON.stringify({ ...subscriptionRequest(occurrence), phase: "render" })} 并增加 selection、research 与 draft 字段。若 selected=true 的条目为 0，render 仍返回空结果，最终只返回精确标记 "${RSS_SUMMARY_AUTOMATION_SUPPRESSED}"；否则仅将 render 返回的 markdown 字段原样返回，不得自行改写、添加或删除事实。render 失败且无法修正时只返回抑制标记 RIVUS_AUTOMATION_SUPPRESSED: subscription render failed，禁止输出过程说明。`
    }),
    createPresentation: ({ text }) => subscriptionsPresentation(text),
    id: RSS_SUMMARY_MORNING_AUTOMATION_ID,
    profileId,
    requestedSkillIds: [],
    requestedToolIds: [RSS_SUMMARY_TOOL_ID, RSS_SUMMARY_RESEARCH_TOOL_ID]
  };
}
