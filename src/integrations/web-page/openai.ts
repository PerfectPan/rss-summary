import type { CheerioAPI } from "cheerio";

import type { WebPageSubscription } from "../../acquisition/index.js";

import {
  addWebPageEntry,
  canonicalUrl,
  cleanText,
  createListingSiteAdapter,
  isBareDate,
  isDescription,
  normalizedDate,
  resolveListingEntryUrl,
  type WebPageEntry
} from "./dto.js";

const OPENAI_HOSTNAME = "openai.com";
const OPENAI_ORIGIN = `https://${OPENAI_HOSTNAME}`;
const MISALIGNMENT_LISTING_PATH = /^\/safety-alignment\/misalignment-reports\/?$/u;
const TITLE_SELECTOR = ".text-h5, h1, h2, h3, h4, h5, h6";
const FIRST_POSTED_LABEL = /^First posted\s*:/iu;
const ONLY_FIRST_POSTED_LABEL = /^First posted\s*:(?:\s|\([^)]*\))*$/iu;
const MAX_SUMMARY_LENGTH = 4000;

function extractFirstPostedDate($: CheerioAPI, anchor: ReturnType<CheerioAPI>): string | undefined {
  let publishedAt: string | undefined;
  anchor.find("time").each((_, node) => {
    if (publishedAt) {
      return;
    }
    const time = $(node);
    let ancestor = time.parent();
    while (ancestor.length > 0 && !ancestor.is(anchor)) {
      if (ancestor.find("time").length !== 1) {
        return;
      }
      const text = cleanText(ancestor.text());
      const label = cleanText(ancestor.clone().find("time").remove().end().text());
      if (text && label && FIRST_POSTED_LABEL.test(text) && ONLY_FIRST_POSTED_LABEL.test(label)) {
        publishedAt = normalizedDate(time.attr("datetime")) ?? normalizedDate(cleanText(time.text()));
        return;
      }
      ancestor = ancestor.parent();
    }
  });
  return publishedAt;
}

function extractSummary($: CheerioAPI, anchor: ReturnType<CheerioAPI>, title: string): string | undefined {
  const direct = cleanText(
    anchor
      .find(".text-p2")
      .toArray()
      .filter((node) => $(node).find("time").length === 0 && $(node).parent().closest(".text-p2").length === 0)
      .map((node) => cleanText($(node).text()))
      .filter((text): text is string => Boolean(text) && text !== title)
      .join(" ")
  );
  if (direct) {
    return direct.slice(0, MAX_SUMMARY_LENGTH);
  }
  const fallback = cleanText(
    anchor
      .find("span, p")
      .toArray()
      .filter((node) => {
        const element = $(node);
        return (
          element.find("time").length === 0 &&
          element.children("span, p").length === 0 &&
          element.closest(TITLE_SELECTOR).length === 0 &&
          element.find(TITLE_SELECTOR).length === 0 &&
          element.closest(".text-caption").length === 0
        );
      })
      .map((node) => cleanText($(node).text()))
      .filter((text): text is string => Boolean(text) && text !== title)
      .filter(isDescription)
      .join(" ")
  );
  return fallback?.slice(0, MAX_SUMMARY_LENGTH);
}

function extractMisalignmentReports(
  $: CheerioAPI,
  source: WebPageSubscription,
  entries: Map<string, WebPageEntry>
): void {
  const listingUrl = canonicalUrl(source.url, source.url);

  $("a[href]").each((_, node) => {
    const anchor = $(node);
    const url = resolveListingEntryUrl(anchor.attr("href"), source, OPENAI_ORIGIN, { listingUrl });
    if (!url) {
      return;
    }

    const publishedAt = extractFirstPostedDate($, anchor);
    const title = cleanText(anchor.find(TITLE_SELECTOR).first().text());
    if (!publishedAt || !title || isBareDate(title)) {
      return;
    }

    const summary = extractSummary($, anchor, title);
    addWebPageEntry(entries, { url, title, publishedAt, summary }, { fillMissingSummary: true });
  });
}

export const openaiAdapter = createListingSiteAdapter(
  OPENAI_HOSTNAME,
  MISALIGNMENT_LISTING_PATH,
  extractMisalignmentReports
);
