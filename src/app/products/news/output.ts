import { types } from "node:util";

import { Option, Schema } from "effect";

import { isSearchFailure, type SearchSettlement } from "../../../acquisition/index.js";
import { omitUndefined } from "../../../kernel/index.js";
import {
  buildNewsAudit as buildNewsAuditDraft,
  summarizeNewsSources as summarizeNewsSourcesDraft,
  type NewsAuditRequest,
  type NewsBriefAuditDraft,
  type NewsNativeReceipt,
  type NewsQueryAuditDraft,
  type NewsQueryFailure,
  type NewsQueryPage,
  type NewsQuerySettlement
} from "../../../editorial/index.js";
export type { NewsAuditRequest } from "../../../editorial/index.js";
export type { NewsSourceStatus } from "../../../editorial/index.js";
import type { NewsSourceStatus } from "../../../editorial/index.js";
import type { SearchPage } from "../../../acquisition/index.js";
import type {
  DomainNewsTopic,
  DomainNewsTopicQuery,
  NewsHitDecision,
  NewsStoryDecision
} from "../../../editorial/index.js";

/**
 * Projections of the news audit for the external JSON structure: the provider
 * receipt field names and the model-caution wording live here so editorial
 * stays source-neutral.
 */
/** JSON key kept for news-topics.json. The concept file does not name the provider. */
export type NewsTopicQuery = DomainNewsTopicQuery & {
  glm?: {
    query: string;
    domains: string[];
    sourceQueries?: Record<string, string>;
  };
  /** Supplement-search keywords; one DeepSeek request per keyword. */
  deepseek?: { queries: string[] };
};

export type NewsTopic = Omit<DomainNewsTopic, "queries"> & {
  queries: NewsTopicQuery[];
};

type NewsQueryAudit = Omit<NewsQueryAuditDraft, "receipt"> & {
  grok?: NewsNativeReceipt;
};

export type NewsBriefAudit = Omit<NewsBriefAuditDraft, "queries"> & {
  queries: NewsQueryAudit[];
};

const modelSearchCaution = "含 X 平台资讯（经 Grok 搜索整理，未独立核验原文）";

function publishQueryAudit(query: NewsQueryAuditDraft): NewsQueryAudit {
  const { receipt, ...rest } = query;
  if (query.status !== "ok") {
    return omitUndefined({
      queryId: query.queryId,
      query: query.query,
      intent: query.intent,
      topicId: query.topicId,
      topicLabel: query.topicLabel,
      status: query.status,
      fetched: query.fetched,
      accepted: query.accepted,
      rejected: query.rejected,
      errorCode: query.errorCode,
      grok: receipt,
      error: query.error
    });
  }
  return {
    queryId: rest.queryId,
    query: rest.query,
    intent: rest.intent,
    topicId: rest.topicId,
    topicLabel: rest.topicLabel,
    status: "ok",
    ...(rest.logId ? { logId: rest.logId } : {}),
    ...(rest.provider ? { provider: rest.provider } : {}),
    ...(rest.searchUsage ? { searchUsage: rest.searchUsage } : {}),
    ...(rest.fallback ? { fallback: rest.fallback } : {}),
    ...(rest.providerFallback ? { providerFallback: rest.providerFallback } : {}),
    ...(rest.mergedSources ? { mergedSources: rest.mergedSources } : {}),
    ...(receipt ? { grok: receipt } : {}),
    reportedResultCount: rest.reportedResultCount,
    fetched: rest.fetched,
    accepted: rest.accepted,
    rejected: rest.rejected
  };
}

const nativeReceiptSchema = Schema.Struct({
  nativeTools: Schema.Array(Schema.String),
  nativeCallCount: Schema.optional(Schema.Number),
  elapsedMs: Schema.optional(Schema.Number),
  rejectedResults: Schema.Number,
  costUsd: Schema.optional(Schema.Number),
  totalTokens: Schema.optional(Schema.Number),
  inputTokens: Schema.optional(Schema.Number),
  cachedInputTokens: Schema.optional(Schema.Number),
  outputTokens: Schema.optional(Schema.Number)
});

const decodeNativeReceipt = Schema.decodeUnknownOption(nativeReceiptSchema);

function readNativeReceipt(value: unknown): NewsNativeReceipt | undefined {
  const decoded = decodeNativeReceipt(value);
  if (Option.isNone(decoded)) {
    return undefined;
  }
  return { ...decoded.value, nativeTools: [...decoded.value.nativeTools] };
}

function errorText(value: unknown): string {
  return types.isNativeError(value) ? value.message : String(value);
}

function normalizeSettlement(settlement: SearchSettlement): NewsQuerySettlement {
  if (settlement._tag === "Fulfilled") {
    const page = settlement.value as SearchPage & { grok?: NewsNativeReceipt };
    const receipt = page.grok ? page.grok : undefined;
    const grokContributed =
      page.provider === "grok" &&
      (page.mergedSources
        ? page.mergedSources.some((source) => source.source === "grok" && source.contributed > 0)
        : page.results.length > 0);
    const value: NewsQueryPage = {
      ...(page.provider ? { provider: page.provider } : {}),
      ...(page.searchUsage ? { searchUsage: page.searchUsage } : {}),
      ...(page.fallback ? { fallback: page.fallback } : {}),
      ...(page.providerFallback ? { providerFallback: page.providerFallback } : {}),
      ...(page.mergedSources ? { mergedSources: page.mergedSources } : {}),
      ...(page.logId ? { logId: page.logId } : {}),
      resultCount: page.resultCount,
      results: page.results,
      ...(receipt ? { receipt } : {}),
      ...(grokContributed ? { modelCompiled: true } : {})
    };
    return { _tag: "Fulfilled", value };
  }
  const reason = settlement.reason;
  const tagged = isSearchFailure(reason);
  const grokReceipt = tagged && "grok" in reason ? readNativeReceipt(reason.grok) : undefined;
  const failure: NewsQueryFailure = {
    ...(tagged ? { code: reason.code } : {}),
    message: errorText(reason),
    ...(grokReceipt ? { receipt: grokReceipt } : {})
  };
  return { _tag: "Rejected", reason: failure };
}

export function buildNewsAudit(
  requests: readonly NewsAuditRequest[],
  settled: readonly SearchSettlement[],
  decisions: NewsHitDecision[],
  storyDecisions: NewsStoryDecision[],
  deduplicatedStories: number,
  selectedStories: number
): NewsBriefAudit {
  const draft = buildNewsAuditDraft(
    [...requests],
    settled.map(normalizeSettlement),
    decisions,
    storyDecisions,
    deduplicatedStories,
    selectedStories
  );
  return { ...draft, queries: draft.queries.map(publishQueryAudit) };
}

export function summarizeNewsSources(
  requests: readonly NewsAuditRequest[],
  settled: readonly SearchSettlement[]
): { sourceStatus: NewsSourceStatus; warnings: string[] } {
  const { sourceStatus, warnings } = summarizeNewsSourcesDraft(
    [...requests],
    settled.map(normalizeSettlement),
    modelSearchCaution
  );
  // The fallback provider has no time-range filter; the exact-window re-check
  // every result already passes is the disclosure that matters here.
  const outageBackedUp = settled.filter((result) => {
    if (result._tag !== "Fulfilled") {
      return false;
    }
    const triggeredBy = result.value.providerFallback?.triggeredBy;
    return triggeredBy !== undefined && triggeredBy !== "query_deferred";
  }).length;
  if (outageBackedUp) {
    sourceStatus.notes = [
      ...sourceStatus.notes,
      `${outageBackedUp} 组查询由备用来源 DeepSeek 补查（已按发布时间重新核对窗口）`
    ];
  }
  // Deferred queries the primary never executed; the supplement covered them.
  const deferredBackedUp = settled.filter(
    (result) => result._tag === "Fulfilled" && result.value.providerFallback?.triggeredBy === "query_deferred"
  ).length;
  if (deferredBackedUp) {
    sourceStatus.notes = [...sourceStatus.notes, `${deferredBackedUp} 组查询由 DeepSeek 补充采集`];
  }
  return { sourceStatus, warnings };
}
