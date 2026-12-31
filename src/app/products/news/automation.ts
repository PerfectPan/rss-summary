import type { RivusAutomationTemplate } from "@rivus/agent";

import { newsEditorialPolicy } from "../../../editorial/index.js";
import { automationPresentationForText, type RssAutomationPresentation } from "../../render/automation.js";
import { RSS_SUMMARY_NEWS_TOOL_ID } from "./tool.js";

export const RSS_SUMMARY_NOON_AUTOMATION_ID = "rss-summary/noon-news-brief";
export const RSS_SUMMARY_EVENING_AUTOMATION_ID = "rss-summary/evening-news-brief";
const RSS_SUMMARY_NEWS_SUPPRESSED = "RIVUS_AUTOMATION_SUPPRESSED: no news updates";

function newsAutomation(options: {
  edition: "noon" | "evening";
  id: string;
  profileId: string;
}): RivusAutomationTemplate & {
  createPresentation(output: { occurrence: string; text: string }): RssAutomationPresentation;
} {
  return {
    createInput: ({ occurrence }) => ({
      text: `请严格按顺序完成新闻简报：\n\n1. 调用 ${RSS_SUMMARY_NEWS_TOOL_ID}，输入 ${JSON.stringify({ occurrence, edition: options.edition, phase: "collect" })}，获取当前时间窗口内的候选新闻 evidence。\n2. 仅依据 collect 返回的 evidence 进行筛选、合并去重并用简体中文重写为结构化草稿 Array<{topicId, headline, summary, sourceName, refs}>：\n${newsEditorialPolicy}\n3. 调用 ${RSS_SUMMARY_NEWS_TOOL_ID}，输入 ${JSON.stringify({ occurrence, edition: options.edition, phase: "render" })} 并增加 draft 字段，生成最终 Markdown。若校验失败或返回 editorialIssues，根据错误信息修正对应条目并重试，最多两次。\n4. render 成功后，若结果中的 itemCount 为 0，最终只返回精确文本 ${RSS_SUMMARY_NEWS_SUPPRESSED}（不要加引号或任何说明）；否则仅将结果中的 markdown 字段原样返回，不添加任何说明或代码围栏。`
    }),
    createPresentation: ({ text }) => automationPresentationForText(text, "news"),
    id: options.id,
    profileId: options.profileId,
    requestedSkillIds: [],
    requestedToolIds: [RSS_SUMMARY_NEWS_TOOL_ID]
  };
}

export function noonNewsAutomation(profileId: string) {
  return newsAutomation({ edition: "noon", id: RSS_SUMMARY_NOON_AUTOMATION_ID, profileId });
}

export function eveningNewsAutomation(profileId: string) {
  return newsAutomation({ edition: "evening", id: RSS_SUMMARY_EVENING_AUTOMATION_ID, profileId });
}
