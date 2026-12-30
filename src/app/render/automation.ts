import { omitUndefined } from "../../kernel/index.js";
import { decodeViewFromMarkdown } from "./view-decode.js";
import type { ViewDocument, ViewItem } from "./view.js";

type AutomationPresentationSource = {
  label: string;
  url: string;
};

type AutomationPresentationItem = {
  headline: string;
  note?: string;
  sources: AutomationPresentationSource[];
};

export type RssAutomationPresentationKind = "daily-ai" | "generic" | "industry" | "news" | "subscriptions";

export type RssAutomationPresentation = {
  footnote?: string;
  kind: RssAutomationPresentationKind;
  meta: string[];
  schemaVersion: 2;
  sections: Array<{
    id: string;
    items: AutomationPresentationItem[];
    title: string;
  }>;
  summary?: string;
  title: string;
};

function sliceUtf16(value: string, maxUnits: number): string {
  if (value.length <= maxUnits) {
    return value;
  }
  const last = value.charCodeAt(maxUnits - 1);
  return value.slice(0, last >= 0xd800 && last <= 0xdbff ? maxUnits - 1 : maxUnits);
}

function truncateNormalized(value: string, maximum: number, clauseBoundary = false): string {
  const normalized = value.replace(/\s+/gu, " ").trim();
  if (!normalized) {
    return "未命名";
  }
  if (normalized.length <= maximum) {
    return normalized;
  }
  const slice = sliceUtf16(normalized, maximum - 1);
  if (!clauseBoundary) {
    return `${slice.trimEnd()}…`;
  }
  const cut = Math.max(
    slice.lastIndexOf("；"),
    slice.lastIndexOf("、"),
    slice.lastIndexOf("，"),
    slice.lastIndexOf(" ")
  );
  const trimmed = cut >= Math.floor(maximum * 0.6) ? slice.slice(0, cut).trimEnd() : slice.trimEnd();
  return `${trimmed}…`;
}

function bounded(value: string, maximum: number): string {
  return truncateNormalized(value, maximum);
}

function sourceLabel(url: string): string {
  try {
    const hostname = new URL(url).hostname.replace(/^www\./u, "");
    if (hostname === "github.com") {
      return "GitHub";
    }
    if (hostname === "github.blog") {
      return "GitHub Blog";
    }
    return bounded(hostname, 60);
  } catch {
    return "来源";
  }
}

function sectionId(title: string, index: number): string {
  const known: Record<string, string> = {
    "AI 与 Agent": "ai-agent",
    产品应用: "products",
    其他更新: "other-updates",
    值得展开: "featured",
    动态速览: "briefs",
    开发生态: "developer-ecosystem",
    技术与洞察: "insights",
    模型发布: "models",
    行业动态: "industry",
    要闻: "top-stories",
    重点摘要: "featured",
    额度重置: "quota-reset"
  };
  return `${index + 1}-${known[title] ?? "section"}`;
}

function normalizeSectionTitle(value: string): string {
  const normalized = value
    .replace(/^[^\p{L}\p{N}]+/u, "")
    .replace(/\s*·\s*\d+$/u, "")
    .trim();
  return normalized === "概览/要闻" ? "要闻" : normalized;
}

function compactSources(sources: AutomationPresentationSource[]): AutomationPresentationSource[] {
  const labels = new Set<string>();
  return sources.filter((source) => {
    const key = source.label.toLocaleLowerCase("en-US");
    if (labels.has(key)) {
      return false;
    }
    labels.add(key);
    return true;
  });
}

function collapseListItemHeadline(value: string): string {
  return value
    .replace(/^\*\*(.+)\*\*$/u, "$1")
    .replace(/\s+/gu, " ")
    .trim();
}

/** Strip badge arrows and Markdown link escapes so presentations carry clean source labels. */
function linkTextSourceLabel(text: string, url: string): string {
  const normalized = text
    .replace(/^↗\s*/u, "")
    .replace(/\s*↗(?:\s*#\d+)?$/u, "")
    .replace(/\\([\\[\]])/gu, "$1")
    .trim();
  if (!normalized || /^#\d+$/u.test(normalized)) {
    return sourceLabel(url);
  }
  return bounded(normalized, 60);
}

function baseSources(item: ViewItem): AutomationPresentationSource[] {
  const primary = item.links[0];
  if (item.shape === "featured" || item.shape === "card") {
    return primary ? [{ label: sourceLabel(primary.url), url: primary.url }] : [];
  }
  return item.links.map((link) => ({
    label: linkTextSourceLabel(link.text, link.url),
    url: link.url
  }));
}

function presentItem(item: ViewItem): AutomationPresentationItem {
  // The legacy parser deduped sources when the item was created and only then
  // let a `来源：` line relabel the last survivor, so keep that order.
  const sources = compactSources(baseSources(item));
  if (item.sourceLabel !== undefined && sources.length > 0) {
    sources.at(-1)!.label = bounded(item.sourceLabel, 60);
  }
  const notes = item.notes.filter((line) => line.trim().length > 0);
  const headline =
    item.shape === "featured" || item.shape === "card"
      ? bounded(item.headline, 240)
      : bounded(collapseListItemHeadline(item.headline), 240);
  return omitUndefined({
    headline,
    note: notes.length > 0 ? bounded(notes.join(" · "), 400) : undefined,
    sources
  });
}

/**
 * Legacy routing for document-level trailing lines: `数据源状态` becomes the
 * footnote and resets the active item, plain notices join the last item's
 * note when one exists and otherwise land in meta (capped, then footnote).
 */
function boundedFootnote(value: string, maximum = 240): string {
  return truncateNormalized(value, maximum, true);
}

function replayTrailing(
  trailing: ViewDocument["trailing"],
  meta: string[],
  lastItem: AutomationPresentationItem | undefined
): string | undefined {
  let footnote: string | undefined;
  let active = lastItem;
  for (const entry of trailing) {
    if (entry.kind === "status") {
      footnote = boundedFootnote(entry.text);
      active = undefined;
      continue;
    }
    if (active) {
      active.note = bounded(active.note ? `${active.note} · ${entry.text}` : entry.text, 400);
      continue;
    }
    if (meta.length < 6) {
      meta.push(bounded(entry.text, 80));
    } else if (footnote === undefined) {
      footnote = boundedFootnote(entry.text);
    }
  }
  return footnote;
}

/**
 * Project a View IR document into the channel-neutral Automation Presentation
 * contract understood by modern Rivus renderers. The plugin owns headings,
 * items, notes, and sources; the Host only decides how those semantics look
 * in each channel. Bounds, section ids, and source labels reproduce the
 * values the earlier Markdown parser produced, locked by the golden
 * registration snapshot and automation.test.ts.
 * @internal
 */
export function renderAutomationPresentation(
  view: ViewDocument,
  kind: RssAutomationPresentationKind = "generic"
): RssAutomationPresentation {
  const meta = view.meta.slice(0, 6).map((line) => bounded(line, 80));
  const items = view.sections.map((section) => section.items.slice(0, 40).map((item) => presentItem(item)));
  const sections = view.sections.map((section, index) => {
    const heading = normalizeSectionTitle(section.heading);
    return {
      id: sectionId(heading, section.idIndex ?? index),
      items: items[index]!,
      title: bounded(heading, 80)
    };
  });
  const visibleSections = sections.filter((section) => section.items.length > 0).slice(0, 12);
  const lastItem = visibleSections.at(-1)?.items.at(-1);
  const footnote = replayTrailing(view.trailing, meta, lastItem);
  return omitUndefined({
    footnote,
    kind,
    meta,
    schemaVersion: 2 as const,
    sections: visibleSections,
    title: bounded(view.title, 120)
  });
}

/**
 * Present the Automation reply text: decode the canonical Markdown grammar
 * back into a View IR, then project it. Rivus hosts only hand the plugin the
 * Agent's final text, so this single path serves both verbatim Tool output
 * and Agent-altered replies, matching the legacy parser byte for byte.
 */
export function automationPresentationForText(
  text: string,
  kind: RssAutomationPresentationKind
): RssAutomationPresentation {
  return renderAutomationPresentation(decodeViewFromMarkdown(text), kind);
}
