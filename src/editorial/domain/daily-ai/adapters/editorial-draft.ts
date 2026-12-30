import { Schema } from "effect";

import {
  decodeArrayWith,
  decodeEntryWith,
  decodeOptionalString,
  decodeStringItems
} from "../../evidence/adapters/decode.js";
import {
  validateEditorialDraftEntries,
  type DecodedDailyAiDraft,
  type DecodedDailyAiDraftItem
} from "../policies/editorial-draft.js";
import type { DailyAiEditorialValidation, DailyAiEvidence } from "../value-objects/daily-ai.js";

const rawItemSchema = Schema.Struct({
  category: Schema.optionalKey(Schema.Unknown),
  headline: Schema.optionalKey(Schema.Unknown),
  refs: Schema.optionalKey(Schema.Unknown),
  reason: Schema.optionalKey(Schema.Unknown)
});

function decodeDraftItem(value: unknown): DecodedDailyAiDraftItem {
  return decodeEntryWith(rawItemSchema, value, (fields) => ({
    kind: "item" as const,
    value: {
      category: decodeOptionalString(fields.category),
      headline: decodeOptionalString(fields.headline),
      refs: decodeStringItems(fields.refs),
      reason: decodeOptionalString(fields.reason)
    }
  }));
}

export function decodeDailyAiDraft(value: unknown): DecodedDailyAiDraft {
  const decoded = decodeArrayWith(value, decodeDraftItem);
  return decoded.kind === "invalid" ? decoded : { kind: "array", items: decoded.entries };
}

/** @internal */
export function validateEditorialDraft(value: unknown, evidence: DailyAiEvidence[]): DailyAiEditorialValidation {
  return validateEditorialDraftEntries(decodeDailyAiDraft(value), evidence);
}
