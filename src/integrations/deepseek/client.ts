import type { SearchInput, SearchPage } from "../../acquisition/index.js";

import {
  errorText,
  postSearchJson,
  resolveSearchClientConfig,
  type ResolvedSearchClientConfig,
  type SearchClientOptions
} from "../shared/search-plumbing.js";
import { DeepSeekSearchError, parseDeepSeekResponse } from "./dto.js";

type SearchInputContract = {
  query: string;
  count: number;
};

/** The endpoint rejects queries longer than 128 characters. */
const maxOutgoingQueryLength = 128;

/** @internal */
export function validateDeepSeekInput(input: SearchInputContract): void {
  if (input.query.trim() === "" || input.query.length > 128) {
    throw new Error("DeepSeek search query must contain 1 to 128 characters.");
  }
  if (!Number.isInteger(input.count) || input.count < 1 || input.count > 50) {
    throw new Error("DeepSeek search count must be between 1 and 50.");
  }
}

/**
 * The endpoint has no time-range parameter, but its query text accepts the
 * `after:` operator with Beijing calendar-day boundaries, and without it
 * relevance dominates over recency. Append the window's first calendar day
 * (as seen from the caller's timezone offset) unless the query already
 * constrains the window itself, truncating the keywords — never the operator —
 * to stay within the length limit.
 * @internal
 */
export function deepSeekOutgoingQuery(query: string, sinceDay?: string): string {
  if (!sinceDay) {
    return query;
  }
  if (/(?:^|\s)after:\d/u.test(query)) {
    return query;
  }
  const operator = `after:${sinceDay}`;
  const keywordBudget = maxOutgoingQueryLength - operator.length - 1;
  const keywords = query.trimEnd().slice(0, Math.max(0, keywordBudget)).trimEnd();
  return `${keywords} ${operator}`;
}

const DEEPSEEK_DEFAULTS = {
  apiKeyEnv: "DEEPSEEK_API_KEY",
  baseUrl: "https://api.deepseek.com/v1/tools/search"
} as const;

export class DeepSeekSearchClient {
  private readonly config: ResolvedSearchClientConfig;

  constructor(options: SearchClientOptions) {
    this.config = resolveSearchClientConfig(options, DEEPSEEK_DEFAULTS);
  }

  async search(input: SearchInput): Promise<SearchPage> {
    validateDeepSeekInput(input);
    // The `after:` operator only narrows results; callers still re-check
    // publication times against their exact window when consuming the page.
    const outgoingQuery = deepSeekOutgoingQuery(input.query, input.sinceDay);
    const { response, retryAfterMs } = await postSearchJson({
      url: this.config.baseUrl,
      apiKey: this.config.apiKey,
      timeoutMs: this.config.timeoutMs,
      body: { query: outgoingQuery, count: input.count },
      fetchImpl: this.config.fetchImpl,
      error: (code, message, options) => new DeepSeekSearchError(code, message, options)
    });
    let body: unknown;
    try {
      body = await response.json();
    } catch (cause) {
      throw new DeepSeekSearchError("invalid_response", errorText(cause), { retryAfterMs });
    }
    return parseDeepSeekResponse(body, retryAfterMs).page;
  }
}
