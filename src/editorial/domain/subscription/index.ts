export {
  applyEditorialSelectionToAudit,
  type CandidateProject,
  type PresentationDepth,
  type PresentationPolicy,
  type PresentationReasonCode
} from "./candidate.js";
export {
  presentationDecisionForCandidate,
  repositoryFactsForCandidate,
  selectCandidatePresentationSections
} from "./presentation.js";
/** @internal */
export { presentationDepthForCandidate } from "./presentation.js";
export { scoreAcquired, selectResearchCandidates } from "./scoring.js";
