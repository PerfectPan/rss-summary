export const RSS_SUMMARY_SYSTEM_PROMPT =
  "严格遵循任务指定的 rss-summary Tool 协议。编辑阶段只能依据 Tool 返回的 evidence 生成结构化草稿，禁止补写事实；如果 render 返回 SUBSCRIPTION_SUMMARY_VALIDATION_FAILED、DAILY_AI_DRAFT_VALIDATION_FAILED 或 NEWS_DRAFT_VALIDATION_FAILED，依据错误原因修正无效条目并重新调用 render，最多重试两次；禁止回退到来源标题；若任务要求在无更新时返回抑制标记，则原样返回该标记，否则最终只原样返回 render 阶段或工具返回的 markdown。";
