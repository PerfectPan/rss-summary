import { Schema } from "effect";
import { type CheerioAPI, load } from "cheerio";

import type { WebPageSubscription } from "../../acquisition/index.js";

import { decodeSchema } from "../shared/decode.js";

export type WebPageEntry = {
  url: string;
  title: string;
  publishedAt: string;
  summary?: string;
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

function matchesPath(url: string, prefixes: string[]): boolean {
  const path = new URL(url).pathname;
  return prefixes.some((prefix) => path.startsWith(prefix));
}

function isSameHost(value: string, sourceUrl: string): boolean {
  return new URL(value).hostname === new URL(sourceUrl).hostname;
}

function canonicalUrl(value: string | undefined, base: string): string | undefined {
  if (!value) {
    return undefined;
  }
  try {
    const url = new URL(value, base);
    url.hash = "";
    url.search = "";
    return url.toString().replace(/\/$/u, "");
  } catch {
    return undefined;
  }
}

function cleanText(value: string | undefined): string | undefined {
  const cleaned = value?.replace(/\s+/gu, " ").trim();
  return cleaned || undefined;
}

function normalizedDate(value: string | undefined): string | undefined {
  if (!value) {
    return undefined;
  }
  const isoDay = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value.trim());
  if (isoDay) {
    return `${isoDay[1]}-${isoDay[2]}-${isoDay[3]}T12:00:00.000Z`;
  }
  const englishDay = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{1,2}),\s+(\d{4})$/iu.exec(value.trim());
  if (englishDay) {
    const month = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(
      englishDay[1]!.toLowerCase()
    );
    return new Date(Date.UTC(Number(englishDay[3]), month, Number(englishDay[2]), 12)).toISOString();
  }
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : undefined;
}

const SENTENCE_END = /[.!?。！？…]["'”’)\]]*$/u;
/** A date a card prints as plain text, e.g. `Nov 10, 2026` or `2026-11-10`. */
const BARE_DATE = /^(?:\d{4}-\d{2}-\d{2}|[A-Z][a-z]{2} \d{1,2}, \d{4})$/u;
/** Longer than a category or author label, so a short card stays description-less. */
const MIN_DESCRIPTION_WORDS = 4;

/** A card repeats its category and author as unpunctuated one- or two-word paragraphs next to
 * the real description. Requiring prose keeps the body and drops the labels, so a card without a
 * description reports no summary instead of "Engineering Ivan , Jurre". */
function isDescription(text: string): boolean {
  if (SENTENCE_END.test(text)) {
    return true;
  }
  return text.split(/\s+/u).filter(Boolean).length >= MIN_DESCRIPTION_WORDS;
}

function cleanTitle(value: string | undefined): string | undefined {
  const cleaned = cleanText(value);
  return cleaned && !normalizedDate(cleaned) ? cleaned : undefined;
}

function betterSummary(current: string | undefined, candidate: string | undefined): string | undefined {
  if (!candidate) {
    return current;
  }
  if (!current) {
    return candidate;
  }
  return candidate.length > current.length ? candidate : current;
}

function anthropicHeadlines($: CheerioAPI, sourceUrl: string) {
  const headlines = new Map<string, { title: string; publishedAt: string }>();
  const page = new URL(sourceUrl);
  if (page.origin !== "https://www.anthropic.com" || !/^\/(?:news|research|engineering)\/?$/u.test(page.pathname)) {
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
    if (title && !BARE_DATE.test(title) && publishedAt) {
      headlines.set(url, { title, publishedAt });
    }
  });
  return headlines;
}

export function extractWebPageEntries(html: string, source: WebPageSubscription): WebPageEntry[] {
  const $ = load(html);
  const entries = new Map<string, PendingEntry>();
  const headlines = anthropicHeadlines($, source.url);

  $("a[href]").each((_, anchor) => {
    const element = $(anchor);
    const url = canonicalUrl(element.attr("href"), source.url);
    if (!url || !isSameHost(url, source.url) || !matchesPath(url, source.pathPrefixes)) {
      return;
    }

    const current = entries.get(url) ?? { titleScore: 0 };
    const headline = headlines.get(url);
    const time = element.find("time").first();
    let publishedAt = normalizedDate(time.attr("datetime") ?? cleanText(time.text())) ?? headline?.publishedAt;
    if (!publishedAt) {
      // Some cards print a bare date in a plain element instead of a `<time>`. Only a descendant
      // whose whole text is one calendar date counts, so a headline or sentence that mentions a
      // date cannot become the publication date.
      element.find("*").each((_, node) => {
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
    }
    const titleElement = element
      .find("h1, h2, h3, h4, h5, h6, [role='heading'], [class*='title'], [class*='headline']")
      .first();
    const ariaTitle = cleanTitle(element.attr("aria-label"));
    const structuredTitle =
      headline?.title ?? cleanTitle(titleElement.text()) ?? cleanTitle(element.find("article p").first().text());
    const textTitle = cleanTitle(element.clone().find("time").remove().end().text());
    const [title, titleScore] = ariaTitle
      ? [ariaTitle, 3]
      : structuredTitle
        ? [structuredTitle, 2]
        : textTitle
          ? [textTitle, 1]
          : [undefined, 0];
    const article = element.closest("article");
    // A changelog's date/title links and body can be siblings. Only borrow a body
    // when that article identifies one entry, so neighboring updates cannot leak in.
    const articleUrls = new Set(
      article
        .find("a[href]")
        .toArray()
        .map((link) => canonicalUrl($(link).attr("href"), source.url))
        .filter((link) => link && isSameHost(link, source.url) && matchesPath(link, source.pathPrefixes))
    );
    const paragraphs = articleUrls.size === 1 ? article.find("p") : element.find("p");
    const summary = cleanText(
      paragraphs
        .toArray()
        .filter((paragraph) => $(paragraph).find("time").length === 0)
        .map((paragraph) => cleanText($(paragraph).text()))
        .filter((text): text is string => Boolean(text) && text !== title)
        .filter(isDescription)
        .join(" ")
    )?.slice(0, 4000);

    entries.set(url, {
      title: titleScore > current.titleScore ? title : current.title,
      titleScore: Math.max(titleScore, current.titleScore),
      publishedAt: current.publishedAt ?? publishedAt,
      summary: betterSummary(current.summary, summary)
    });
  });

  return [...entries.entries()].flatMap(([url, entry]) =>
    entry.title && entry.publishedAt
      ? [
          {
            url,
            title: entry.title,
            publishedAt: entry.publishedAt,
            ...(entry.summary ? { summary: entry.summary } : {})
          }
        ]
      : []
  );
}
