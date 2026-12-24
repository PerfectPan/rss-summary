import type { CheerioAPI } from "cheerio";

import type { WebPageSubscription } from "../../acquisition/index.js";

import {
  addWebPageEntry,
  canonicalUrl,
  cleanText,
  createListingSiteAdapter,
  matchesPath,
  normalizedDate,
  type WebPageEntry
} from "./dto.js";

const DEEPSEEK_API_HOSTNAME = "api-docs.deepseek.com";
const DEEPSEEK_API_ORIGIN = `https://${DEEPSEEK_API_HOSTNAME}`;
const UPDATES_LISTING_PATH = /^\/updates\/?$/u;
const DATE_HEADING_TEXT = /^Date:\s*(\d{4}-\d{2}-\d{2})/iu;
const DATE_HEADING_ID = /^date-(\d{4}-\d{2}-\d{2})$/u;
const NEWS_PATH_PREFIX = "/news/";
const MAX_SUMMARY_LENGTH = 4000;

function cleanHeadingText(raw: string | undefined): string | undefined {
  return cleanText(raw?.replace(/\u200b/gu, "").replace(/#+$/u, ""));
}

function extractDateFromH2(text: string | undefined, id: string | undefined): string | undefined {
  const fromText = text ? DATE_HEADING_TEXT.exec(text)?.[1] : undefined;
  const fromId = id ? DATE_HEADING_ID.exec(id)?.[1] : undefined;
  return normalizedDate(fromText ?? fromId);
}

function extractDeepSeekUpdates($: CheerioAPI, source: WebPageSubscription, entries: Map<string, WebPageEntry>): void {
  const listingUrl = canonicalUrl(source.url, source.url);
  if (!listingUrl) {
    return;
  }

  $("article h2").each((_, h2Node) => {
    const h2 = $(h2Node);
    const publishedAt = extractDateFromH2(cleanHeadingText(h2.text()), h2.attr("id"));
    if (!publishedAt) {
      return;
    }

    let cursor = h2.next();
    while (cursor.length > 0 && !cursor.is("h2")) {
      if (cursor.is("h3")) {
        const h3 = cursor;
        const h3Id = cleanText(h3.attr("id"));
        const title = cleanHeadingText(h3.clone().find("a.hash-link").remove().end().text());
        let newsUrl: string | undefined;
        const summaryParts: string[] = [];

        let sectionNode = h3.next();
        while (sectionNode.length > 0 && !sectionNode.is("h2, h3")) {
          if (!newsUrl) {
            const links = sectionNode.is("a[href]") ? sectionNode : sectionNode.find("a[href]");
            links.each((__, linkNode) => {
              if (newsUrl) {
                return;
              }
              const candidate = canonicalUrl($(linkNode).attr("href"), source.url);
              if (
                candidate &&
                new URL(candidate).origin === DEEPSEEK_API_ORIGIN &&
                new URL(candidate).pathname.startsWith(NEWS_PATH_PREFIX) &&
                matchesPath(candidate, source.pathPrefixes)
              ) {
                newsUrl = candidate;
              }
            });
          }

          const paragraphs = sectionNode.is("p") ? sectionNode : sectionNode.find("p");
          paragraphs.each((__, pNode) => {
            const text = cleanText(
              $(pNode)
                .text()
                .replace(/\u200b/gu, "")
            );
            if (text) {
              summaryParts.push(text);
            }
          });

          sectionNode = sectionNode.next();
        }

        const url = newsUrl ?? (h3Id ? `${listingUrl}/#${encodeURIComponent(h3Id)}` : undefined);
        if (
          url &&
          title &&
          new URL(url).origin === DEEPSEEK_API_ORIGIN &&
          matchesPath(url, source.pathPrefixes) &&
          !entries.has(url)
        ) {
          const summary = cleanText(summaryParts.join(" "))?.slice(0, MAX_SUMMARY_LENGTH);
          addWebPageEntry(entries, { url, title, publishedAt, summary });
        }

        cursor = sectionNode;
        continue;
      }
      cursor = cursor.next();
    }
  });
}

export const deepseekAdapter = createListingSiteAdapter(
  DEEPSEEK_API_HOSTNAME,
  UPDATES_LISTING_PATH,
  extractDeepSeekUpdates
);
