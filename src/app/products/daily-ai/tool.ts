import type { RivusToolDescriptor } from "@rivus/agent";
import { Option, Schema } from "effect";

import { createDailyAiDeliveryReceipt, saveDailyAiDiagnostics } from "../../../delivery/index.js";
import {
  buildDailyAiDigest,
  dailyAiCategories,
  dailyAiEditorialPolicy,
  dailyAiReasonMaxLength
} from "../../../editorial/index.js";
import { omitUndefined } from "../../../kernel/index.js";
import { dailyAiView } from "../../render/layouts/daily-ai.js";
import { renderViewMarkdown } from "../../render/markdown.js";
import { resolveCachedCollection } from "../shared/phases.js";
import { generateDailyAiDigest, type DailyAiDigestResult } from "./flow.js";

export const RSS_SUMMARY_DAILY_AI_TOOL_ID = "rss-summary/generate-daily-ai-digest";

export const dailyAiToolDescriptor: Pick<
  RivusToolDescriptor,
  "description" | "digest" | "idempotency" | "inputSchema" | "risk" | "version"
> = {
  description: "Generate a source-grounded Daily AI Digest for the rolling 24 hours before the occurrence",
  digest: "sha256:rss-summary-generate-daily-ai-digest-v11",

  idempotency: "none",
  inputSchema: {
    additionalProperties: false,
    properties: {
      draft: {
        description:
          "Editorial Array<{category, headline, refs, reason?}> produced only from collect evidence; required for render; [] when no meaningful updates",
        items: {
          additionalProperties: false,
          properties: {
            category: { enum: [...dailyAiCategories], type: "string" },
            headline: { description: "At most 90 characters", maxLength: 90, type: "string" },
            reason: {
              description: `Optional brief rationale for the chosen category (at most ${dailyAiReasonMaxLength} characters; longer values are truncated in diagnostics and omitted from rendered output)`,
              type: "string"
            },
            refs: {
              description: "Exact evidence.id values from collect, never URLs",
              items: { type: "string" },
              minItems: 1,
              type: "array"
            }
          },
          required: ["category", "headline", "refs"],
          type: "object"
        },
        type: "array"
      },
      occurrence: { format: "date-time", type: "string" },
      phase: { enum: ["collect", "render"], type: "string" }
    },
    required: ["occurrence", "phase"],
    type: "object"
  },
  risk: "observe",
  version: "1.7.0"
};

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
        huggingFace?: DailyAiDigestResult["sourceAudit"]["huggingFace"];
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

const decodeInputRecord = Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.Unknown));
const decodeString = Schema.decodeUnknownOption(Schema.String);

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

/** @internal */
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
          huggingFace: collected.sourceAudit.huggingFace,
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

/** Default executor: the two-phase protocol with diagnostics snapshots. */
export function createDailyAiToolExecutor() {
  return createRivusDailyAiDigestExecutor();
}
