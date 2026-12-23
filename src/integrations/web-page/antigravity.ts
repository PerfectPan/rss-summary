import type { CheerioAPI } from "cheerio";

import type { WebPageSubscription } from "../../acquisition/index.js";

import {
  addWebPageEntry,
  cleanText,
  createListingSiteAdapter,
  normalizedDate,
  resolveListingEntryUrl,
  type WebPageEntry
} from "./dto.js";

const ANTIGRAVITY_HOSTNAME = "antigravity.google";
const ANTIGRAVITY_ORIGIN = `https://${ANTIGRAVITY_HOSTNAME}`;
const CHANGELOG_PATH = /^\/docs\/changelog\/?$/u;
const MAX_SUMMARY_LENGTH = 4000;

const PANEL_PRODUCT_LABELS: Readonly<Record<string, string>> = {
  "panel-hub": "Antigravity App",
  "panel-cli": "Antigravity CLI",
  "panel-ide": "Antigravity IDE"
};

function panelProductLabel($: CheerioAPI, entry: ReturnType<CheerioAPI>): string | undefined {
  const panel = entry.closest("[id^='panel-'], .rn-panel");
  if (panel.length === 0) {
    return undefined;
  }
  const panelId = panel.attr("id");
  if (panelId && Object.hasOwn(PANEL_PRODUCT_LABELS, panelId)) {
    return PANEL_PRODUCT_LABELS[panelId];
  }
  const heading = panel
    .find("h2")
    .filter((_, node) => $(node).closest("article.release-entry").length === 0)
    .first();
  return cleanText(heading.text());
}

function extractChangelogEntries($: CheerioAPI, source: WebPageSubscription, entries: Map<string, WebPageEntry>): void {
  $("article.rn-row.release-entry").each((_, node) => {
    const entry = $(node);
    if (entry.find(".rn-model-card").length > 0) {
      return;
    }

    const versionLink = entry.find("a.rn-version-tag[href]").first();
    const url = resolveListingEntryUrl(versionLink.attr("href"), source, ANTIGRAVITY_ORIGIN, { preserveSearch: true });
    if (!url) {
      return;
    }

    const time = entry.find("time").first();
    const publishedAt = normalizedDate(time.attr("datetime")) ?? normalizedDate(cleanText(time.text()));
    if (!publishedAt) {
      return;
    }

    const productLabel = panelProductLabel($, entry);
    const version = cleanText(entry.find(".rn-version-tag").first().text());
    const headline = cleanText(entry.find(".rn-headline").first().text());
    const prefix = productLabel ? `${productLabel} ` : "";
    const title =
      version && headline
        ? `${prefix}${version}: ${headline}`
        : headline
          ? `${prefix}${headline}`
          : version
            ? `${prefix}${version}`
            : undefined;
    if (!title) {
      return;
    }

    const summary = cleanText(
      entry
        .find(".rn-summary p")
        .toArray()
        .map((paragraph) => cleanText($(paragraph).text()))
        .filter((text): text is string => Boolean(text))
        .join(" ")
    )?.slice(0, MAX_SUMMARY_LENGTH);

    addWebPageEntry(entries, { url, title, publishedAt, summary });
  });
}

export const antigravityAdapter = createListingSiteAdapter(
  ANTIGRAVITY_HOSTNAME,
  CHANGELOG_PATH,
  extractChangelogEntries
);
