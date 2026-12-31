import { canonicalizeUrl, omitUndefined } from "../../../../kernel/index.js";
import type {
  SubscriptionEditorialItem,
  SubscriptionEvidence,
  SubscriptionResearch,
  SubscriptionSelection,
  SubscriptionSelectionDecision
} from "./evidence.js";

export const subscriptionSummaryMaxLength = 360;

export type SubscriptionDraftValidationIssue = {
  message: string;
  ref: string;
};

export class SubscriptionDraftValidationError extends Error {
  readonly code = "SUBSCRIPTION_SUMMARY_VALIDATION_FAILED";

  constructor(readonly issues: ReadonlyArray<SubscriptionDraftValidationIssue>) {
    super(
      `SUBSCRIPTION_SUMMARY_VALIDATION_FAILED: ${issues
        .map(({ message, ref }) => `${ref}: ${message}`)
        .join("; ")}. Regenerate the invalid summaries and call render again.`
    );
    this.name = "SubscriptionDraftValidationError";
  }
}

export type DecodedSubscriptionEditorialEntry =
  | { readonly kind: "entry"; readonly ref?: string; readonly summary?: string }
  | { readonly kind: "invalid" };

export type DecodedSubscriptionEditorialDraft =
  | { readonly kind: "absent" }
  | { readonly kind: "array"; readonly entries: readonly DecodedSubscriptionEditorialEntry[] }
  | { readonly kind: "invalid" };

export type DecodedSubscriptionResearchEntry =
  | {
      readonly kind: "entry";
      readonly ref?: string;
      readonly url?: string;
      readonly status?: string;
      readonly content?: string;
      readonly fetchedUrl?: string;
      readonly title?: string;
    }
  | { readonly kind: "invalid" };

export type DecodedSubscriptionResearch =
  | { readonly kind: "absent" }
  | { readonly kind: "array"; readonly entries: readonly DecodedSubscriptionResearchEntry[] }
  | { readonly kind: "invalid" };

export type DecodedSubscriptionSelectionEntry =
  | { readonly kind: "entry"; readonly ref?: string; readonly selected?: boolean; readonly reason?: string }
  | { readonly kind: "invalid" };

export type DecodedSubscriptionSelectionDraft =
  | { readonly kind: "array"; readonly entries: readonly DecodedSubscriptionSelectionEntry[] }
  | { readonly kind: "invalid" };

function cleanSummary(value: string | undefined): string {
  if (value === undefined) {
    throw new Error("summary must be a string");
  }
  const summary = value.replace(/\s+/gu, " ").trim();
  // JSON Schema counts Unicode code points, including punctuation and spaces, before whitespace cleanup.
  if (Array.from(value).length > subscriptionSummaryMaxLength) {
    throw new Error(`summary is too long (maximum ${subscriptionSummaryMaxLength} Unicode code points)`);
  }
  if (Array.from(summary).length < 8) {
    throw new Error("summary is too short");
  }
  return summary;
}

function numericClaims(value: string): string[] {
  return [...value.matchAll(/\d+(?:[.,]\d+)*(?:\s?(?:%|％|B|M|K|亿|万))?/giu)].map(([claim]) =>
    claim.replace(/[\s,]/gu, "").replace("％", "%").toLowerCase()
  );
}

/**
 * Accept only short summaries tied to known evidence. The model is allowed to
 * rephrase source text, but may not introduce numeric claims absent upstream.
 */
export function validateSubscriptionEditorialDraftEntries(
  draft: DecodedSubscriptionEditorialDraft,
  evidence: SubscriptionEvidence[]
): SubscriptionEditorialItem[] {
  if (draft.kind !== "array") {
    throw new Error("editorial output must be an array");
  }
  const byId = new Map(evidence.map((item) => [item.id, item]));
  const seen = new Set<string>();
  return draft.entries.map((entry) => {
    if (entry.kind !== "entry") {
      throw new Error("editorial item must be an object");
    }
    const ref = entry.ref ?? "";
    const source = byId.get(ref);
    if (!source) {
      throw new Error(`unknown reference: ${ref}`);
    }
    if (source.summaryPolicy !== "required") {
      throw new Error(`reference does not require an editorial summary: ${ref}`);
    }
    if (seen.has(ref)) {
      throw new Error(`duplicate reference: ${ref}`);
    }
    seen.add(ref);

    const summary = cleanSummary(entry.summary);
    const claims = numericClaims(summary);
    const groundedClaims = new Set(numericClaims([source.title, source.rawText, ...source.facts].join(" ")));
    const missing = claims.find((claim) => !groundedClaims.has(claim));
    if (missing) {
      throw new Error(`summary numeric claim ${missing} has no source evidence`);
    }
    return { ref, summary };
  });
}

export function validateSubscriptionResearchEntries(
  research: DecodedSubscriptionResearch,
  evidence: SubscriptionEvidence[]
): SubscriptionResearch[] {
  if (research.kind === "absent") {
    return [];
  }
  if (research.kind !== "array") {
    throw new Error("research output must be an array");
  }
  const byRef = new Map(evidence.map((item) => [item.id, item]));
  const seen = new Set<string>();
  return research.entries.map((entry) => {
    if (entry.kind !== "entry") {
      throw new Error("research item must be an object");
    }
    const ref = entry.ref ?? "";
    const source = byRef.get(ref);
    if (!source) {
      throw new Error(`unknown research reference: ${ref}`);
    }
    if (seen.has(ref)) {
      throw new Error(`duplicate research reference: ${ref}`);
    }
    seen.add(ref);
    const url = entry.url ?? "";
    if (canonicalizeUrl(url) !== canonicalizeUrl(source.url)) {
      throw new Error(`research URL does not match evidence: ${ref}`);
    }
    const status = entry.status;
    if (status !== "ok" && status !== "failed") {
      throw new Error(`invalid research status: ${ref}`);
    }
    const optional = omitUndefined({
      content: entry.content,
      fetchedUrl: entry.fetchedUrl,
      title: entry.title
    });
    if (status === "ok" && (optional.content === undefined || optional.content.trim().length < 80)) {
      throw new Error(`research content is too short: ${ref}`);
    }
    return { ...optional, ref, status, url };
  });
}

function bounded(value: string, maximum: number): string {
  return value.replace(/\s+/gu, " ").trim().slice(0, maximum);
}

function boundedSelectionReason(value: string | undefined): string {
  if (value === undefined) {
    throw new Error("selection reason must be a string");
  }
  const reason = bounded(value, 240);
  if (reason.length < 4) {
    throw new Error("selection reason is too short");
  }
  return reason;
}

/**
 * Validate the model's second-pass selection against the collected evidence.
 * Omitted evidence is treated as rejected, never as implicitly selected.
 */
export function validateSubscriptionSelectionDraftEntries(
  draft: DecodedSubscriptionSelectionDraft,
  evidence: SubscriptionEvidence[]
): SubscriptionSelection {
  if (draft.kind !== "array") {
    throw new Error("selection output must be an array");
  }
  const byId = new Map(evidence.map((item) => [item.id, item]));
  const seen = new Set<string>();
  const decisions: SubscriptionSelectionDecision[] = [];

  for (const entry of draft.entries) {
    if (entry.kind !== "entry") {
      throw new Error("selection item must be an object");
    }
    const ref = entry.ref ?? "";
    if (!byId.has(ref)) {
      throw new Error(`unknown selection reference: ${ref}`);
    }
    if (seen.has(ref)) {
      throw new Error(`duplicate selection reference: ${ref}`);
    }
    if (entry.selected === undefined) {
      throw new Error(`selection must specify selected: ${ref}`);
    }
    const reason = boundedSelectionReason(entry.reason);
    seen.add(ref);
    decisions.push({ ref, selected: entry.selected, reason });
  }

  for (const item of evidence) {
    if (seen.has(item.id)) {
      continue;
    }
    decisions.push({
      ref: item.id,
      selected: false,
      reason: "AI selection omitted this item"
    });
  }

  return {
    decisions,
    selectedRefs: new Set(decisions.filter((item) => item.selected).map((item) => item.ref))
  };
}
