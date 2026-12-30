import type { SearchInput, SearchPage } from "../../acquisition/index.js";

import {
  postSearchJson,
  resolveSearchClientConfig,
  type ResolvedSearchClientConfig,
  type SearchClientOptions
} from "../shared/search-plumbing.js";
import { DoubaoSearchError, parseDoubaoResponse } from "./dto.js";

type SearchInputContract = {
  query: string;
  count: number;
  day: string;
  sinceDay?: string;
  sourcePolicy: string;
};

/** @internal */
export function validateDoubaoInput(input: SearchInputContract): void {
  if (input.query.trim() === "" || input.query.length > 100) {
    throw new Error("Doubao search query must contain 1 to 100 characters.");
  }
  if (!Number.isInteger(input.count) || input.count < 1 || input.count > 50) {
    throw new Error("Doubao web search count must be between 1 and 50.");
  }
  if (input.sinceDay && (!/^\d{4}-\d{2}-\d{2}$/u.test(input.sinceDay) || input.sinceDay > input.day)) {
    throw new Error("Invalid search start date.");
  }
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(input.day)) {
    throw new Error("Doubao search day must use YYYY-MM-DD.");
  }
}

const DOUBAO_DEFAULTS = {
  apiKeyEnv: "DOUBAO_SEARCH_API_KEY",
  baseUrl: "https://open.feedcoopapi.com/search_api/web_search"
} as const;

export class DoubaoSearchClient {
  private readonly config: ResolvedSearchClientConfig;

  constructor(options: SearchClientOptions) {
    this.config = resolveSearchClientConfig(options, DOUBAO_DEFAULTS);
  }

  async search(input: SearchInput): Promise<SearchPage> {
    validateDoubaoInput(input);
    const filter: Record<string, unknown> = { NeedUrl: true };
    if (input.sourcePolicy === "official") {
      filter.AuthInfoLevel = 1;
    }

    const { response, retryAfterMs } = await postSearchJson({
      url: this.config.baseUrl,
      apiKey: this.config.apiKey,
      timeoutMs: this.config.timeoutMs,
      body: {
        Query: input.query,
        SearchType: "web",
        Count: input.count,
        Filter: filter,
        TimeRange: `${input.sinceDay ?? input.day}..${input.day}`,
        // Topic queries already encode one bounded event intent. Rewriting broadens them back
        // into generic discovery queries and lowers precision.
        QueryControl: { QueryRewrite: false },
        ContentFormats: "markdown"
      },
      fetchImpl: this.config.fetchImpl,
      error: (code, message, options) => new DoubaoSearchError(code, message, options)
    });

    return parseDoubaoResponse(await response.json(), retryAfterMs).page;
  }
}
