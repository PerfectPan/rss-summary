import { load } from "cheerio";

import type { WebPageSubscription } from "../../acquisition/index.js";

import { anthropicAlignmentAdapter } from "./anthropic-alignment.js";
import { anthropicAdapter } from "./anthropic.js";
import { antigravityAdapter } from "./antigravity.js";
import { deepseekAdapter } from "./deepseek.js";
import { extractGenericWebPageEntries, type WebPageEntry, type WebPageSiteAdapter } from "./dto.js";
import { kimiAdapter } from "./kimi.js";
import { openaiAdapter } from "./openai.js";
import { zaiAdapter } from "./zai.js";

const siteAdapters: readonly WebPageSiteAdapter[] = [
  anthropicAdapter,
  anthropicAlignmentAdapter,
  openaiAdapter,
  antigravityAdapter,
  kimiAdapter,
  deepseekAdapter,
  zaiAdapter
];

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
