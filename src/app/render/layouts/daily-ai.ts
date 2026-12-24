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

const SOURCE_TIER_PRIORITY: Readonly<Record<DailyAiEvidence["tier"], number>> = {
  official: 0,
  authoritative: 1,
  aggregator: 2,
  unverified: 3
};

function resolvedLinkUrl(url: string): { url: string; canonical: boolean } {
  const canonical = canonicalizeUrl(url);
  if (!canonical) {
    return { url, canonical: false };
  }
  return { url: canonical, canonical: /^https?:$/u.test(new URL(canonical).protocol) };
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

type ResolvedEvidence = {
  source: DailyAiEvidence;
  url: string;
  canonical: boolean;
  tierPriority: number;
};

function selectPrimarySource(
  evidence: readonly DailyAiEvidence[],
  refs: readonly string[]
): ResolvedEvidence | undefined {
  let best: ResolvedEvidence | undefined;
  for (const ref of refs) {
    const source = evidence.find((candidate) => candidate.id === ref);
    if (!source) {
      continue;
    }
    const { url, canonical } = resolvedLinkUrl(source.url);
    const current: ResolvedEvidence = {
      source,
      url,
      canonical,
      tierPriority: SOURCE_TIER_PRIORITY[source.tier]
    };
    if (
      !best ||
      current.tierPriority < best.tierPriority ||
      (current.tierPriority === best.tierPriority && current.canonical && !best.canonical)
    ) {
      best = current;
    }
  }
  return best;
}

function numberedItem(
  evidence: DailyAiEvidence[],
  urlLabels: Map<string, string>,
  item: DailyAiEditorialItem,
  number: number
): ViewItem {
  const primary = selectPrimarySource(evidence, item.refs);
  const links: ViewItem["links"] = [];
  if (primary) {
    let baseLabel = urlLabels.get(primary.url);
    if (baseLabel === undefined) {
      baseLabel = sourceBaseLabel(primary.source, primary.url);
      urlLabels.set(primary.url, baseLabel);
    }
    links.push({ text: `↗ ${baseLabel}`, url: primary.url });
  }

  return {
    shape: "numbered",
    number,
    headline: item.headline,
    links,
    notes: []
  };
}

/** Lay the Daily AI digest out as a View IR document with one primary inline source badge per item. */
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
