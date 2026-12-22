import type { CheerioAPI } from "cheerio";

import type { WebPageSubscription } from "../../acquisition/index.js";

import {
  canonicalUrl,
  cleanText,
  extractGenericWebPageEntries,
  isBareDate,
  matchesPath,
  normalizedDate,
  type WebPageHeadline,
  type WebPageSiteAdapter
} from "./dto.js";

const ANTHROPIC_HOSTNAME = "www.anthropic.com";
const ANTHROPIC_ORIGIN = `https://${ANTHROPIC_HOSTNAME}`;
const ANTHROPIC_LISTING_PATH = /^\/(?:news|research|engineering)\/?$/u;
const ANTHROPIC_NEWS_PATH = /^\/news\/?$/u;
const ROOT_LEVEL_SLUG = /^\/[^/]+$/u;

function isAllowedAnthropicRowUrl(page: URL, url: string, pathPrefixes: string[]): boolean {
  const candidate = new URL(url);
  if (candidate.origin !== page.origin) {
    return false;
  }
  if (matchesPath(url, pathPrefixes)) {
    return true;
  }
  // Anthropic publishes flagship model/product announcements at root-level slugs
  // (e.g. `/claude-opus-5-6-and-sonnet-5-6`) inside `/news` listing rows while
  // keeping other sections under multi-segment paths like `/research/...`.
  return (
    ANTHROPIC_NEWS_PATH.test(page.pathname) &&
    ROOT_LEVEL_SLUG.test(candidate.pathname) &&
    !ANTHROPIC_LISTING_PATH.test(candidate.pathname)
  );
}

function collectAnthropicHeadlines($: CheerioAPI, source: WebPageSubscription): Map<string, WebPageHeadline> {
  const headlines = new Map<string, WebPageHeadline>();
  const page = new URL(source.url);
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
      headings.toArray().map((heading) => canonicalUrl($(heading).closest("a[href]").attr("href"), source.url))
    );
    const [url] = urls;
    if (time.length !== 1 || urls.size !== 1 || !url || !isAllowedAnthropicRowUrl(page, url, source.pathPrefixes)) {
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
  extract: ($, source) => extractGenericWebPageEntries($, source, collectAnthropicHeadlines($, source))
};
