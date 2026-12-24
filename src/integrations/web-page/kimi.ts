import type { CheerioAPI } from "cheerio";

import type { WebPageSubscription } from "../../acquisition/index.js";

import {
  addWebPageEntry,
  canonicalUrl,
  cleanText,
  createListingSiteAdapter,
  findBareDate,
  isBareDate,
  isDescription,
  normalizedDate,
  resolveListingEntryUrl,
  type WebPageEntry
} from "./dto.js";

const KIMI_HOSTNAME = "www.kimi.ai";
const KIMI_ORIGIN = `https://${KIMI_HOSTNAME}`;
const BLOG_LISTING_PATH = /^\/blog\/?$/u;
const HEADING_SELECTOR = "h1, h2, h3, h4, h5, h6";
const MAX_SUMMARY_LENGTH = 4000;

function extractCardDate($: CheerioAPI, card: ReturnType<CheerioAPI>): string | undefined {
  const time = card.find("time").first();
  if (time.length > 0) {
    const parsed = normalizedDate(time.attr("datetime")) ?? normalizedDate(cleanText(time.text()));
    if (parsed) {
      return parsed;
    }
  }
  return findBareDate($, card);
}

function extractCardSummary($: CheerioAPI, card: ReturnType<CheerioAPI>, title: string): string | undefined {
  return cleanText(
    card
      .find("p")
      .toArray()
      .filter((node) => {
        const element = $(node);
        return element.find("time").length === 0 && element.closest(HEADING_SELECTOR).length === 0;
      })
      .map((node) => cleanText($(node).text()))
      .filter((text): text is string => Boolean(text && !isBareDate(text) && text !== title))
      .filter(isDescription)
      .join(" ")
  )?.slice(0, MAX_SUMMARY_LENGTH);
}

function extractKimiBlogEntries($: CheerioAPI, source: WebPageSubscription, entries: Map<string, WebPageEntry>): void {
  const listingUrl = canonicalUrl(source.url, source.url);

  $("a[href][aria-label]").each((_, node) => {
    const anchor = $(node);
    const url = resolveListingEntryUrl(anchor.attr("href"), source, KIMI_ORIGIN, { listingUrl });
    if (!url || entries.has(url)) {
      return;
    }

    const card = anchor.parent();
    if (card.length === 0) {
      return;
    }

    const publishedAt = extractCardDate($, card);
    if (!publishedAt) {
      return;
    }

    const title = cleanText(anchor.attr("aria-label")) ?? cleanText(card.find(HEADING_SELECTOR).first().text());
    if (!title || isBareDate(title)) {
      return;
    }

    const summary = extractCardSummary($, card, title);
    addWebPageEntry(entries, { url, title, publishedAt, summary });
  });
}

export const kimiAdapter = createListingSiteAdapter(KIMI_HOSTNAME, BLOG_LISTING_PATH, extractKimiBlogEntries);
