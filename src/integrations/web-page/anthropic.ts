import type { CheerioAPI } from "cheerio";

import {
  canonicalUrl,
  cleanText,
  extractGenericWebPageEntries,
  isBareDate,
  normalizedDate,
  type WebPageHeadline,
  type WebPageSiteAdapter
} from "./dto.js";

const ANTHROPIC_HOSTNAME = "www.anthropic.com";
const ANTHROPIC_ORIGIN = `https://${ANTHROPIC_HOSTNAME}`;
const ANTHROPIC_LISTING_PATH = /^\/(?:news|research|engineering)\/?$/u;

function collectAnthropicHeadlines($: CheerioAPI, sourceUrl: string): Map<string, WebPageHeadline> {
  const headlines = new Map<string, WebPageHeadline>();
  const page = new URL(sourceUrl);
  if (page.origin !== ANTHROPIC_ORIGIN || !ANTHROPIC_LISTING_PATH.test(page.pathname)) {
    return headlines;
  }

  // Category links can share the article prefix, and an expanded row repeats its headline.
  // Only a single distinct headline URL can own the row's date.
  $("li[data-listing-row], article[data-listing-row]").each((_, node) => {
    const row = $(node);
    const time = row.find("time");
    const headings = row.find("a[href] h3, h3 a[href]");
    const urls = new Set(
      headings.toArray().map((heading) => canonicalUrl($(heading).closest("a[href]").attr("href"), sourceUrl))
    );
    const [url] = urls;
    if (time.length !== 1 || urls.size !== 1 || !url || new URL(url).origin !== page.origin) {
      return;
    }

    const title = cleanText(headings.first().text());
    const publishedAt = normalizedDate(time.attr("datetime") ?? cleanText(time.text()));
    if (title && !isBareDate(title) && publishedAt) {
      headlines.set(url, { title, publishedAt });
    }
  });
  return headlines;
}

export const anthropicAdapter: WebPageSiteAdapter = {
  hostname: ANTHROPIC_HOSTNAME,
  extract: ($, source) => extractGenericWebPageEntries($, source, collectAnthropicHeadlines($, source.url))
};
