import { Schema } from "effect";

import type { StoredRunAudit } from "../../domain/run-audit/index.js";

const runSourceResultSchema = Schema.Struct({
  id: Schema.String,
  kind: Schema.String,
  name: Schema.String,
  url: Schema.optionalKey(Schema.String),
  status: Schema.Literals(["ok", "failed", "skipped"]),
  itemCount: Schema.Number,
  error: Schema.optionalKey(Schema.String)
});

const runCandidateDecisionSchema = Schema.Struct({
  key: Schema.String,
  label: Schema.String,
  url: Schema.optionalKey(Schema.String),
  score: Schema.Number,
  depth: Schema.Literals(["link", "summary", "research"]),
  presentationReasonCode: Schema.optionalKey(
    Schema.Literals([
      "ordinary-update",
      "semantic-summary",
      "interest-match",
      "major-release",
      "breaking-change",
      "deprecation",
      "security-event",
      "service-incident",
      "paper-research"
    ])
  ),
  presentationEvidence: Schema.optionalKey(Schema.String),
  status: Schema.Literals(["selected", "research-pending", "filtered"]),
  reason: Schema.String
});

const runEditorialSelectionDecisionSchema = Schema.Struct({
  ref: Schema.String,
  selected: Schema.Boolean,
  reason: Schema.String
});

const runDeliverySchema = Schema.Struct({
  status: Schema.Literals(["delivered", "dry-run", "failed"]),
  completedAt: Schema.String,
  channel: Schema.Literals(["stdout", "webhook"]),
  stateStatus: Schema.Literals(["updated", "skipped", "failed"]),
  error: Schema.optionalKey(Schema.String)
});

/**
 * Field order matches persisted archive JSON so decoded records re-serialize
 * identically in the golden roundtrip test.
 */
const storedRunAuditSchema = Schema.Struct({
  version: Schema.Literals([1, 2]),
  runId: Schema.String,
  product: Schema.Literals(["subscriptions", "frontier"]),
  generatedAt: Schema.String,
  windowLabel: Schema.optionalKey(Schema.String),
  sources: Schema.mutable(Schema.Array(runSourceResultSchema)),
  counts: Schema.Struct({
    fetched: Schema.Number,
    inWindow: Schema.Number,
    ranked: Schema.Number,
    selected: Schema.Number,
    researchPending: Schema.Number
  }),
  candidates: Schema.mutable(Schema.Array(runCandidateDecisionSchema)),
  editorialSelection: Schema.optionalKey(
    Schema.Struct({
      selectedCount: Schema.Number,
      decisions: Schema.mutable(Schema.Array(runEditorialSelectionDecisionSchema))
    })
  ),
  delivery: runDeliverySchema
});

export function decodeStoredRunAudit(raw: unknown): StoredRunAudit {
  return Schema.decodeUnknownSync(storedRunAuditSchema)(raw);
}
