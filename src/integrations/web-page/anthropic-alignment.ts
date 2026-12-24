import type { CheerioAPI } from "cheerio";

import type { WebPageSubscription } from "../../acquisition/index.js";

import {
  addWebPageEntry,
  canonicalUrl,
  cleanText,
  createListingSiteAdapter,
  isBareDate,
  normalizedDate,
  resolveListingEntryUrl,
  type WebPageEntry
} from "./dto.js";

const ANTHROPIC_ALIGNMENT_HOSTNAME = "alignment.anthropic.com";
const ANTHROPIC_ALIGNMENT_ORIGIN = `https://${ANTHROPIC_ALIGNMENT_HOSTNAME}`;
const REPORTS_LISTING_PATH = /^\/reports\/?$/u;
const HEADING_SELECTOR = "h3, h1, h2, h4, h5, h6";
const MAX_SUMMARY_LENGTH = 4000;

function parseMetaDate(value: string | undefined): string | undefined {
  const cleaned = cleanText(value);
  if (!cleaned) {
    return undefined;
  }
  const withoutPrefix = cleaned.replace(/^Published\s+/iu, "");
  const withoutOrdinal = withoutPrefix.replace(/\b(\d{1,2})(?:st|nd|rd|th)\b/iu, "$1");
  return normalizedDate(withoutOrdinal);
}

function extractAlignmentReports($: CheerioAPI, source: WebPageSubscription, entries: Map<string, WebPageEntry>): void {
  const listingUrl = canonicalUrl(source.url, source.url);

  $("a.note[href]").each((_, node) => {
    const anchor = $(node);
    const url = resolveListingEntryUrl(anchor.attr("href"), source, ANTHROPIC_ALIGNMENT_ORIGIN, { listingUrl });
    if (!url) {
      return;
    }

    const title =
      cleanText(anchor.find("h3").first().text()) ?? cleanText(anchor.find(HEADING_SELECTOR).first().text());
    const publishedAt = parseMetaDate(anchor.find(".meta").first().text());
    if (!title || isBareDate(title) || !publishedAt) {
      return;
    }

    const summary = cleanText(anchor.find(".description").first().text())?.slice(0, MAX_SUMMARY_LENGTH);
    addWebPageEntry(entries, { url, title, publishedAt, summary });
  });
}

export const anthropicAlignmentAdapter = createListingSiteAdapter(
  ANTHROPIC_ALIGNMENT_HOSTNAME,
  REPORTS_LISTING_PATH,
  extractAlignmentReports
);
