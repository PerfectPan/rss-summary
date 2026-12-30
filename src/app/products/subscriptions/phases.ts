import { Effect } from "effect";

import type { RunAudit } from "../../../delivery/index.js";
import {
  applyEditorialSelectionToAudit,
  excludeSubscriptionResearchFailures,
  subscriptionSummaryMaxLength,
  validateSubscriptionResearch,
  validateSubscriptionSelectionDraft,
  type SubscriptionEvidence
} from "../../../editorial/index.js";
import { omitUndefined, shiftCalendarDay } from "../../../kernel/index.js";
import { loadEnvConfig, type AppConfig } from "../../config/env.js";
import { digestView } from "../../render/layouts/digest.js";
import { renderViewMarkdown } from "../../render/markdown.js";
import { runPluginEffect } from "../../runtime.js";
import { cacheKey, parsePhaseInput, resolveCachedCollection } from "../shared/phases.js";
import {
  assertCalendarDay,
  assertNotBothDayAndOccurrence,
  briefBaseInput,
  occurrenceDayOf,
  optionalBoolean,
  optionalToolInput,
  rivusToolResult,
  type RivusToolResult
} from "../shared/tool.js";
import { buildDigestDocument } from "./flow.js";
import {
  applySubscriptionSelection,
  buildSubscriptionEditorial,
  buildSubscriptionEvidence,
  subscriptionEvidenceId,
  type DigestDocument
} from "./output.js";

const subscriptionSummaryLength =
  `one topic in about 300 Chinese characters, at most ${subscriptionSummaryMaxLength} Unicode code points` as const;

type RivusDigestInput = {
  day?: string;
  occurrence?: string;
  onlyNew?: boolean;
  rssOnly?: boolean;
  window?: "previous-calendar-day";
};

export type RivusDigestResult = RivusToolResult;

type RivusDigestDependencies = {
  buildDigestDocument?: (config: AppConfig) => Effect.Effect<DigestDocument, Error>;
  env?: NodeJS.ProcessEnv;
};

type CollectedRivusDigest = {
  day?: string;
  document: DigestDocument;
};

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

function optionalWindow(value: unknown): "previous-calendar-day" | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (value !== "previous-calendar-day") {
    throw new Error("window must be previous-calendar-day.");
  }
  return value;
}

function parseInput(value: unknown): RivusDigestInput {
  const input = optionalToolInput(value, "Rivus digest");
  return {
    ...briefBaseInput(input),
    rssOnly: optionalBoolean(input.rssOnly, "rssOnly"),
    window: optionalWindow(input.window)
  };
}

/**
 * Decode the Tool input into the digest request: dry-run is forced, onlyNew
 * defaults to true, and `previous-calendar-day` resolves from the occurrence's
 * local calendar day. No argv round-trip and no environment mutation.
 */
async function collectRivusDigest(
  value: unknown,
  dependencies: RivusDigestDependencies = {}
): Promise<CollectedRivusDigest> {
  const input = parseInput(value);
  assertNotBothDayAndOccurrence(input);

  const env = dependencies.env ?? process.env;
  const timezoneOffset = env.FEED_TIMEZONE_OFFSET ?? "+08:00";
  if (input.window && !input.occurrence) {
    throw new Error("window requires occurrence.");
  }
  const occurrenceDay = occurrenceDayOf(input, timezoneOffset);
  const day =
    input.day ??
    (input.window === "previous-calendar-day" && occurrenceDay ? shiftCalendarDay(occurrenceDay, -1) : occurrenceDay);
  assertCalendarDay(day);

  const base = await runPluginEffect(loadEnvConfig(env));
  const onlyNew = input.onlyNew ?? true;
  const rssOnly = input.rssOnly ?? (env.FEED_RSS_ONLY === "1" || env.FEED_RSS_ONLY === "true");
  const config: AppConfig = {
    ...base,
    timezoneOffset,
    day: day ?? base.day,
    dryRun: true,
    webhookUrl: undefined,
    onlyNew,
    ...(input.rssOnly !== undefined || rssOnly ? { rssOnly } : { rssOnly: false })
  };
  const document = await runPluginEffect((dependencies.buildDigestDocument ?? buildDigestDocument)(config));
  return omitUndefined({
    day: day || undefined,
    document
  });
}

export async function generateRivusDigest(
  value: unknown,
  dependencies: RivusDigestDependencies = {}
): Promise<RivusDigestResult> {
  const { day, document } = await collectRivusDigest(value, dependencies);
  return rivusToolResult(document, renderViewMarkdown(digestView(day ? { ...document, displayDate: day } : document)));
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
      markdown: renderViewMarkdown(
        digestView(document, {
          summaryFor: (candidate) => editorial.summaries.get(subscriptionEvidenceId(candidate))
        })
      ),
      paperCandidateCount,
      phase: "render" as const,
      selectedCount,
      selection: effectiveSelection.decisions,
      windowLabel: document.windowLabel || undefined,
      audit: audit || undefined
    });
  };
}
