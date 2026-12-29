import { isSameHeadline } from "../../identity/index.js";
import {
  dailyAiCategories,
  dailyAiReasonMaxLength,
  type DailyAiCategory,
  type DailyAiEditorialItem,
  type DailyAiEditorialIssue,
  type DailyAiEditorialValidation,
  type DailyAiEvidence
} from "../value-objects/daily-ai.js";

function normalizeOptionalReason(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return undefined;
  }
  return Array.from(trimmed).slice(0, dailyAiReasonMaxLength).join("");
}

export function validateEditorialDraft(value: unknown, evidence: DailyAiEvidence[]): DailyAiEditorialValidation {
  if (!Array.isArray(value)) {
    return {
      items: [],
      issues: [{ index: -1, refs: [], reason: "invalid-draft", message: "editorial output must be an array" }]
    };
  }
  const known = new Set(evidence.map(({ id }) => id));
  const items: DailyAiEditorialItem[] = [];
  const issues: DailyAiEditorialIssue[] = [];
  const entries: readonly unknown[] = value;
  for (const [index, entry] of entries.entries()) {
    if (entry === null || typeof entry !== "object") {
      issues.push({ index, refs: [], reason: "invalid-item", message: "editorial item must be an object" });
      continue;
    }
    const rawCategory = "category" in entry ? entry.category : undefined;
    const rawHeadline = "headline" in entry ? entry.headline : undefined;
    const rawRefs = "refs" in entry ? entry.refs : undefined;
    const category = dailyAiCategories.find((candidate): candidate is DailyAiCategory => candidate === rawCategory);
    const headline = typeof rawHeadline === "string" ? rawHeadline.trim() : "";
    const refs = Array.isArray(rawRefs) ? rawRefs.filter((ref): ref is string => typeof ref === "string") : [];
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
    const reason = normalizeOptionalReason("reason" in entry ? entry.reason : undefined);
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
