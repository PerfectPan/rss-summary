import { Schema } from "effect";
import type { CheerioAPI } from "cheerio";

import type { WebPageSubscription } from "../../acquisition/index.js";
import { omitUndefined } from "../../kernel/index.js";

import { decodeSchema } from "../shared/decode.js";
import { chooseLongerText } from "../shared/json-record.js";

export type WebPageEntry = {
  url: string;
  title: string;
  publishedAt: string;
  summary?: string;
};

export type WebPageHeadline = {
  title: string;
  publishedAt: string;
};

export type WebPageSiteAdapter = {
  readonly hostname: string;
  readonly extract: ($: CheerioAPI, source: WebPageSubscription) => WebPageEntry[];
};

type PendingEntry = {
  title?: string;
  titleScore: number;
  publishedAt?: string;
  summary?: string;
};

const entrySchema = Schema.Struct({
  url: Schema.String,
  title: Schema.String,
  publishedAt: Schema.String,
  summary: Schema.optional(Schema.String)
});

/** A raw extracted entry before decoding; invalid shapes decode to nothing upstream. */
export function decodeEntry(entry: WebPageEntry): WebPageEntry | undefined {
  const decoded = decodeSchema(entrySchema, entry);
  return decoded._tag === "Ok" ? decoded.value : undefined;
}

export function matchesPath(url: string, prefixes: string[]): boolean {
  const path = new URL(url).pathname;
  return prefixes.some((prefix) => path.startsWith(prefix));
}

function isSameHost(value: string, sourceUrl: string): boolean {
  return new URL(value).hostname === new URL(sourceUrl).hostname;
}

export function canonicalUrl(
  value: string | undefined,
  base: string,
  options?: { readonly preserveSearch?: boolean }
): string | undefined {
  if (!value) {
    return undefined;
  }
  try {
    const url = new URL(value, base);
    url.hash = "";
    if (options?.preserveSearch) {
      return url.toString();
    }
    url.search = "";
    return url.toString().replace(/\/$/u, "");
  } catch {
    return undefined;
  }
}

export function cleanText(value: string | undefined): string | undefined {
  const cleaned = value?.replace(/\s+/gu, " ").trim();
  return cleaned || undefined;
}

const ENGLISH_MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const ENGLISH_MONTH_PATTERN =
  "Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?";
const ENGLISH_DAY = new RegExp(`^(${ENGLISH_MONTH_PATTERN})\\s+(\\d{1,2}),\\s+(\\d{4})$`, "iu");
const CHINESE_DAY_PATTERN = "\\d{4}\\s*年\\s*\\d{1,2}\\s*月\\s*\\d{1,2}\\s*日";
const CHINESE_DAY = /^(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日$/u;

export function normalizedDate(value: string | undefined): string | undefined {
  if (!value) {
    return undefined;
  }
  const isoDay = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value.trim());
  if (isoDay) {
    return `${isoDay[1]}-${isoDay[2]}-${isoDay[3]}T12:00:00.000Z`;
  }
  const chineseDay = CHINESE_DAY.exec(value.trim());
  if (chineseDay) {
    const year = Number(chineseDay[1]);
    const month = Number(chineseDay[2]);
    const day = Number(chineseDay[3]);
    const date = new Date(Date.UTC(year, month - 1, day, 12));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
      return undefined;
    }
    return date.toISOString();
  }
  const englishDay = ENGLISH_DAY.exec(value.trim());
  if (englishDay) {
    const month = ENGLISH_MONTHS.indexOf(englishDay[1]!.slice(0, 3).toLowerCase());
    return new Date(Date.UTC(Number(englishDay[3]), month, Number(englishDay[2]), 12)).toISOString();
  }
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : undefined;
}

const SENTENCE_END = /[.!?。！？…]["'”’)\]]*$/u;
/** A date a card prints as plain text, e.g. `Nov 10, 2026`, `December 17, 2026`, `2026-11-10`, or `2026 年 9 月 10 日`. */
const BARE_DATE = new RegExp(
  `^(?:\\d{4}-\\d{2}-\\d{2}|(?:${ENGLISH_MONTH_PATTERN}) \\d{1,2}, \\d{4}|${CHINESE_DAY_PATTERN})$`,
  "u"
);
/** Longer than a category or author label, so a short card stays description-less. */
const MIN_DESCRIPTION_WORDS = 4;

export function isBareDate(value: string): boolean {
  return BARE_DATE.test(value);
}

/** A card repeats its category and author as unpunctuated one- or two-word paragraphs next to
 * the real description. Requiring prose keeps the body and drops the labels, so a card without a
 * description reports no summary instead of "Engineering Ivan , Jurre". */
export function isDescription(text: string): boolean {
  if (SENTENCE_END.test(text)) {
    return true;
  }
  return text.split(/\s+/u).filter(Boolean).length >= MIN_DESCRIPTION_WORDS;
}

function cleanTitle(value: string | undefined): string | undefined {
  const cleaned = cleanText(value);
  return cleaned && !normalizedDate(cleaned) ? cleaned : undefined;
}

export function findBareDate($: CheerioAPI, container: ReturnType<CheerioAPI>): string | undefined {
  // Some cards print a bare date in a plain element instead of a `<time>`. Only a descendant
  // whose whole text is one calendar date counts, so a headline or sentence that mentions a
  // date cannot become the publication date.
  let publishedAt: string | undefined;
  container.find("*").each((_, node) => {
    if (publishedAt) {
      return;
    }
    const candidate = $(node);
    if (candidate.children().length > 0) {
      return;
    }
    const text = cleanText(candidate.text());
    if (text && BARE_DATE.test(text)) {
      publishedAt = normalizedDate(text);
    }
  });
  return publishedAt;
}
function isMatchingListingUrl(
  url: string | undefined,
  source: WebPageSubscription,
  headlines?: ReadonlyMap<string, WebPageHeadline>
): url is string {
  return Boolean(url && isSameHost(url, source.url) && (matchesPath(url, source.pathPrefixes) || headlines?.has(url)));
}

function extractAnchorTitle(
  element: ReturnType<CheerioAPI>,
  headline: WebPageHeadline | undefined
): [string | undefined, number] {
  const titleElement = element
    .find("h1, h2, h3, h4, h5, h6, [role='heading'], [class*='title'], [class*='headline']")
    .first();
  const ariaTitle = cleanTitle(element.attr("aria-label"));
  if (ariaTitle) {
    return [ariaTitle, 3];
  }
  const structuredTitle =
    headline?.title ?? cleanTitle(titleElement.text()) ?? cleanTitle(element.find("article p").first().text());
  if (structuredTitle) {
    return [structuredTitle, 2];
  }
  const textTitle = cleanTitle(element.clone().find("time").remove().end().text());
  return textTitle ? [textTitle, 1] : [undefined, 0];
}

function extractAnchorSummary(
  $: CheerioAPI,
  element: ReturnType<CheerioAPI>,
  source: WebPageSubscription,
  title: string | undefined,
  headlines?: ReadonlyMap<string, WebPageHeadline>
): string | undefined {
  const article = element.closest("article");
  // A changelog's date/title links and body can be siblings. Only borrow a body
  // when that article identifies one entry, so neighboring updates cannot leak in.
  const articleUrls = new Set(
    article
      .find("a[href]")
      .toArray()
      .map((link) => canonicalUrl($(link).attr("href"), source.url))
      .filter((link) => isMatchingListingUrl(link, source, headlines))
  );
  const paragraphs = articleUrls.size === 1 ? article.find("p") : element.find("p");
  return cleanText(
    paragraphs
      .toArray()
      .filter((paragraph) => $(paragraph).find("time").length === 0)
      .map((paragraph) => cleanText($(paragraph).text()))
      .filter((text): text is string => Boolean(text) && text !== title)
      .filter(isDescription)
      .join(" ")
  )?.slice(0, 4000);
}

/**
 * Extracts dated entries from a listing page. URLs present in `headlines` bypass
 * `source.pathPrefixes`, so callers supplying `headlines` must pre-filter its keys
 * to their intended URL scope.
 */
export function extractGenericWebPageEntries(
  $: CheerioAPI,
  source: WebPageSubscription,
  headlines?: ReadonlyMap<string, WebPageHeadline>
): WebPageEntry[] {
  const entries = new Map<string, PendingEntry>();

  $("a[href]").each((_, anchor) => {
    const element = $(anchor);
    const url = canonicalUrl(element.attr("href"), source.url);
    if (!isMatchingListingUrl(url, source, headlines)) {
      return;
    }

    const current = entries.get(url) ?? { titleScore: 0 };
    const headline = headlines?.get(url);
    const time = element.find("time").first();
    const publishedAt =
      normalizedDate(time.attr("datetime") ?? cleanText(time.text())) ??
      headline?.publishedAt ??
      findBareDate($, element);
    const [title, titleScore] = extractAnchorTitle(element, headline);
    const summary = extractAnchorSummary($, element, source, title, headlines);

    entries.set(url, {
      title: titleScore > current.titleScore ? title : current.title,
      titleScore: Math.max(titleScore, current.titleScore),
      publishedAt: current.publishedAt ?? publishedAt,
      summary: chooseLongerText(current.summary, summary)
    });
  });

  return [...entries.entries()].flatMap(([url, entry]) =>
    entry.title && entry.publishedAt
      ? [
          omitUndefined({
            url,
            title: entry.title,
            publishedAt: entry.publishedAt,
            summary: entry.summary || undefined
          })
        ]
      : []
  );
}

export function resolveListingEntryUrl(
  href: string | undefined,
  source: WebPageSubscription,
  origin: string,
  options?: { readonly listingUrl?: string; readonly preserveSearch?: boolean }
): string | undefined {
  const url = canonicalUrl(href, source.url, options?.preserveSearch ? { preserveSearch: true } : undefined);
  if (!url || url === options?.listingUrl || new URL(url).origin !== origin || !matchesPath(url, source.pathPrefixes)) {
    return undefined;
  }
  return url;
}

export function addWebPageEntry(
  entries: Map<string, WebPageEntry>,
  entry: {
    readonly url: string;
    readonly title: string;
    readonly publishedAt: string;
    readonly summary?: string | undefined;
  },
  options?: { readonly fillMissingSummary?: boolean }
): void {
  const existing = entries.get(entry.url);
  if (!existing) {
    entries.set(
      entry.url,
      omitUndefined({
        url: entry.url,
        title: entry.title,
        publishedAt: entry.publishedAt,
        summary: entry.summary || undefined
      })
    );
    return;
  }
  if (options?.fillMissingSummary && !existing.summary && entry.summary) {
    existing.summary = entry.summary;
  }
}

export function createListingSiteAdapter(
  hostname: string,
  listingPath: RegExp,
  collectListing: ($: CheerioAPI, source: WebPageSubscription, entries: Map<string, WebPageEntry>) => void
): WebPageSiteAdapter {
  const origin = `https://${hostname}`;
  return {
    hostname,
    extract: ($, source) => {
      const page = new URL(source.url);
      if (page.origin === origin && listingPath.test(page.pathname)) {
        const entries = new Map<string, WebPageEntry>();
        collectListing($, source, entries);
        return [...entries.values()];
      }
      return extractGenericWebPageEntries($, source);
    }
  };
}
