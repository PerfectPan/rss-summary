import { Option, Schema } from "effect";

import { omitUndefined } from "../../kernel/index.js";
import type { RunAudit } from "../../delivery/index.js";
import {
  applyEditorialSelectionToAudit,
  buildDailyAiDigest,
  dailyAiCategories,
  excludeSubscriptionResearchFailures,
  subscriptionSummaryMaxLength,
  validateSubscriptionResearch,
  validateSubscriptionSelectionDraft,
  type SubscriptionEvidence
} from "../../editorial/index.js";
import {
  applySubscriptionSelection,
  buildSubscriptionEditorial,
  buildSubscriptionEvidence
} from "../products/subscriptions/output.js";
import { digestView } from "../render/layouts/digest.js";
import { dailyAiView } from "../render/layouts/daily-ai.js";
import { renderViewMarkdown } from "../render/markdown.js";
import { dailyAiEditorialPolicy } from "../products/daily-ai/tool.js";
import { createDailyAiDeliveryReceipt, saveDailyAiDiagnostics } from "../../delivery/index.js";
import { generateDailyAiDigest, type DailyAiDigestResult } from "../products/daily-ai/flow.js";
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

export function cacheKey(request: Record<string, unknown>): string {
  return JSON.stringify(
    Object.fromEntries(Object.entries(request).sort(([left], [right]) => left.localeCompare(right)))
  );
}

function trimCache<T>(cache: Map<string, T>): void {
  while (cache.size > 8) {
    cache.delete(cache.keys().next().value!);
  }
}

export async function resolveCachedCollection<T>(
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
const decodeString = Schema.decodeUnknownOption(Schema.String);

export function parsePhaseInput<const Phase extends string>(
  value: unknown,
  label: string,
  allowedPhases: readonly Phase[],
  requireOccurrence: boolean
): {
  phase: Phase | undefined;
  request: Record<string, unknown>;
  record: Record<string, unknown>;
} {
  const decoded = decodeInputRecord(value);
  if (Option.isNone(decoded)) {
    throw new Error(`${label} input must be an object.`);
  }
  const record = decoded.value;
  const rawPhase = record.phase;
  const phase = rawPhase === undefined ? undefined : allowedPhases.find((candidate) => candidate === rawPhase);
  if (rawPhase !== undefined && phase === undefined) {
    throw new Error(`phase must be ${allowedPhases.join(", ")}.`);
  }
  if (requireOccurrence && phase && Option.isNone(decodeString(record.occurrence))) {
    throw new Error("multi-phase subscription execution requires occurrence.");
  }
  const { draft: _draft, phase: _phase, research: _research, selection: _selection, ...request } = record;
  return { phase, request, record };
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
      phase,
      research: record.research,
      request,
      selection: record.selection
    };

    const key = cacheKey(input.request);
    const collected = await resolveCachedCollection(cache, key, input.phase === "collect", () =>
      collect(input.request)
    );
    if (input.phase === "collect") {
      return omitUndefined({
        day: collected.day || undefined,
        editorialContract: {
          outputShape: "Array<{ref, summary}>" as const,
          summaryLength: subscriptionSummaryLength,
          summaryPolicy: "write summaries only for evidence with summaryPolicy=required" as const
        },
        evidence: buildSubscriptionEvidence(collected.document),
        generatedAt: collected.document.generatedAt,
        phase: "collect" as const
      });
    }

    if (input.phase === "select") {
      const evidence = buildSubscriptionEvidence(collected.document);
      const selection = validateSubscriptionSelectionDraft(input.selection, evidence);
      return omitUndefined({
        day: collected.day || undefined,
        editorialContract: {
          decisionShape: "Array<{ref, selected, reason}>" as const,
          selectionPolicy: "select only items worth sending; an empty selection suppresses delivery" as const
        },
        evidence: buildSubscriptionEvidence(collected.document),
        generatedAt: collected.document.generatedAt,
        phase: "select" as const,
        selectedCount: selection.decisions.filter((item) => item.selected).length,
        selection: selection.decisions
      });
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
    return omitUndefined({
      candidateCount: document.candidates.length - paperCandidateCount,
      generatedAt: document.generatedAt,
      markdown: renderViewMarkdown(digestView(document, { summaries: editorial.summaries })),
      paperCandidateCount,
      phase: "render" as const,
      selectedCount,
      selection: effectiveSelection.decisions,
      windowLabel: document.windowLabel || undefined,
      audit: audit || undefined
    });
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
        xSession?: DailyAiDigestResult["sourceAudit"]["xSession"];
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
  const decoded = decodeInputRecord(value);
  if (Option.isNone(decoded)) {
    throw new Error("Daily AI Tool input must be an object.");
  }
  const record = decoded.value;
  const occurrence = decodeString(record.occurrence);
  if (Option.isNone(occurrence) || !Number.isFinite(Date.parse(occurrence.value))) {
    throw new Error("occurrence must be a valid date-time.");
  }
  if (record.phase !== "collect" && record.phase !== "render") {
    throw new Error("phase must be collect or render.");
  }
  return { occurrence: occurrence.value, phase: record.phase, draft: record.draft };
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
        sourceAudit: omitUndefined({
          xAccounts: collected.sourceAudit.xAccounts,
          xSession: collected.sourceAudit.xSession,
          industry: collected.sourceAudit.industry
            ? {
                counts: collected.sourceAudit.industry.counts,
                sources: collected.sourceAudit.industry.sources
              }
            : undefined
        }),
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
