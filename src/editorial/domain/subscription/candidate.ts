import type { ActivityCardDto, ActivitySource, ActivityType, RepositoryMetadata } from "../../../acquisition/index.js";

type ActivityCard = ActivityCardDto;

export type CandidateProject = {
  repo: string;
  source: ActivitySource;
  category: "discovery" | "release" | "activity" | "article" | "paper";
  score: number;
  actors: string[];
  eventTypes: ActivityType[];
  reasons: string[];
  matchedInterests?: string[];
  events: ActivityCard[];
  repository?: RepositoryMetadata;
  label?: string;
  url?: string;
  description?: string;
};

export type ScoreOptions = {
  interests: readonly string[];
  now: number;
};

export type PresentationDepth = "link" | "summary" | "research";

export type PresentationReasonCode =
  | "ordinary-update"
  | "semantic-summary"
  | "interest-match"
  | "major-release"
  | "breaking-change"
  | "deprecation"
  | "security-event"
  | "service-incident"
  | "paper-research";

export type PresentationDecision = {
  depth: PresentationDepth;
  reasonCode: PresentationReasonCode;
  evidence?: string;
};

export type PresentationPolicy = {
  linkLimit?: number;
  semanticSummaries?: boolean;
  summaryLimit?: number;
};

export type CandidatePresentationSections = {
  links: CandidateProject[];
  summaries: CandidateProject[];
};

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
