import { Schema } from "effect";

import { decodeArrayWith, decodeEntryWith, decodeOptionalString, decodeStringItems } from "../../../lib/decode.js";
import { validateNewsEditorialDraftEntries } from "../services/editorial-draft.js";
import type { DecodedNewsDraft, DecodedNewsDraftItem } from "../services/editorial-draft.js";
import type { NewsEditorialValidation, NewsEvidence, NewsTopic } from "../value-objects/news.js";

const rawItemSchema = Schema.Struct({
  topicId: Schema.optionalKey(Schema.Unknown),
  headline: Schema.optionalKey(Schema.Unknown),
  summary: Schema.optionalKey(Schema.Unknown),
  sourceName: Schema.optionalKey(Schema.Unknown),
  refs: Schema.optionalKey(Schema.Unknown)
});

function decodeNewsDraftItem(value: unknown): DecodedNewsDraftItem {
  return decodeEntryWith(rawItemSchema, value, (fields) => ({
    kind: "item" as const,
    topicId: decodeOptionalString(fields.topicId),
    headline: decodeOptionalString(fields.headline),
    summary: decodeOptionalString(fields.summary),
    sourceName: decodeOptionalString(fields.sourceName),
    refs: decodeStringItems(fields.refs)
  }));
}

/** @internal */
export function decodeNewsDraft(value: unknown): DecodedNewsDraft {
  return decodeArrayWith(value, decodeNewsDraftItem);
}

/** Validate a Simplified-Chinese editorial news draft against collected evidence and topic quotas. */
export function validateNewsEditorialDraft(
  value: unknown,
  evidence: readonly NewsEvidence[],
  topics: readonly Pick<NewsTopic, "id" | "maxItems" | "enabled">[]
): NewsEditorialValidation {
  return validateNewsEditorialDraftEntries(decodeNewsDraft(value), evidence, topics);
}
