import { dailyAiCategories, type DailyAiEditorialItem, type DailyAiEvidence } from "../../../editorial/index.js";
import { canonicalizeUrl } from "../../../kernel/index.js";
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

function numberedItem(
  evidence: DailyAiEvidence[],
  usedUrls: string[],
  item: DailyAiEditorialItem,
  number: number
): ViewItem {
  const seenItemUrls = new Set<string>();
  const links: ViewItem["links"] = [];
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
    if (!usedUrls.includes(url)) {
      usedUrls.push(url);
    }
    const refNumber = usedUrls.indexOf(url) + 1;
    links.push({
      text: `↗ #${refNumber}${source.id.startsWith("x:") ? " · X（Grok 整理）" : ""}`,
      url
    });
  }
  return {
    shape: "numbered",
    number,
    headline: item.headline,
    links,
    notes: []
  };
}

/** Lay the Daily AI digest out as a View IR document with global ref numbers. */
export function dailyAiView(document: DailyAiDigestDocument): ViewDocument {
  const usedUrls: string[] = [];
  const sections = dailyAiCategories
    .map((category) => ({
      heading: category,
      style: "atx" as const,
      items: document.items
        .filter((item) => item.category === category)
        .map((item, index) => numberedItem(document.evidence, usedUrls, item, index + 1))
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
