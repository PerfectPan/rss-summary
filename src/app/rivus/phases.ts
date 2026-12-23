import { Option, Schema } from "effect";

import type { RunAudit } from "../../delivery/index.js";
import {
  applyEditorialSelectionToAudit,
  buildDailyAiDigest,
  dailyAiCategories,
  excludeSubscriptionResearchFailures,
  NewsDraftValidationError,
  normalizeNewsSourceName,
  subscriptionSummaryMaxLength,
  validateNewsEditorialDraft,
  validateSubscriptionResearch,
  validateSubscriptionSelectionDraft,
  type NewsEditorialIssue,
  type NewsEvidence,
  type NewsStory,
  type SelectedNewsStory,
  type SubscriptionEvidence
} from "../../editorial/index.js";
import {
  applySubscriptionSelection,
  buildSubscriptionEditorial,
  buildSubscriptionEvidence
} from "../products/subscriptions/output.js";
import { digestView } from "../render/layouts/digest.js";
import { dailyAiView } from "../render/layouts/daily-ai.js";
import { newsView } from "../render/layouts/news.js";
import { renderViewMarkdown } from "../render/markdown.js";
import { dailyAiEditorialPolicy } from "../products/daily-ai/tool.js";
import { createDailyAiDeliveryReceipt, saveDailyAiDiagnostics } from "../../delivery/index.js";
import { generateDailyAiDigest, type DailyAiDigestResult } from "../products/daily-ai/flow.js";
import {
  collectRivusNewsBrief,
  type CollectedRivusNewsBrief,
  type RivusNewsBriefOutput,
  type RivusNewsBriefResult
} from "../products/news/flow.js";
import { executeNewsBrief, newsEditorialPolicy } from "../products/news/tool.js";
import { runPluginEffect } from "../runtime.js";
import {
  collectRivusDigest,
  generateRivusDigest,
  type CollectedRivusDigest,
  type RivusDigestResult
} from "../products/subscriptions/tool.js";

const subscriptionSummaryLength =
  `one topic in about 300 Chinese characters, at most ${subscriptionSummaryMaxLength} Unicode code points` as const;

export type RivusSubscriptionToolResult =
  | {
      day?: string;
      editorialContract: {
        outputShape: "Array<{ref, summary}>";
        summaryLength: typeof subscriptionSummaryLength;
        summaryPolicy: "write summaries only for evidence with summaryPolicy=required";
      };
      evidence: SubscriptionEvidence[];
      generatedAt: string;
      phase: "collect";
    }
  | {
      day?: string;
      editorialContract: {
        decisionShape: "Array<{ref, selected, reason}>";
        selectionPolicy: "select only items worth sending; an empty selection suppresses delivery";
      };
      evidence: SubscriptionEvidence[];
      generatedAt: string;
      phase: "select";
      selectedCount: number;
      selection: ReadonlyArray<{ ref: string; selected: boolean; reason: string }>;
    }
  | SubscriptionRenderResult;

type SubscriptionRenderResult = RivusDigestResult & {
  phase: "render";
  selectedCount: number;
  selection: ReadonlyArray<{ ref: string; selected: boolean; reason: string }>;
};

type SubscriptionToolDependencies = {
  collect?: (value: unknown) => Promise<CollectedRivusDigest>;
  generate?: (value: unknown) => Promise<RivusDigestResult>;
};

function cacheKey(request: Record<string, unknown>): string {
  return JSON.stringify(
    Object.fromEntries(Object.entries(request).sort(([left], [right]) => left.localeCompare(right)))
  );
}

function trimCache<T>(cache: Map<string, T>): void {
  while (cache.size > 8) {
    cache.delete(cache.keys().next().value!);
  }
}

async function resolveCachedCollection<T>(
  cache: Map<string, T>,
  key: string,
  refresh: boolean,
  collect: () => Promise<T>,
  onCollected?: (collected: T) => Promise<void>
): Promise<T> {
  let collected = cache.get(key);
  if (refresh || !collected) {
    collected = await collect();
    cache.set(key, collected);
    trimCache(cache);
    if (onCollected) {
      await onCollected(collected);
    }
  }
  return collected;
}

const decodeInputRecord = Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.Unknown));

function parsePhaseInput(
  value: unknown,
  label: string,
  allowedPhases: readonly string[],
  requireOccurrence: boolean
): {
  phase: string | undefined;
  request: Record<string, unknown>;
  record: Record<string, unknown>;
} {
  const decoded = decodeInputRecord(value);
  if (Option.isNone(decoded)) {
    throw new Error(`${label} input must be an object.`);
  }
  const record = decoded.value;
  const phase = record.phase;
  if (phase !== undefined && (typeof phase !== "string" || !allowedPhases.includes(phase))) {
    throw new Error(`phase must be ${allowedPhases.join(", ")}.`);
  }
  if (requireOccurrence && phase && typeof record.occurrence !== "string") {
    throw new Error("multi-phase subscription execution requires occurrence.");
  }
  const { draft: _draft, phase: _phase, research: _research, selection: _selection, ...request } = record;
  return { phase: typeof phase === "string" ? phase : undefined, request, record };
}

/** Three-phase Tool executor: collect evidence, select worthwhile items, then render model copy. */
export function createRivusSubscriptionExecutor(
  dependencies: SubscriptionToolDependencies = {}
): (value: unknown) => Promise<RivusSubscriptionToolResult | RivusDigestResult> {
  const collect = dependencies.collect ?? collectRivusDigest;
  const generate = dependencies.generate ?? generateRivusDigest;
  // Session cache: at most 8 collected requests, evicted in insertion order.
  const cache = new Map<string, CollectedRivusDigest>();

  return async (value) => {
    const { phase, request, record } = parsePhaseInput(
      value,
      "Subscription Tool",
      ["collect", "select", "render"],
      true
    );
    if (!phase) {
      return generate(request);
    }
    const input = {
      draft: record.draft,
      phase: phase as "collect" | "select" | "render",
      ...(record.research === undefined ? {} : { research: record.research }),
      request,
      ...(record.selection === undefined ? {} : { selection: record.selection })
    };

    const key = cacheKey(input.request);
    const collected = await resolveCachedCollection(cache, key, input.phase === "collect", () =>
      collect(input.request)
    );
    if (input.phase === "collect") {
      return {
        ...(collected.day ? { day: collected.day } : {}),
        editorialContract: {
          outputShape: "Array<{ref, summary}>",
          summaryLength: subscriptionSummaryLength,
          summaryPolicy: "write summaries only for evidence with summaryPolicy=required"
        },
        evidence: buildSubscriptionEvidence(collected.document),
        generatedAt: collected.document.generatedAt,
        phase: "collect"
      };
    }

    if (input.phase === "select") {
      const evidence = buildSubscriptionEvidence(collected.document);
      const selection = validateSubscriptionSelectionDraft(input.selection, evidence);
      return {
        ...(collected.day ? { day: collected.day } : {}),
        editorialContract: {
          decisionShape: "Array<{ref, selected, reason}>",
          selectionPolicy: "select only items worth sending; an empty selection suppresses delivery"
        },
        evidence: buildSubscriptionEvidence(collected.document),
        generatedAt: collected.document.generatedAt,
        phase: "select",
        selectedCount: selection.decisions.filter((item) => item.selected).length,
        selection: selection.decisions
      };
    }

    const evidence = buildSubscriptionEvidence(collected.document);
    const selection = validateSubscriptionSelectionDraft(input.selection, evidence);
    const research = validateSubscriptionResearch(input.research, evidence);
    const researchedRefs = new Set(research.map((item) => item.ref));
    const missingResearchRefs = new Set(
      evidence
        .filter(
          (item) =>
            item.summaryPolicy === "required" && selection.selectedRefs.has(item.id) && !researchedRefs.has(item.id)
        )
        .map((item) => item.id)
    );
    const effectiveSelection = excludeSubscriptionResearchFailures(
      selection,
      new Set([...research.filter((item) => item.status === "failed").map((item) => item.ref), ...missingResearchRefs])
    );
    const selectedDocument = applySubscriptionSelection(collected.document, effectiveSelection);
    const effectiveResearch = research.filter(
      (item) => item.status === "ok" && effectiveSelection.selectedRefs.has(item.ref)
    );
    const editorial = buildSubscriptionEditorial(selectedDocument, input.draft, effectiveResearch);
    const document = collected.day ? { ...selectedDocument, displayDate: collected.day } : selectedDocument;
    const paperCandidateCount = document.candidates.filter((candidate) => candidate.category === "paper").length;
    const selectedCount = document.candidates.length - paperCandidateCount;
    const audit = document.audit
      ? applyEditorialSelectionToAudit(document.audit as RunAudit, effectiveSelection.decisions, selectedCount)
      : undefined;
    cache.delete(key);
    return {
      candidateCount: document.candidates.length - paperCandidateCount,
      generatedAt: document.generatedAt,
      markdown: renderViewMarkdown(digestView(document, { summaries: editorial.summaries })),
      paperCandidateCount,
      phase: "render",
      selectedCount,
      selection: effectiveSelection.decisions,
      ...(document.windowLabel ? { windowLabel: document.windowLabel } : {}),
      ...(audit ? { audit } : {})
    };
  };
}

export type RivusDailyAiToolResult =
  | {
      phase: "collect";
      day: string;
      windowLabel: string;
      generatedAt: string;
      evidence: DailyAiDigestResult["evidence"];
      warnings: string[];
      sourceAudit: {
        xAccounts: DailyAiDigestResult["sourceAudit"]["xAccounts"];
        industry?: Pick<NonNullable<DailyAiDigestResult["sourceAudit"]["industry"]>, "counts" | "sources">;
      };
      editorialContract: {
        categories: readonly string[];
        itemTarget: string;
        outputShape: string;
        selectionPolicy: string;
      };
    }
  | (Pick<DailyAiDigestResult, "day" | "windowLabel" | "generatedAt" | "warnings" | "deliveryReceipt"> & {
      phase: "render";
      itemCount: number;
      markdown: string;
      audit: Pick<DailyAiDigestResult["audit"], "editorialIssues">;
    });

type DailyAiExecutorDependencies = {
  collect?: (value: unknown) => Promise<DailyAiDigestResult>;
  saveDiagnostics?: (snapshot: Parameters<typeof saveDailyAiDiagnostics>[0]) => Promise<void>;
};

function parseToolInput(value: unknown): {
  occurrence: string;
  phase: "collect" | "render";
  draft?: unknown;
} {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Daily AI Tool input must be an object.");
  }
  const record = value as Record<string, unknown>;
  const occurrence = record.occurrence;
  if (typeof occurrence !== "string" || !Number.isFinite(Date.parse(occurrence))) {
    throw new Error("occurrence must be a valid date-time.");
  }
  if (record.phase !== "collect" && record.phase !== "render") {
    throw new Error("phase must be collect or render.");
  }
  return { occurrence, phase: record.phase, draft: record.draft };
}

export function createRivusDailyAiDigestExecutor(
  dependencies: DailyAiExecutorDependencies = {}
): (value: unknown) => Promise<RivusDailyAiToolResult> {
  const collect = dependencies.collect ?? generateDailyAiDigest;
  const saveDiagnostics = dependencies.saveDiagnostics ?? saveDailyAiDiagnostics;
  const cache = new Map<string, DailyAiDigestResult>();

  return async (value) => {
    const input = parseToolInput(value);
    const collected = await resolveCachedCollection(
      cache,
      input.occurrence,
      input.phase === "collect",
      () => collect({ occurrence: input.occurrence }),
      (result) => saveDiagnostics({ occurrence: input.occurrence, phase: "collect", result })
    );
    if (input.phase === "collect") {
      return {
        phase: "collect",
        day: collected.day,
        windowLabel: collected.windowLabel,
        generatedAt: collected.generatedAt,
        evidence: collected.evidence,
        warnings: collected.warnings,
        sourceAudit: {
          xAccounts: collected.sourceAudit.xAccounts,
          ...(collected.sourceAudit.industry
            ? {
                industry: {
                  counts: collected.sourceAudit.industry.counts,
                  sources: collected.sourceAudit.industry.sources
                }
              }
            : {})
        },
        editorialContract: {
          categories: dailyAiCategories,
          itemTarget: "No fixed item count; select meaningful changes, never fill a quota",
          outputShape: "Array<{category, headline, refs, reason?}>",
          selectionPolicy: dailyAiEditorialPolicy
        }
      };
    }

    const digest = buildDailyAiDigest(collected.evidence, { draft: input.draft });
    const result = {
      ...collected,
      ...digest,
      deliveryReceipt: createDailyAiDeliveryReceipt(
        input.occurrence,
        digest.items.flatMap(({ refs }) => refs)
      )
    };
    await saveDiagnostics({ occurrence: input.occurrence, phase: "render", result });
    cache.delete(input.occurrence);
    return {
      day: result.day,
      windowLabel: result.windowLabel,
      generatedAt: result.generatedAt,
      warnings: result.warnings,
      deliveryReceipt: result.deliveryReceipt,
      audit: { editorialIssues: result.audit.editorialIssues },
      phase: "render",
      itemCount: result.items.length,
      markdown: renderViewMarkdown(
        dailyAiView({
          day: result.day,
          windowLabel: result.windowLabel,
          items: result.items,
          evidence: result.evidence,
          warnings: result.warnings
        })
      )
    };
  };
}

export type RivusNewsToolResult =
  | (Pick<
      RivusNewsBriefResult,
      "day" | "edition" | "windowLabel" | "generatedAt" | "warnings" | "sourceStatus" | "topics"
    > & {
      phase: "collect";
      evidence: NewsEvidence[];
      editorialContract: {
        outputShape: "Array<{topicId, headline, summary, sourceName, refs}>";
        maxItems: 8;
        selectionPolicy: string;
      };
    })
  | (Pick<
      RivusNewsBriefResult,
      | "day"
      | "edition"
      | "generatedAt"
      | "windowLabel"
      | "itemCount"
      | "warnings"
      | "sourceStatus"
      | "stories"
      | "topics"
    > & {
      phase: "render";
      editorialIssues: NewsEditorialIssue[];
      markdown: string;
    });

type NewsExecutorDependencies = {
  collect?: (value: unknown) => Promise<CollectedRivusNewsBrief>;
  generate?: (value: unknown) => Promise<RivusNewsBriefOutput>;
};

const maxNewsEvidenceItems = 24;

function authorityTierForRank(rank: number): NewsEvidence["authorityTier"] {
  if (rank <= 1) {
    return "official";
  }
  if (rank <= 2) {
    return "authoritative";
  }
  return "unrated";
}

function projectNewsEvidencePool(candidates: readonly NewsStory[]): {
  evidence: NewsEvidence[];
  candidateById: Map<string, NewsStory>;
} {
  const counts = new Map<string, number>();
  const evidence: NewsEvidence[] = [];
  const candidateById = new Map<string, NewsStory>();
  for (const story of candidates.slice(0, maxNewsEvidenceItems)) {
    let suffix = counts.get(story.id) ?? 1;
    let id = story.id;
    while (candidateById.has(id)) {
      suffix += 1;
      id = `${story.id}#${suffix}`;
    }
    counts.set(story.id, suffix);
    candidateById.set(id, story);
    evidence.push({
      id,
      title: story.title,
      url: story.canonicalUrl,
      publishTime: story.publishTime,
      summary: story.summary,
      siteName: story.siteName,
      suggestedSourceName: normalizeNewsSourceName(story.siteName, story.canonicalUrl),
      topicIds: story.topicIds,
      score: story.score,
      authorityTier: authorityTierForRank(story.authInfoLevel)
    });
  }
  return { evidence, candidateById };
}

/** Two-phase news Tool executor with legacy single-phase fallback when `phase` is omitted. */
export function createRivusNewsExecutor(
  dependencies: NewsExecutorDependencies = {}
): (value: unknown) => Promise<RivusNewsToolResult | RivusNewsBriefOutput> {
  const collect = dependencies.collect ?? ((request) => runPluginEffect(collectRivusNewsBrief(request)));
  const generate = dependencies.generate ?? executeNewsBrief;
  const cache = new Map<string, CollectedRivusNewsBrief>();

  return async (value) => {
    const { phase, request, record } = parsePhaseInput(value, "News Tool", ["collect", "render"], false);
    if (!phase) {
      return generate(request);
    }
    const key = cacheKey(request);
    const collected = await resolveCachedCollection(cache, key, phase === "collect", () => collect(request));
    const { evidence, candidateById } = projectNewsEvidencePool(collected.candidates);
    if (phase === "collect") {
      return {
        phase: "collect",
        day: collected.result.day,
        edition: collected.result.edition,
        windowLabel: collected.result.windowLabel,
        generatedAt: collected.result.generatedAt,
        warnings: collected.result.warnings,
        ...(collected.result.sourceStatus ? { sourceStatus: collected.result.sourceStatus } : {}),
        topics: collected.result.topics,
        evidence,
        editorialContract: {
          outputShape: "Array<{topicId, headline, summary, sourceName, refs}>",
          maxItems: 8,
          selectionPolicy: newsEditorialPolicy
        }
      };
    }

    const validated = validateNewsEditorialDraft(record.draft, evidence, collected.result.topics);
    if (validated.items.length === 0 && validated.issues.length > 0) {
      throw new NewsDraftValidationError(validated.issues);
    }

    const evidenceById = new Map(evidence.map((item) => [item.id, item]));
    const stories: SelectedNewsStory[] = validated.items.map((item) => {
      const primary = evidenceById.get(item.refs[0]!)!;
      const source = candidateById.get(item.refs[0]!)!;
      return {
        ...source,
        title: item.headline,
        summary: item.summary,
        siteName: item.sourceName,
        canonicalUrl: primary.url,
        publishTime: primary.publishTime,
        selectedTopicId: item.topicId
      };
    });

    if (validated.issues.length === 0) {
      cache.delete(key);
    }
    return {
      phase: "render",
      day: collected.result.day,
      edition: collected.result.edition,
      generatedAt: collected.result.generatedAt,
      windowLabel: collected.result.windowLabel,
      itemCount: stories.length,
      warnings: collected.result.warnings,
      ...(collected.result.sourceStatus ? { sourceStatus: collected.result.sourceStatus } : {}),
      stories,
      topics: collected.result.topics,
      editorialIssues: validated.issues,
      markdown: renderViewMarkdown(
        newsView({
          day: collected.result.day,
          edition: collected.result.edition,
          generatedAt: collected.result.generatedAt,
          stories,
          topics: collected.result.topics,
          warnings: collected.result.warnings,
          sourceStatus: collected.result.sourceStatus,
          windowLabel: collected.result.windowLabel,
          timezoneOffset: process.env.FEED_TIMEZONE_OFFSET ?? "+08:00"
        })
      )
    };
  };
}
