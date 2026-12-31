import { omitUndefined } from "../../../../kernel/index.js";
import { presentationDecisionForCandidate } from "../../subscription/services/presentation.js";
import type {
  CandidateProject,
  PresentationDepth,
  PresentationPolicy,
  PresentationReasonCode
} from "../../subscription/value-objects/candidate.js";

export type EditorialSelectionDecision = {
  ref: string;
  selected: boolean;
  reason: string;
};

type SelectionAudit = {
  counts: {
    fetched: number;
    inWindow: number;
    ranked: number;
    selected: number;
    researchPending: number;
  };
  candidates: ReadonlyArray<{ key: string; reason: string; status: string }>;
};

export type CandidateDecision = {
  key: string;
  label: string;
  url?: string;
  score: number;
  depth: PresentationDepth;
  presentationReasonCode?: PresentationReasonCode;
  presentationEvidence?: string;
  status: "selected" | "research-pending" | "filtered";
  reason: string;
};

export function runAuditCounts(input: {
  fetched: number;
  inWindow: number;
  ranked: number;
  candidates: CandidateProject[];
}) {
  return {
    fetched: input.fetched,
    inWindow: input.inWindow,
    ranked: input.ranked,
    selected: input.candidates.filter((candidate) => candidate.category !== "paper").length,
    researchPending: input.candidates.filter((candidate) => candidate.category === "paper").length
  };
}

export function auditReasonWhenFiltered(
  researchSet: Set<CandidateProject>,
  own: (value: CandidateProject) => string | undefined
): (value: CandidateProject) => string {
  return (value) => {
    if (!researchSet.has(value)) {
      return "paper abstract did not pass interest or quota";
    }
    return own(value) ?? "not selected";
  };
}

export function decideCandidate(
  candidate: CandidateProject,
  selectedCandidates: CandidateProject[],
  reasonWhenFiltered: (candidate: CandidateProject) => string,
  identify: (candidate: CandidateProject) => string,
  presentationPolicy: PresentationPolicy = {}
): CandidateDecision {
  const selected = selectedCandidates.includes(candidate);
  const presentation = presentationDecisionForCandidate(candidate, presentationPolicy);
  const depth: PresentationDepth = presentation.depth;
  const presentationReasonCode: PresentationReasonCode = presentation.reasonCode;
  const status: CandidateDecision["status"] = selected
    ? depth === "research"
      ? "research-pending"
      : "selected"
    : "filtered";
  return omitUndefined({
    key: identify(candidate),
    label: candidate.label ?? candidate.repo,
    url: candidate.url || undefined,
    score: candidate.score,
    depth,
    presentationReasonCode,
    presentationEvidence: presentation.evidence || undefined,
    status,
    reason: selected
      ? depth === "research"
        ? "requires source verification before publication"
        : depth === "summary"
          ? `selected for expanded summary: ${presentation.reasonCode}${presentation.evidence ? ` (${presentation.evidence})` : ""}`
          : "selected for one-line delivery"
      : reasonWhenFiltered(candidate)
  });
}

/** Write the model selection onto the run audit. Delivery stores the record. */
export function applyEditorialSelectionToAudit<T extends SelectionAudit>(
  audit: T,
  decisions: ReadonlyArray<EditorialSelectionDecision>,
  selectedCount: number
): T & {
  editorialSelection: {
    decisions: EditorialSelectionDecision[];
    selectedCount: number;
  };
} {
  const decisionByRef = new Map(decisions.map((decision) => [decision.ref, decision]));
  return {
    ...audit,
    counts: { ...audit.counts, selected: selectedCount },
    candidates: audit.candidates.map((candidate) => {
      const decision = decisionByRef.get(candidate.key);
      return decision?.selected
        ? candidate
        : {
            ...candidate,
            reason: decision?.reason ?? "AI selection omitted this item",
            status: "filtered" as const
          };
    }),
    editorialSelection: {
      decisions: [...decisions],
      selectedCount
    }
  };
}
