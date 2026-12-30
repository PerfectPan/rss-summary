import type { CheerioAPI } from "cheerio";
import { Option, Schema } from "effect";

import type { WebPageSubscription } from "../../acquisition/index.js";

import { decodeSchema } from "../shared/decode.js";
import {
  canonicalUrl,
  cleanText,
  extractGenericWebPageEntries,
  isBareDate,
  matchesPath,
  normalizedDate,
  type WebPageEntry,
  type WebPageHeadline,
  type WebPageSiteAdapter
} from "./dto.js";

const ANTHROPIC_HOSTNAME = "www.anthropic.com";
const ANTHROPIC_ORIGIN = `https://${ANTHROPIC_HOSTNAME}`;
const ANTHROPIC_LISTING_PATH = /^\/(?:news|research|engineering)\/?$/u;
const ANTHROPIC_NEWS_PATH = /^\/news\/?$/u;
const ROOT_LEVEL_SLUG = /^\/[^/]+$/u;
const NEXT_FLIGHT_STRING_START = /self\.__next_f\.push\(\[\s*\d+\s*,\s*"/gu;
const FEATURED_ARTICLES_START = /"featured"\s*:\s*\{\s*"kind"\s*:\s*"articles"\s*,\s*"articles"\s*:\s*(?=\[)/gu;

const featuredArticleSchema = Schema.Struct({
  href: Schema.String,
  title: Schema.String,
  date: Schema.String
});

const featuredArticlesArraySchema = Schema.Array(Schema.Unknown);
const decodeString = Schema.decodeUnknownOption(Schema.String);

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

function sliceJsonString(text: string, quoteStart: number): string | undefined {
  if (text[quoteStart] !== '"') {
    return undefined;
  }
  let escaped = false;
  for (let i = quoteStart + 1; i < text.length; i += 1) {
    const ch = text[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === "\\") {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      return text.slice(quoteStart, i + 1);
    }
  }
  return undefined;
}

function sliceJsonArray(text: string, bracketStart: number): string | undefined {
  if (text[bracketStart] !== "[") {
    return undefined;
  }
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = bracketStart; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === "[") {
      depth += 1;
    } else if (ch === "]") {
      depth -= 1;
      if (depth === 0) {
        return text.slice(bracketStart, i + 1);
      }
    }
  }
  return undefined;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function collectFeaturedScriptPayloads(scriptText: string): string[] {
  const payloads: string[] = [];
  if (scriptText.includes('"featured"')) {
    payloads.push(scriptText);
  }
  NEXT_FLIGHT_STRING_START.lastIndex = 0;
  for (const match of scriptText.matchAll(NEXT_FLIGHT_STRING_START)) {
    const quoteStart = match.index + match[0].length - 1;
    const literal = sliceJsonString(scriptText, quoteStart);
    if (!literal) {
      continue;
    }
    const decoded = decodeString(parseJson(literal));
    if (Option.isSome(decoded) && decoded.value.includes('"featured"')) {
      payloads.push(decoded.value);
    }
  }
  return payloads;
}

function collectAnthropicFeaturedEntries(
  $: CheerioAPI,
  source: WebPageSubscription,
  existingUrls: ReadonlySet<string>
): WebPageEntry[] {
  const page = new URL(source.url);
  if (page.origin !== ANTHROPIC_ORIGIN || !ANTHROPIC_LISTING_PATH.test(page.pathname)) {
    return [];
  }

  const seen = new Set(existingUrls);
  const entries: WebPageEntry[] = [];

  $("script").each((_, node) => {
    const scriptText = $(node).text();
    if (!scriptText.includes("featured") || !scriptText.includes("articles")) {
      return;
    }
    for (const payload of collectFeaturedScriptPayloads(scriptText)) {
      FEATURED_ARTICLES_START.lastIndex = 0;
      for (const match of payload.matchAll(FEATURED_ARTICLES_START)) {
        const arrayStart = match.index + match[0].length;
        const arraySlice = sliceJsonArray(payload, arrayStart);
        if (!arraySlice) {
          continue;
        }
        const parsed = decodeSchema(featuredArticlesArraySchema, parseJson(arraySlice));
        if (parsed._tag !== "Ok") {
          continue;
        }
        for (const rawItem of parsed.value) {
          const item = decodeSchema(featuredArticleSchema, rawItem);
          if (item._tag !== "Ok") {
            continue;
          }
          const url = canonicalUrl(item.value.href, source.url);
          const title = cleanText(item.value.title);
          const publishedAt = normalizedDate(item.value.date);
          if (
            !url ||
            seen.has(url) ||
            !isAllowedAnthropicRowUrl(page, url, source.pathPrefixes) ||
            !title ||
            isBareDate(title) ||
            !publishedAt
          ) {
            continue;
          }
          seen.add(url);
          entries.push({ url, title, publishedAt });
        }
      }
    }
  });

  return entries;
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
  extract: ($, source) => {
    const domEntries = extractGenericWebPageEntries($, source, collectAnthropicHeadlines($, source));
    const existingUrls = new Set(domEntries.map((entry) => entry.url));
    return [...domEntries, ...collectAnthropicFeaturedEntries($, source, existingUrls)];
  }
};
