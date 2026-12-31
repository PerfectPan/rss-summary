import { Schema } from "effect";

import { decodeArrayWith, decodeEntryWith, decodeOptionalBoolean, decodeOptionalString } from "../../../lib/decode.js";
import { assembleSubscriptionEditorialFromDecoded } from "../services/evidence.js";
import type {
  EvidenceDocument,
  EvidenceIdentity,
  SubscriptionEditorial,
  SubscriptionEditorialItem,
  SubscriptionEvidence,
  SubscriptionResearch,
  SubscriptionSelection
} from "../services/evidence.js";
import {
  validateSubscriptionEditorialDraftEntries,
  validateSubscriptionResearchEntries,
  validateSubscriptionSelectionDraftEntries
} from "../services/validation.js";
import type {
  DecodedSubscriptionEditorialDraft,
  DecodedSubscriptionEditorialEntry,
  DecodedSubscriptionResearch,
  DecodedSubscriptionResearchEntry,
  DecodedSubscriptionSelectionDraft,
  DecodedSubscriptionSelectionEntry
} from "../services/validation.js";

const rawEditorialEntrySchema = Schema.Struct({
  ref: Schema.optionalKey(Schema.Unknown),
  summary: Schema.optionalKey(Schema.Unknown)
});
const rawResearchEntrySchema = Schema.Struct({
  ref: Schema.optionalKey(Schema.Unknown),
  url: Schema.optionalKey(Schema.Unknown),
  status: Schema.optionalKey(Schema.Unknown),
  content: Schema.optionalKey(Schema.Unknown),
  fetchedUrl: Schema.optionalKey(Schema.Unknown),
  title: Schema.optionalKey(Schema.Unknown)
});
const rawSelectionEntrySchema = Schema.Struct({
  ref: Schema.optionalKey(Schema.Unknown),
  selected: Schema.optionalKey(Schema.Unknown),
  reason: Schema.optionalKey(Schema.Unknown)
});

const decodeEditorialEntry = (value: unknown): DecodedSubscriptionEditorialEntry =>
  decodeEntryWith(rawEditorialEntrySchema, value, (fields) => ({
    kind: "entry" as const,
    ref: decodeOptionalString(fields.ref),
    summary: decodeOptionalString(fields.summary)
  }));

const decodeResearchEntry = (value: unknown): DecodedSubscriptionResearchEntry =>
  decodeEntryWith(rawResearchEntrySchema, value, (fields) => ({
    kind: "entry" as const,
    ref: decodeOptionalString(fields.ref),
    url: decodeOptionalString(fields.url),
    status: decodeOptionalString(fields.status),
    content: decodeOptionalString(fields.content),
    fetchedUrl: decodeOptionalString(fields.fetchedUrl),
    title: decodeOptionalString(fields.title)
  }));

const decodeSelectionEntry = (value: unknown): DecodedSubscriptionSelectionEntry =>
  decodeEntryWith(rawSelectionEntrySchema, value, (fields) => ({
    kind: "entry" as const,
    ref: decodeOptionalString(fields.ref),
    selected: decodeOptionalBoolean(fields.selected),
    reason: decodeOptionalString(fields.reason)
  }));

/** @internal */
export function decodeSubscriptionEditorialDraft(value: unknown): DecodedSubscriptionEditorialDraft {
  return value === undefined ? { kind: "absent" } : decodeArrayWith(value, decodeEditorialEntry);
}

/** @internal */
export function decodeSubscriptionResearch(value: unknown): DecodedSubscriptionResearch {
  return value === undefined ? { kind: "absent" } : decodeArrayWith(value, decodeResearchEntry);
}

/** @internal */
export function decodeSubscriptionSelectionDraft(value: unknown): DecodedSubscriptionSelectionDraft {
  return decodeArrayWith(value, decodeSelectionEntry);
}

/** @internal */
export function validateSubscriptionEditorialDraft(
  value: unknown,
  evidence: SubscriptionEvidence[]
): SubscriptionEditorialItem[] {
  return validateSubscriptionEditorialDraftEntries(decodeSubscriptionEditorialDraft(value), evidence);
}

export function validateSubscriptionResearch(value: unknown, evidence: SubscriptionEvidence[]): SubscriptionResearch[] {
  return validateSubscriptionResearchEntries(decodeSubscriptionResearch(value), evidence);
}

export function validateSubscriptionSelectionDraft(
  value: unknown,
  evidence: SubscriptionEvidence[]
): SubscriptionSelection {
  return validateSubscriptionSelectionDraftEntries(decodeSubscriptionSelectionDraft(value), evidence);
}

export function assembleSubscriptionEditorial(
  document: EvidenceDocument,
  identity: EvidenceIdentity,
  draft?: unknown,
  research?: unknown
): SubscriptionEditorial {
  return assembleSubscriptionEditorialFromDecoded(
    document,
    identity,
    decodeSubscriptionEditorialDraft(draft),
    decodeSubscriptionResearch(research)
  );
}
