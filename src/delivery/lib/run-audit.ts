import { Schema } from "effect";

/**
 * Structure of a stored run record. Delivery owns the storage shape only:
 * the concrete source-kind strings and the candidate decision rules belong to
 * the acquisition and editorial sides, so `RunSourceResult` is parameterized
 * over its `kind` instead of naming sources here.
 */
type RunProduct = "subscriptions" | "frontier";

/**
 * Storage-format mirrors of editorial's presentation types, kept literal so
 * the persisted run record does not change shape when editorial refines them.
 */
type RunPresentationDepth = "link" | "summary" | "research";

type RunPresentationReasonCode =
  | "ordinary-update"
  | "semantic-summary"
  | "interest-match"
  | "major-release"
  | "breaking-change"
  | "deprecation"
  | "security-event"
  | "service-incident"
  | "paper-research";

export type RunSourceResult<Kind extends string = string> = {
  id: string;
  kind: Kind;
  name: string;
  url?: string;
  status: "ok" | "failed" | "skipped";
  itemCount: number;
  error?: string;
};

type RunCandidateDecision = {
  key: string;
  label: string;
  url?: string;
  score: number;
  depth: RunPresentationDepth;
  presentationReasonCode?: RunPresentationReasonCode;
  presentationEvidence?: string;
  status: "selected" | "research-pending" | "filtered";
  reason: string;
};

type RunEditorialSelectionDecision = {
  ref: string;
  selected: boolean;
  reason: string;
};

export type RunAudit<SourceKind extends string = string> = {
  version: 1 | 2;
  runId: string;
  product: RunProduct;
  generatedAt: string;
  windowLabel?: string;
  sources: RunSourceResult<SourceKind>[];
  counts: {
    fetched: number;
    inWindow: number;
    ranked: number;
    selected: number;
    researchPending: number;
  };
  candidates: RunCandidateDecision[];
  editorialSelection?: {
    selectedCount: number;
    decisions: RunEditorialSelectionDecision[];
  };
};

export type RunDelivery = {
  status: "delivered" | "dry-run" | "failed";
  completedAt: string;
  channel: "stdout" | "webhook";
  stateStatus: "updated" | "skipped" | "failed";
  error?: string;
};

export type StoredRunAudit<SourceKind extends string = string> = RunAudit<SourceKind> & {
  delivery: RunDelivery;
};

export function isFailedRun(run: StoredRunAudit): boolean {
  return (
    run.delivery.status === "failed" ||
    run.delivery.stateStatus === "failed" ||
    run.sources.some((source) => source.status === "failed")
  );
}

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
