import { applyScoringContext, candidateIdentity, refreshRouting } from "../../../integrations/shared/index.js";
import {
  decideCandidate,
  scoreAcquired,
  selectResearchCandidates,
  type CandidateProject
} from "../../../editorial/index.js";

export function scoreAcquiredCandidates(
  acquired: Parameters<typeof scoreAcquired>[0],
  context: Parameters<typeof applyScoringContext>[1],
  config: { interests: string[]; maxPapers: number }
): { rankedCandidates: CandidateProject[]; allCandidates: CandidateProject[] } {
  const rankedCandidates = scoreAcquired(
    acquired.map((entry) => applyScoringContext(refreshRouting(entry), context)),
    { interests: config.interests, now: Date.now() }
  );
  return { rankedCandidates, allCandidates: selectResearchCandidates(rankedCandidates, config.maxPapers) };
}

export function runAuditDecisions(
  rankedCandidates: CandidateProject[],
  candidates: CandidateProject[],
  reasonWhenFiltered: (candidate: CandidateProject) => string,
  presentationPolicy?: Parameters<typeof decideCandidate>[4]
) {
  return rankedCandidates.map((candidate) =>
    decideCandidate(candidate, candidates, reasonWhenFiltered, candidateIdentity, presentationPolicy)
  );
}
