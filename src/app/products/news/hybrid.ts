import {
  isSearchFailure,
  NewsSearchError,
  resolveNewsCredibility,
  shareSearchBudget,
  type NewsSearchInput
} from "../../../acquisition/index.js";
import type { AuditedSearchPage as NewsSearchPage } from "../../../integrations/grok/index.js";
import { canonicalizeUrl } from "../../../kernel/index.js";
import {
  buildNewsStoriesWithAudit,
  projectNewsHit,
  publicationFitsWindow,
  type NewsSearchHit,
  type NewsTimeWindow
} from "../../../editorial/index.js";
import type { NewsTopic, NewsTopicQuery } from "./output.js";
import type { GlmResearch, ResearchPage, ResearchSearchResult } from "../../../integrations/glm/index.js";

export type NewsSearchRequest = {
  input: NewsSearchInput;
  query: NewsTopicQuery;
  topic: NewsTopic;
};

type Options = {
  cachedSearch?: (input: NewsSearchInput) => Promise<NewsSearchPage | undefined>;
  search: (input: NewsSearchInput) => Promise<NewsSearchPage>;
  glm: GlmResearch;
  window: NewsTimeWindow;
  maxSearches: number;
  maxReads: number;
  queryIds?: string[];
  rotation?: number;
  combine?: boolean;
  recency?: "noLimit" | "oneWeek";
};

type HybridFallback = {
  reason: string;
  searched: boolean;
  searches: number;
  reads: number;
  incomplete: boolean;
  sources: string[];
  skippedSources: string[];
  warnings: string[];
  rawResults: number;
  domainRejected: number;
  invalidLinks: number;
};

type HybridState = {
  pages: Map<string, Promise<ResearchPage>>;
  quotaExhausted: boolean;
  reads: number;
  searches: number;
};

function toHit(result: NewsSearchPage["results"][number], { query, topic }: NewsSearchRequest): NewsSearchHit {
  return projectNewsHit(
    result,
    {
      topicId: topic.id,
      topicLabel: topic.label,
      sourcePolicy: topic.sourcePolicy,
      queryId: query.id,
      queryText: query.text,
      subjectAny: query.subjectAny,
      eventAny: query.eventAny,
      excludedAny: query.excludedAny
    },
    resolveNewsCredibility(result)
  );
}

async function fetchPrimary(
  options: Options,
  state: HybridState,
  input: NewsSearchInput
): Promise<{ primary?: NewsSearchPage; primaryError?: NewsSearchError }> {
  try {
    if (state.quotaExhausted) {
      const cached = await options.cachedSearch?.(input);
      if (!cached) {
        throw new NewsSearchError("10406", "Free quota exhausted in this brief run.");
      }
      return { primary: cached };
    }
    return { primary: await options.search(input) };
  } catch (error) {
    if (!isSearchFailure(error) || error.code.startsWith("local_budget_")) {
      // A local spending boundary must not silently spend another provider's quota.
      throw error;
    }
    if (error.code === "10406") {
      state.quotaExhausted = true;
    }
    return { primaryError: error };
  }
}

function createFallback(primaryError: NewsSearchError | undefined, acceptedCount: number): HybridFallback {
  return {
    reason: primaryError?.code ?? (acceptedCount ? "complement" : "no-eligible-results"),
    searched: false,
    searches: 0,
    reads: 0,
    incomplete: false,
    sources: [],
    skippedSources: [],
    warnings: [],
    rawResults: 0,
    domainRejected: 0,
    invalidLinks: 0
  };
}

function selectTargetDomains(
  domains: readonly string[],
  rotation: number,
  searchLimit: number,
  fallback: HybridFallback
): string[] {
  const offset = rotation % domains.length;
  const rotated = [...domains.slice(offset), ...domains.slice(0, offset)];
  const targets = rotated.slice(0, searchLimit);
  fallback.skippedSources = rotated.slice(searchLimit);
  if (fallback.skippedSources.length) {
    fallback.incomplete = targets.length === 0;
    fallback.warnings.push("GLM 搜索预算已用完");
  }
  return targets;
}

async function runGlmSearches(
  options: Options,
  state: HybridState,
  request: NewsSearchRequest,
  config: NonNullable<NewsTopicQuery["glm"]>,
  targets: readonly string[],
  fallback: HybridFallback
): Promise<{ completed: number; sourceResults: ResearchSearchResult[][] }> {
  let completed = 0;
  const sourceResults: ResearchSearchResult[][] = [];
  // Each call has one source constraint; rotate sources within the reserved query budget.
  for (const domain of targets) {
    state.searches++;
    fallback.searches++;
    fallback.searched = true;
    fallback.sources.push(domain);
    try {
      const found = await options.glm.search(
        config.sourceQueries?.[domain] ?? config.query,
        request.topic.sourcePolicy === "news" ? [] : [domain],
        options.recency ?? "oneWeek",
        (counts) => {
          fallback.rawResults += counts.rawResults;
          fallback.domainRejected += counts.domainRejected;
        },
        domain.endsWith(".cn") ? "cn" : "us"
      );
      sourceResults.push(found);
      completed++;
    } catch {
      fallback.incomplete = true;
      fallback.warnings.push("GLM 搜索不可用，保留原搜索结果");
    }
  }
  return { completed, sourceResults };
}

function interleaveCandidates(sourceResults: readonly ResearchSearchResult[][], count: number): ResearchSearchResult[] {
  return Array.from({ length: count }, (_, rank) =>
    sourceResults.flatMap((items) => (items[rank] ? [items[rank]!] : []))
  )
    .flat()
    .slice(0, count);
}

function matchCandidateDomain(
  url: string,
  config: NonNullable<NewsTopicQuery["glm"]>,
  sourcePolicy: NewsTopic["sourcePolicy"]
): { domain: string | undefined; parsed: URL } | undefined {
  const parsed = new URL(url);
  const domain = config.domains.find((host) => parsed.hostname === host || parsed.hostname.endsWith(`.${host}`));
  if (
    (!domain && sourcePolicy !== "news") ||
    !["https:", "http:"].includes(parsed.protocol) ||
    parsed.username ||
    parsed.password
  ) {
    return undefined;
  }
  return { domain, parsed };
}

function buildGlmResult(
  url: string,
  article: ResearchPage,
  parsed: URL,
  domain: string | undefined,
  rankPosition: number
): NewsSearchPage["results"][number] {
  return {
    id: `glm:${url}`,
    title: article.title,
    url,
    summary: article.content.slice(0, 3000),
    publishTime: article.publishedAt!,
    siteName: parsed.hostname,
    rankPosition,
    sourceVerification: {
      method: domain ? "configured-domain" : "article-read",
      domain: domain ?? parsed.hostname,
      policy: domain ? "official" : "news"
    },
    authInfoDescription: domain ? "优先参考来源 · 原文发布时间已校验" : "原文已读取 · 来源可信度未评级"
  };
}

function isVerifiableArticle(article: ResearchPage, url: string): boolean {
  return Boolean(
    canonicalizeUrl(article.url) === url && article.title.trim() && article.content.trim() && article.publishedAt
  );
}

async function appendGlmCandidates(
  options: Options,
  state: HybridState,
  context: {
    config: NonNullable<NewsTopicQuery["glm"]>;
    fallback: HybridFallback;
    readLimit: number;
    request: NewsSearchRequest;
    result: NewsSearchPage;
    sourceResults: readonly ResearchSearchResult[][];
  }
): Promise<void> {
  const { config, fallback, readLimit, request, result, sourceResults } = context;
  const seen = new Set<string>();
  for (const candidate of interleaveCandidates(sourceResults, request.input.count)) {
    const url = canonicalizeUrl(candidate.url);
    if (!url || seen.has(url)) {
      continue;
    }
    seen.add(url);
    const matched = matchCandidateDomain(url, config, request.topic.sourcePolicy);
    if (!matched) {
      fallback.invalidLinks++;
      fallback.warnings.push("GLM 候选不符合来源策略或 HTTP(S) 地址要求，已丢弃");
      continue;
    }
    let pending = state.pages.get(url);
    if (!pending) {
      if (state.reads >= options.maxReads || fallback.reads >= readLimit) {
        fallback.incomplete = true;
        fallback.warnings.push("GLM 原文读取预算已用完");
        break;
      }
      state.reads++;
      fallback.reads++;
      pending = options.glm.read(url);
      state.pages.set(url, pending);
    }
    let article: ResearchPage;
    try {
      article = await pending;
    } catch {
      fallback.incomplete = true;
      fallback.warnings.push("GLM 原文读取失败，未采用该候选");
      continue;
    }
    if (!isVerifiableArticle(article, url)) {
      fallback.warnings.push("GLM 原文缺少可验证的发布时间、正文或链接，未采用该候选");
      continue;
    }
    if (!publicationFitsWindow(article.publishedAt!, options.window)) {
      fallback.warnings.push("GLM 原文不在本期时间窗口或日期精度不足，未采用该候选");
      continue;
    }
    result.results.push(buildGlmResult(url, article, matched.parsed, matched.domain, result.results.length + 1));
  }
}

/** A brief owns its quota circuit and cache. Reserve budgets before any provider runs. */
export function createHybridNewsSearch(options: Options) {
  const state: HybridState = {
    pages: new Map(),
    quotaExhausted: false,
    reads: 0,
    searches: 0
  };
  const rotation = Math.max(0, options.rotation ?? 0);
  const share = (budget: number, id: string) => shareSearchBudget(budget, id, options.queryIds, rotation);

  return async (request: NewsSearchRequest): Promise<NewsSearchPage> => {
    const { primary, primaryError } = await fetchPrimary(options, state, request.input);
    const baseline = primary?.results ?? [];
    const accepted = buildNewsStoriesWithAudit(
      baseline.map((result) => toHit(result, request)),
      options.window
    ).stories;
    if ((accepted.length > 0 && !options.combine) || primary?.searchUsage?.source === "cache") {
      // The primary keeps its own provider label; a fallback page stays deepseek.
      return { ...primary!, provider: primary!.provider ?? "doubao" };
    }

    const fallback = createFallback(primaryError, accepted.length);
    const result: NewsSearchPage = {
      ...primary,
      provider: primary ? "mixed" : "glm",
      fallback,
      resultCount: baseline.length,
      results: [...baseline]
    };
    const config = request.query.glm;
    if (!config) {
      if (primaryError) {
        throw primaryError;
      }
      fallback.incomplete = true;
      fallback.warnings.push("未配置 GLM 可信来源");
      return result;
    }
    const searchLimit = Math.min(share(options.maxSearches, request.query.id), options.maxSearches - state.searches);
    const readLimit = share(options.maxReads, request.query.id);
    const targets = selectTargetDomains(config.domains, rotation, searchLimit, fallback);
    if (!targets.length && primaryError) {
      throw new NewsSearchError("search_budget", "Fallback search budget unavailable.");
    }
    const { completed, sourceResults } = await runGlmSearches(options, state, request, config, targets, fallback);
    if (!completed && primaryError) {
      throw new NewsSearchError("hybrid_unavailable", `Primary ${primaryError.code}; GLM search unavailable.`);
    }
    await appendGlmCandidates(options, state, { config, fallback, readLimit, request, result, sourceResults });
    if (
      (fallback.invalidLinks > 0 && result.results.length === baseline.length) ||
      (fallback.rawResults > 0 && fallback.domainRejected === fallback.rawResults)
    ) {
      fallback.incomplete = true;
      fallback.warnings.push("搜索结果无法提供可核验的文章链接");
    }
    fallback.warnings = [...new Set(fallback.warnings)];
    result.resultCount = result.results.length;
    return result;
  };
}
