import { Schema } from "effect";

import { decodeArrayWith, decodeEntryWith, decodeOptionalString, decodeStringItems } from "../../../lib/decode.js";
import { buildDailyAiDigestFromDraft } from "../services/digest.js";
import { validateEditorialDraftEntries } from "../services/editorial-draft.js";
import type { DecodedDailyAiDraft, DecodedDailyAiDraftItem } from "../services/editorial-draft.js";
import type { DailyAiDigest, DailyAiEditorialValidation, DailyAiEvidence } from "../value-objects/digest.js";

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

/** @internal */
export function decodeDailyAiDraft(value: unknown): DecodedDailyAiDraft {
  const decoded = decodeArrayWith(value, decodeDraftItem);
  return decoded.kind === "invalid" ? decoded : { kind: "array", items: decoded.entries };
}

/** @internal */
export function validateEditorialDraft(value: unknown, evidence: DailyAiEvidence[]): DailyAiEditorialValidation {
  return validateEditorialDraftEntries(decodeDailyAiDraft(value), evidence);
}

export function buildDailyAiDigest(inputEvidence: DailyAiEvidence[], options: { draft?: unknown } = {}): DailyAiDigest {
  return buildDailyAiDigestFromDraft(inputEvidence, {
    draft: options.draft === undefined ? undefined : decodeDailyAiDraft(options.draft)
  });
}
