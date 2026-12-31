import type {
  MergedSearchSource,
  NativeSearchReceipt,
  ProviderFallback,
  SearchFallback,
  SearchUsage
} from "../../../../acquisition/index.js";
import { omitUndefined } from "../../../../kernel/index.js";
import type {
  NewsHitDecision,
  NewsHitRejectionReason,
  NewsQueryIntent,
  NewsStoryDecision,
  NewsTopic,
  NewsTopicQuery
} from "../value-objects/news.js";

/** Native-search receipt. The public audit key is applied by the module entry. */
export type NewsNativeReceipt = NativeSearchReceipt;

export type NewsQueryPage = {
  provider?: string;
  searchUsage?: SearchUsage;
  fallback?: SearchFallback;
  /** Present when a fallback provider answered because the primary failed. */
  providerFallback?: ProviderFallback;
  /** Per-source outcomes when several providers were searched in parallel. */
  mergedSources?: readonly MergedSearchSource[];
  logId?: string;
  resultCount: number;
  results: readonly unknown[];
  receipt?: NewsNativeReceipt;
  /** Set by the module entry when the page was compiled by a model search. */
  modelCompiled?: boolean;
};

export type NewsQueryFailure = {
  code?: string;
  message: string;
  receipt?: NewsNativeReceipt;
};

export type NewsQuerySettlement =
  | { readonly _tag: "Fulfilled"; readonly value: NewsQueryPage }
  | { readonly _tag: "Rejected"; readonly reason: NewsQueryFailure };

export type NewsQueryAuditDraft = {
  queryId: string;
  query: string;
  intent: NewsQueryIntent;
  topicId: string;
  topicLabel: string;
  status: "ok" | "failed" | "skipped";
  provider?: NewsQueryPage["provider"];
  searchUsage?: NewsQueryPage["searchUsage"];
  fallback?: NewsQueryPage["fallback"];
  providerFallback?: NewsQueryPage["providerFallback"];
  mergedSources?: NewsQueryPage["mergedSources"];
  logId?: string;
  reportedResultCount?: number;
  fetched: number;
  accepted: number;
  rejected: Partial<Record<NewsHitRejectionReason, number>>;
  errorCode?: string;
  error?: string;
  receipt?: NewsNativeReceipt;
};

export type NewsBriefAuditDraft = {
  queries: NewsQueryAuditDraft[];
  counts: {
    fetched: number;
    acceptedHits: number;
    rejectedHits: number;
    canonicalDuplicates: number;
    deduplicatedStories: number;
    selectedStories: number;
    duplicateTitleStories: number;
    topicQuotaFilteredStories: number;
    briefCapFilteredStories: number;
  };
};

export type NewsAuditRequest = {
  query: NewsTopicQuery;
  topic: NewsTopic;
  input?: { query: string };
};

export type NewsSourceStatus = {
  state: "healthy" | "recovered" | "partial" | "unavailable";
  queries: number;
  completed: number;
  recovered: number;
  incompleteTopics: string[];
  notes: string[];
};

function rejectionCounts(decisions: NewsHitDecision[]): Partial<Record<NewsHitRejectionReason, number>> {
  const counts: Partial<Record<NewsHitRejectionReason, number>> = {};
  for (const decision of decisions) {
    if (decision.status !== "rejected" || !decision.reason) {
      continue;
    }
    counts[decision.reason] = (counts[decision.reason] ?? 0) + 1;
  }
  return counts;
}

function countStoryReason(decisions: NewsStoryDecision[], reason: NonNullable<NewsStoryDecision["reason"]>): number {
  return decisions.filter((decision) => decision.reason === reason).length;
}

export function buildNewsAudit(
  requests: NewsAuditRequest[],
  settled: readonly NewsQuerySettlement[],
  decisions: NewsHitDecision[],
  storyDecisions: NewsStoryDecision[],
  deduplicatedStories: number,
  selectedStories: number
): NewsBriefAuditDraft {
  const queries = requests.map(({ query, topic, input }, index): NewsQueryAuditDraft => {
    const result = settled[index]!;
    const queryDecisions = decisions.filter(({ hit }) => hit.queryId === query.id);
    const base = {
      queryId: query.id,
      query: input?.query ?? query.text,
      intent: query.intent,
      topicId: topic.id,
      topicLabel: topic.label
    };
    if (result._tag === "Rejected") {
      const deferred = ["query_deferred", "local_budget_exhausted"].includes(result.reason.code ?? "");
      const status: NewsQueryAuditDraft["status"] = result.reason.code !== undefined && deferred ? "skipped" : "failed";
      return omitUndefined({
        ...base,
        status,
        fetched: 0,
        accepted: 0,
        rejected: {},
        errorCode: result.reason.code,
        receipt: result.reason.receipt,
        error: result.reason.message
      });
    }
    const status: NewsQueryAuditDraft["status"] = "ok";
    return omitUndefined({
      ...base,
      status,
      logId: result.value.logId || undefined,
      provider: result.value.provider || undefined,
      searchUsage: result.value.searchUsage || undefined,
      fallback: result.value.fallback || undefined,
      providerFallback: result.value.providerFallback || undefined,
      mergedSources: result.value.mergedSources || undefined,
      receipt: result.value.receipt || undefined,
      reportedResultCount: result.value.resultCount,
      fetched: result.value.results.length,
      accepted: queryDecisions.filter(({ status }) => status === "accepted").length,
      rejected: rejectionCounts(queryDecisions)
    });
  });
  const acceptedHits = decisions.filter(({ status }) => status === "accepted").length;
  return {
    queries,
    counts: {
      fetched: decisions.length,
      acceptedHits,
      rejectedHits: decisions.length - acceptedHits,
      canonicalDuplicates: acceptedHits - deduplicatedStories,
      deduplicatedStories,
      selectedStories,
      duplicateTitleStories: countStoryReason(storyDecisions, "duplicate-title"),
      topicQuotaFilteredStories: countStoryReason(storyDecisions, "topic-quota"),
      briefCapFilteredStories: countStoryReason(storyDecisions, "brief-cap")
    }
  };
}

export function summarizeNewsSources(
  requests: NewsAuditRequest[],
  settled: readonly NewsQuerySettlement[],
  modelCaution?: string
): { sourceStatus: NewsSourceStatus; warnings: string[] } {
  const completed = settled.filter((result) => result._tag === "Fulfilled").length;
  const recovered = settled.filter(
    (result) =>
      result._tag === "Fulfilled" &&
      result.value.fallback?.searched &&
      !result.value.fallback.incomplete &&
      !["no-eligible-results", "complement"].includes(result.value.fallback.reason)
  ).length;
  const incompleteTopics = [
    ...new Set(
      requests
        .filter((_, index) => {
          const result = settled[index]!;
          return (
            result._tag === "Rejected" ||
            result.value.fallback?.incomplete ||
            result.value.searchUsage?.source === "cache"
          );
        })
        .map(({ topic }) => topic.label)
    )
  ];
  const failedTopics = [
    ...new Set(
      requests
        .filter((_, index) => {
          const result = settled[index]!;
          return (
            (result._tag === "Rejected" &&
              !["query_deferred", "local_budget_exhausted"].includes(result.reason.code ?? "")) ||
            (result._tag === "Fulfilled" && Boolean(result.value.fallback?.incomplete))
          );
        })
        .map(({ topic }) => topic.label)
    )
  ];
  const state =
    completed === 0 ? "unavailable" : incompleteTopics.length ? "partial" : recovered ? "recovered" : "healthy";
  const sourcePlans = settled.flatMap((result) =>
    result._tag === "Fulfilled" && result.value.fallback ? [result.value.fallback] : []
  );
  const searchedSources = sourcePlans.reduce((total, plan) => total + (plan.sources?.length ?? 0), 0);
  const deferredSources = sourcePlans.reduce((total, plan) => total + (plan.skippedSources?.length ?? 0), 0);
  const notes = recovered ? [`${recovered} 个查询已由备用来源完成；不代表覆盖全部新闻`] : [];
  const deferred = settled.filter(
    (result) => result._tag === "Rejected" && result.reason.code === "query_deferred"
  ).length;
  const limited = settled.filter(
    (result) => result._tag === "Rejected" && result.reason.code === "local_budget_exhausted"
  ).length;
  const cached = settled.flatMap((result) =>
    result._tag === "Fulfilled" && result.value.searchUsage?.source === "cache"
      ? [result.value.searchUsage.fetchedAt]
      : []
  );
  if (deferred) {
    notes.push(`本轮按预算轮换采集 ${requests.length - deferred}/${requests.length} 组主题`);
  }
  if (limited) {
    notes.push(`搜索请求预算已用完，${limited} 组未刷新；未转用其他付费搜索`);
  }
  if (cached.length) {
    notes.push(`复用 ${cached.length} 组搜索缓存，最早采集于 ${cached.sort()[0]}；不代表此后没有更新`);
  }
  if (deferredSources) {
    notes.push(`本轮按预算轮换检索 ${searchedSources} 组官网查询，另 ${deferredSources} 组留待后续轮次`);
  }
  const modelNotes =
    modelCaution &&
    settled.some(
      (result) => result._tag === "Fulfilled" && result.value.modelCompiled && result.value.results.length > 0
    )
      ? [modelCaution]
      : [];
  notes.push(...modelNotes);
  return {
    sourceStatus: {
      state,
      queries: requests.length,
      completed,
      recovered,
      incompleteTopics,
      notes
    },
    warnings:
      state === "unavailable"
        ? [
            limited ? "搜索预算已用完，无法判断本期是否有新增资讯" : "资讯采集失败，无法判断本期是否有新增资讯",
            ...notes
          ]
        : state === "partial"
          ? [...(failedTopics.length ? [`部分主题采集失败：${failedTopics.join("、")}`] : []), ...notes]
          : []
  };
}
