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

const ZAI_HOSTNAME = "docs.z.ai";
const ZAI_ORIGIN = `https://${ZAI_HOSTNAME}`;
const RELEASE_NOTES_PATH = /^\/release-notes\/new-released\/?$/u;
const UPDATE_CONTENT_SELECTOR = '[data-component-part="update-content"]';
const SUMMARY_SELECTOR = 'li, span[data-as="p"], p';
const MAX_SUMMARY_LENGTH = 4000;

function extractGuideUrl(
  $: CheerioAPI,
  content: ReturnType<CheerioAPI>,
  source: WebPageSubscription
): string | undefined {
  let matchedUrl: string | undefined;
  content.find("a[href]").each((_, node) => {
    if (matchedUrl) {
      return;
    }
    const candidate = resolveListingEntryUrl($(node).attr("href"), source, ZAI_ORIGIN);
    if (candidate) {
      matchedUrl = candidate;
    }
  });
  return matchedUrl;
}

function extractSummary($: CheerioAPI, content: ReturnType<CheerioAPI>): string | undefined {
  const parts = content
    .find(SUMMARY_SELECTOR)
    .toArray()
    .filter((node) => $(node).parentsUntil(UPDATE_CONTENT_SELECTOR).filter(SUMMARY_SELECTOR).length === 0)
    .map((node) => cleanText($(node).text()))
    .filter((text): text is string => Boolean(text));
  return cleanText(parts.join(" "))?.slice(0, MAX_SUMMARY_LENGTH);
}

function extractZaiReleaseNotes($: CheerioAPI, source: WebPageSubscription, entries: Map<string, WebPageEntry>): void {
  $(".update-container[id]").each((_, node) => {
    const container = $(node);
    const labelText = cleanText(container.find('[data-component-part="update-label"]').first().text());
    const publishedAt = normalizedDate(labelText) ?? normalizedDate(cleanText(container.attr("id")));
    const title = cleanText(container.find('[data-component-part="update-description"]').first().text());
    const content = container.find(UPDATE_CONTENT_SELECTOR).first();
    if (!publishedAt || !title || content.length === 0) {
      return;
    }

    const url = extractGuideUrl($, content, source);
    if (!url || entries.has(url)) {
      return;
    }

    const summary = extractSummary($, content);
    addWebPageEntry(entries, { url, title, publishedAt, summary });
  });
}

export const zaiAdapter = createListingSiteAdapter(ZAI_HOSTNAME, RELEASE_NOTES_PATH, extractZaiReleaseNotes);
