import { omitUndefined } from "../../kernel/index.js";
import type { GlmPage } from "../../reading/index.js";

import { GlmSearchClient } from "./search/provider.js";
import type { ResearchSearchResult } from "./search/mapper.js";
import { readGlmPage } from "./reader/reader.js";

export type ResearchPage = GlmPage;

/** GLM search plus page reading, as used by the hybrid fallback. */
export type GlmResearch = {
  search: (
    query: string,
    domains: string[],
    recency?: "noLimit" | "oneDay" | "oneWeek",
    observe?: (counts: { rawResults: number; domainRejected: number }) => void,
    location?: "cn" | "us"
  ) => Promise<ResearchSearchResult[]>;
  read: (url: string) => Promise<ResearchPage>;
};

export function createGlmResearch(options: { apiKey: string; fetch?: typeof fetch; timeoutMs?: number }): GlmResearch {
  if (!options.apiKey.trim()) {
    throw new Error("GLM_CODING_API_KEY is required.");
  }
  const apiKey = options.apiKey.trim();
  const client = new GlmSearchClient(
    omitUndefined({
      apiKey,
      fetch: options.fetch,
      timeoutMs: options.timeoutMs || undefined
    })
  );
  return {
    search: (query, domains, recency, observe, location) => client.search(query, domains, recency, observe, location),
    read: (url) =>
      readGlmPage(
        url,
        omitUndefined({
          apiKey,
          fetch: options.fetch,
          timeoutMs: options.timeoutMs || undefined
        })
      )
  };
}
