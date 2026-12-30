import type { RivusAutomationTemplate } from "@rivus/agent";

export const RSS_SUMMARY_SYSTEM_PROMPT =
  "严格遵循任务指定的 rss-summary Tool 协议。编辑阶段只能依据 Tool 返回的 evidence 生成结构化草稿，禁止补写事实；如果 render 返回 SUBSCRIPTION_SUMMARY_VALIDATION_FAILED、DAILY_AI_DRAFT_VALIDATION_FAILED 或 NEWS_DRAFT_VALIDATION_FAILED，依据错误原因修正无效条目并重新调用 render，最多重试两次；禁止回退到来源标题；若任务要求在无更新时返回抑制标记，则原样返回该标记，否则最终只原样返回 render 阶段或工具返回的 markdown。";

export type HostPresentationReader = (value: unknown) => unknown;

function acceptsSchemaVersion(readPresentation: HostPresentationReader, schemaVersion: number): boolean {
  try {
    readPresentation({ schemaVersion, title: "probe", meta: [], sections: [] });
    return true;
  } catch {
    return false;
  }
}

/**
 * Adapt automation presentation callbacks to the installed Rivus host:
 * - v2 hosts (e.g. 0.24.0) receive `schemaVersion: 2`;
 * - hosts without `readAutomationPresentation` on `@rivus/agent` (e.g. 0.12.7, 0.18.0) or v1 hosts receive `schemaVersion: 1`;
 * - unknown future schema versions omit `createPresentation` so the host falls back to Markdown.
 */
export function resolveHostPresentationAdapter(
  readPresentation: HostPresentationReader | undefined
): (automation: RivusAutomationTemplate) => RivusAutomationTemplate {
  if (readPresentation && acceptsSchemaVersion(readPresentation, 2)) {
    return (automation) => automation;
  }
  if (!readPresentation || acceptsSchemaVersion(readPresentation, 1)) {
    return (automation) => {
      if (!automation.createPresentation) {
        return automation;
      }
      const render = automation.createPresentation;
      return {
        ...automation,
        createPresentation: (output) => {
          const presentation = { ...render(output) };
          // Set schemaVersion 1 at runtime for v1 hosts without violating v2 compile-time types.
          Object.defineProperty(presentation, "schemaVersion", {
            value: 1,
            enumerable: true,
            writable: true,
            configurable: true
          });
          return presentation;
        }
      };
    };
  }
  return (automation) => {
    const { createPresentation: _createPresentation, ...rest } = automation;
    return rest;
  };
}
