import { dailyAiCategories, type DailyAiEditorialItem, type DailyAiEvidence } from "../../../editorial/index.js";
import { canonicalizeUrl } from "../../../kernel/index.js";
import { markdownLinkText } from "../markdown.js";
import type { ViewDocument, ViewItem } from "../view.js";

export type DailyAiDigestDocument = {
  day: string;
  windowLabel: string;
  items: DailyAiEditorialItem[];
  evidence: DailyAiEvidence[];
  warnings: string[];
};

function resolvedLinkUrl(url: string): string {
  return canonicalizeUrl(url) ?? url;
}

function hostFallbackLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./u, "") || "来源";
  } catch {
    return "来源";
  }
}

const X_HOSTS = new Set(["x.com", "twitter.com"]);
const X_RESERVED_PATHS = new Set(["explore", "hashtag", "home", "i", "intent", "search", "share"]);

function xHandleLabel(source: DailyAiEvidence, resolvedUrl: string): string {
  const fromName = /^(@[A-Za-z0-9_]+)/u.exec(source.sourceName.trim())?.[1];
  if (fromName) {
    return `X ${fromName}`;
  }
  try {
    const parsed = new URL(resolvedUrl);
    const host = parsed.hostname.replace(/^www\./u, "").toLowerCase();
    const segment = X_HOSTS.has(host) ? /^\/([A-Za-z0-9_]+)(?:\/|$)/u.exec(parsed.pathname)?.[1] : undefined;
    if (segment && !X_RESERVED_PATHS.has(segment.toLowerCase())) {
      return `X @${segment}`;
    }
  } catch {
    // Fall through to generic X label.
  }
  return "X";
}

function sourceBaseLabel(source: DailyAiEvidence, resolvedUrl: string): string {
  const raw = source.id.startsWith("x:")
    ? xHandleLabel(source, resolvedUrl)
    : source.sourceName.replace(/\s+/gu, " ").trim() || hostFallbackLabel(resolvedUrl);
  return markdownLinkText(raw);
}

function numberedItem(
  evidence: DailyAiEvidence[],
  urlLabels: Map<string, string>,
  item: DailyAiEditorialItem,
  number: number
): ViewItem {
  const seenItemUrls = new Set<string>();
  const resolved: Array<{ baseLabel: string; url: string }> = [];
  for (const ref of item.refs) {
    const source = evidence.find((candidate) => candidate.id === ref);
    if (!source) {
      continue;
    }
    const url = resolvedLinkUrl(source.url);
    if (seenItemUrls.has(url)) {
      continue;
    }
    seenItemUrls.add(url);
    let baseLabel = urlLabels.get(url);
    if (baseLabel === undefined) {
      baseLabel = sourceBaseLabel(source, url);
      urlLabels.set(url, baseLabel);
    }
    resolved.push({ baseLabel, url });
  }

  const labelTotals = new Map<string, number>();
  for (const entry of resolved) {
    labelTotals.set(entry.baseLabel, (labelTotals.get(entry.baseLabel) ?? 0) + 1);
  }
  const labelIndexes = new Map<string, number>();
  const links: ViewItem["links"] = resolved.map(({ baseLabel, url }) => {
    const total = labelTotals.get(baseLabel) ?? 1;
    if (total === 1) {
      return { text: `↗ ${baseLabel}`, url };
    }
    const ordinal = (labelIndexes.get(baseLabel) ?? 0) + 1;
    labelIndexes.set(baseLabel, ordinal);
    return { text: `↗ ${baseLabel} #${ordinal}`, url };
  });

  return {
    shape: "numbered",
    number,
    headline: item.headline,
    links,
    notes: []
  };
}

/** Lay the Daily AI digest out as a View IR document with source-named inline badges. */
export function dailyAiView(document: DailyAiDigestDocument): ViewDocument {
  const urlLabels = new Map<string, string>();
  const sections = dailyAiCategories
    .map((category) => ({
      heading: category,
      style: "atx" as const,
      items: document.items
        .filter((item) => item.category === category)
        .map((item, index) => numberedItem(document.evidence, urlLabels, item, index + 1))
    }))
    .filter((section) => section.items.length > 0);
  const trailing =
    document.items.length === 0
      ? [{ kind: "plain" as const, text: "本日没有足够可信且具备明确事件信息的 AI 动态。" }]
      : [];
  return {
    title: `Daily AI Digest · ${document.day}`,
    meta: [`${document.items.length} 条 AI 动态 · ${document.windowLabel}`],
    sections,
    trailing,
    variant: "daily-ai"
  };
}
