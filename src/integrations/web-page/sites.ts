import { load } from "cheerio";

import type { WebPageSubscription } from "../../acquisition/index.js";

import { anthropicAdapter } from "./anthropic.js";
import { extractGenericWebPageEntries, type WebPageEntry, type WebPageSiteAdapter } from "./dto.js";

const siteAdapters: readonly WebPageSiteAdapter[] = [anthropicAdapter];

export function extractWebPageEntries(
  html: string,
  source: WebPageSubscription,
  adapters: readonly WebPageSiteAdapter[] = siteAdapters
): WebPageEntry[] {
  const $ = load(html);
  const hostname = new URL(source.url).hostname;
  const adapter = adapters.find((candidate) => candidate.hostname === hostname);
  return adapter ? adapter.extract($, source) : extractGenericWebPageEntries($, source);
}
