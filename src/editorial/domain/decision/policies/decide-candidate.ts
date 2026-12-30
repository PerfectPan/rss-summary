import { omitUndefined } from "../../../../kernel/index.js";
import {
  presentationDecisionForCandidate,
  type CandidateProject,
  type PresentationDepth,
  type PresentationPolicy,
  type PresentationReasonCode
} from "../../subscription/index.js";
import type { CandidateDecision } from "../value-objects/candidate-decision.js";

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
