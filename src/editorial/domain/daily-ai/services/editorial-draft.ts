import { isSameHeadline } from "../../identity/services/title-matching.js";
import type {
  DailyAiCategory,
  DailyAiEditorialIssue,
  DailyAiEditorialItem,
  DailyAiEditorialValidation,
  DailyAiEvidence
} from "../value-objects/digest.js";
import { dailyAiCategories, dailyAiReasonMaxLength } from "./daily-ai.js";

type RawDailyAiDraftItem = {
  readonly category?: string;
  readonly headline?: string;
  readonly refs?: readonly string[];
  readonly reason?: string;
};

export type DecodedDailyAiDraftItem =
  | { readonly kind: "item"; readonly value: RawDailyAiDraftItem }
  | { readonly kind: "invalid" };

export type DecodedDailyAiDraft =
  | { readonly kind: "array"; readonly items: readonly DecodedDailyAiDraftItem[] }
  | { readonly kind: "invalid" };

function normalizeOptionalReason(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return undefined;
  }
  return Array.from(trimmed).slice(0, dailyAiReasonMaxLength).join("");
}

export function validateEditorialDraftEntries(
  draft: DecodedDailyAiDraft,
  evidence: DailyAiEvidence[]
): DailyAiEditorialValidation {
  if (draft.kind !== "array") {
    return {
      items: [],
      issues: [{ index: -1, refs: [], reason: "invalid-draft", message: "editorial output must be an array" }]
    };
  }
  const known = new Set(evidence.map(({ id }) => id));
  const items: DailyAiEditorialItem[] = [];
  const issues: DailyAiEditorialIssue[] = [];
  for (const [index, entry] of draft.items.entries()) {
    if (entry.kind !== "item") {
      issues.push({ index, refs: [], reason: "invalid-item", message: "editorial item must be an object" });
      continue;
    }
    const raw = entry.value;
    const category = dailyAiCategories.find((candidate): candidate is DailyAiCategory => candidate === raw.category);
    const headline = raw.headline === undefined ? "" : raw.headline.trim();
    const refs = raw.refs ? [...raw.refs] : [];
    if (!category) {
      issues.push({ index, refs, reason: "invalid-category", message: "invalid category" });
      continue;
    }
    if (!headline || headline.length > 90) {
      issues.push({
        index,
        refs,
        reason: "invalid-headline",
        message: !headline ? "headline is required" : "headline is too long"
      });
      continue;
    }
    if (refs.length === 0 || refs.some((ref) => !known.has(ref))) {
      issues.push({ index, refs, reason: "unknown-reference", message: "unknown reference" });
      continue;
    }
    const reason = normalizeOptionalReason(raw.reason);
    items.push({
      category,
      headline,
      refs: [...new Set(refs)],
      reason
    });
  }
  const unique: DailyAiEditorialItem[] = [];
  for (const item of items) {
    if (!unique.some((existing) => isSameHeadline(existing.headline, item.headline))) {
      unique.push(item);
    }
  }
  return { items: unique, issues };
}
