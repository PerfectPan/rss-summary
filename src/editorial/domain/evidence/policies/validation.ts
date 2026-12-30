import { canonicalizeUrl, omitUndefined } from "../../../../kernel/index.js";
import type {
  SubscriptionEditorialItem,
  SubscriptionEvidence,
  SubscriptionResearch,
  SubscriptionSelection,
  SubscriptionSelectionDecision
} from "../value-objects/evidence.js";

export const subscriptionSummaryMaxLength = 360;

function cleanSummary(value: unknown): string {
  if (typeof value !== "string") {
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
export function validateSubscriptionEditorialDraft(
  value: unknown,
  evidence: SubscriptionEvidence[]
): SubscriptionEditorialItem[] {
  if (!Array.isArray(value)) {
    throw new Error("editorial output must be an array");
  }
  const byId = new Map(evidence.map((item) => [item.id, item]));
  const seen = new Set<string>();
  return value.map((entry: unknown) => {
    if (entry === null || typeof entry !== "object") {
      throw new Error("editorial item must be an object");
    }
    const rawRef = "ref" in entry ? entry.ref : undefined;
    const ref = typeof rawRef === "string" ? rawRef : "";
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

    const summary = cleanSummary("summary" in entry ? entry.summary : undefined);
    const claims = numericClaims(summary);
    const groundedClaims = new Set(numericClaims([source.title, source.rawText, ...source.facts].join(" ")));
    const missing = claims.find((claim) => !groundedClaims.has(claim));
    if (missing) {
      throw new Error(`summary numeric claim ${missing} has no source evidence`);
    }
    return { ref, summary };
  });
}

function optionalResearchFields(entry: object): {
  content?: string;
  fetchedUrl?: string;
  title?: string;
} {
  const content = "content" in entry ? entry.content : undefined;
  const fetchedUrl = "fetchedUrl" in entry ? entry.fetchedUrl : undefined;
  const title = "title" in entry ? entry.title : undefined;
  return omitUndefined({
    content: typeof content === "string" ? content : undefined,
    fetchedUrl: typeof fetchedUrl === "string" ? fetchedUrl : undefined,
    title: typeof title === "string" ? title : undefined
  });
}

export function validateSubscriptionResearch(value: unknown, evidence: SubscriptionEvidence[]): SubscriptionResearch[] {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new Error("research output must be an array");
  }
  const byRef = new Map(evidence.map((item) => [item.id, item]));
  const seen = new Set<string>();
  return value.map((entry: unknown) => {
    if (entry === null || typeof entry !== "object") {
      throw new Error("research item must be an object");
    }
    const rawRef = "ref" in entry ? entry.ref : undefined;
    const ref = typeof rawRef === "string" ? rawRef : "";
    const source = byRef.get(ref);
    if (!source) {
      throw new Error(`unknown research reference: ${ref}`);
    }
    if (seen.has(ref)) {
      throw new Error(`duplicate research reference: ${ref}`);
    }
    seen.add(ref);
    const rawUrl = "url" in entry ? entry.url : undefined;
    const url = typeof rawUrl === "string" ? rawUrl : "";
    if (canonicalizeUrl(url) !== canonicalizeUrl(source.url)) {
      throw new Error(`research URL does not match evidence: ${ref}`);
    }
    const status = "status" in entry ? entry.status : undefined;
    if (status !== "ok" && status !== "failed") {
      throw new Error(`invalid research status: ${ref}`);
    }
    const optional = optionalResearchFields(entry);
    if (status === "ok" && (optional.content === undefined || optional.content.trim().length < 80)) {
      throw new Error(`research content is too short: ${ref}`);
    }
    return { ...optional, ref, status, url };
  });
}

function bounded(value: string, maximum: number): string {
  return value.replace(/\s+/gu, " ").trim().slice(0, maximum);
}

function boundedSelectionReason(value: unknown): string {
  if (typeof value !== "string") {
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
export function validateSubscriptionSelectionDraft(
  value: unknown,
  evidence: SubscriptionEvidence[]
): SubscriptionSelection {
  if (!Array.isArray(value)) {
    throw new Error("selection output must be an array");
  }
  const byId = new Map(evidence.map((item) => [item.id, item]));
  const seen = new Set<string>();
  const decisions: SubscriptionSelectionDecision[] = [];

  const entries: readonly unknown[] = value;
  for (const entry of entries) {
    if (entry === null || typeof entry !== "object") {
      throw new Error("selection item must be an object");
    }
    const rawRef = "ref" in entry ? entry.ref : undefined;
    const ref = typeof rawRef === "string" ? rawRef : "";
    if (!byId.has(ref)) {
      throw new Error(`unknown selection reference: ${ref}`);
    }
    if (seen.has(ref)) {
      throw new Error(`duplicate selection reference: ${ref}`);
    }
    const selected = "selected" in entry ? entry.selected : undefined;
    if (typeof selected !== "boolean") {
      throw new Error(`selection must specify selected: ${ref}`);
    }
    const reason = boundedSelectionReason("reason" in entry ? entry.reason : undefined);
    seen.add(ref);
    decisions.push({ ref, selected, reason });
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
