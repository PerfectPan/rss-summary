import type { CredibilityMethod, CredibilityTier, SearchHitFields } from "../../../acquisition/index.js";
import { omitUndefined, parseOffsetMilliseconds, startOfCalendarDay } from "../../../kernel/index.js";
import { normalizeNewsSourceName } from "./news-quality.js";

export type NewsSourcePolicy = "authoritative" | "official" | "news";

export type NewsBriefEdition = "noon" | "evening";

export type NewsQueryIntent =
  | "model-release"
  | "developer-change"
  | "service-incident"
  | "security-advisory"
  | "policy-action"
  | "capital-event";

export type NewsTopicQuery = {
  id: string;
  text: string;
  intent: NewsQueryIntent;
  subjectAny: string[];
  eventAny: string[];
  excludedAny: string[];
};

export type NewsTopic = {
  id: string;
  label: string;
  icon: string;
  enabled: boolean;
  sourcePolicy: NewsSourcePolicy;
  maxItems: number;
  queries: NewsTopicQuery[];
};

/** Item credibility plus the numeric certificate the story field still publishes. */
export type NewsCredibility = {
  tier: CredibilityTier;
  method?: CredibilityMethod;
  rank: number;
};

export type NewsSearchHit = SearchHitFields & {
  credibility: { tier: CredibilityTier; method?: CredibilityMethod };
  authorityRank: number;
  topicId: string;
  topicLabel: string;
  sourcePolicy: NewsSourcePolicy;
  queryId: string;
  queryText: string;
  subjectAny: string[];
  eventAny: string[];
  excludedAny: string[];
  rankPosition: number;
};

export type NewsScoreBreakdown = {
  rank: number;
  authority: number;
  freshness: number;
  crossQuery: number;
};

export type NewsStory = {
  id: string;
  title: string;
  canonicalUrl: string;
  summary: string;
  siteName: string;
  publishTime: string;
  rankScore: number;
  authInfoLevel: number;
  authInfoDescription?: string;
  topicIds: string[];
  topicLabels: string[];
  queryIds: string[];
  queries: string[];
  queryHits: number;
  scoreBreakdown: NewsScoreBreakdown;
  score: number;
};

export type SelectedNewsStory = NewsStory & {
  selectedTopicId: string;
};

type NewsStorySelectionReason = "duplicate-title" | "topic-quota" | "brief-cap" | "no-enabled-topic";

export type NewsStoryDecision = {
  story: NewsStory;
  status: "selected" | "filtered";
  reason?: NewsStorySelectionReason;
};

export type NewsStorySelectionResult = {
  stories: SelectedNewsStory[];
  decisions: NewsStoryDecision[];
};

export type NewsTimeWindow = {
  since: number;
  until: number;
  reportedUrls?: string[];
  timezoneOffset?: string;
};

export type NewsHitRejectionReason =
  | "missing-fields"
  | "invalid-publish-time"
  | "outside-window"
  | "insufficient-authority"
  | "low-quality-source"
  | "stale-content"
  | "already-reported"
  | "excluded-content"
  | "subject-mismatch"
  | "intent-mismatch"
  | "invalid-url";

export type NewsHitDecision = {
  hit: NewsSearchHit;
  status: "accepted" | "rejected";
  reason?: NewsHitRejectionReason;
  canonicalUrl?: string;
};

export type NewsStoryBuildResult = {
  stories: NewsStory[];
  decisions: NewsHitDecision[];
};

export type NewsEvidence = {
  id: string;
  title: string;
  url: string;
  publishTime: string;
  summary: string;
  siteName: string;
  suggestedSourceName: string;
  topicIds: string[];
  score: number;
  authorityTier: "official" | "authoritative" | "unrated";
};

export type NewsEditorialItem = {
  topicId: string;
  headline: string;
  summary: string;
  sourceName: string;
  refs: string[];
};

type NewsEditorialIssueReason =
  | "invalid-draft"
  | "invalid-item"
  | "invalid-topic"
  | "invalid-headline"
  | "invalid-summary"
  | "invalid-source-name"
  | "non-chinese-text"
  | "traditional-chinese"
  | "clickbait-or-boilerplate"
  | "unknown-reference"
  | "duplicate-reference"
  | "topic-quota-exceeded";

export type NewsEditorialIssue = {
  index: number;
  refs: string[];
  reason: NewsEditorialIssueReason;
  message: string;
};

export type NewsEditorialValidation = {
  items: NewsEditorialItem[];
  issues: NewsEditorialIssue[];
};

export class NewsDraftValidationError extends Error {
  readonly code = "NEWS_DRAFT_VALIDATION_FAILED";

  constructor(readonly issues: readonly NewsEditorialIssue[]) {
    super("News editorial draft must contain at least one valid item");
    this.name = "NewsDraftValidationError";
  }
}

export function projectNewsHit(
  result: {
    id: string;
    title: string;
    siteName?: string;
    url: string;
    snippet?: string;
    summary?: string;
    publishTime?: string;
    publishDay?: NewsSearchHit["publishDay"];
    rankScore?: number;
    authInfoDescription?: string;
    rankPosition: number;
  },
  binding: {
    topicId: string;
    topicLabel: string;
    sourcePolicy: NewsSourcePolicy;
    queryId: string;
    queryText: string;
    subjectAny: readonly string[];
    eventAny: readonly string[];
    excludedAny: readonly string[];
  },
  credibility: NewsCredibility
): NewsSearchHit {
  return omitUndefined({
    id: result.id,
    title: result.title,
    siteName: result.siteName,
    url: result.url,
    snippet: result.snippet,
    summary: result.summary,
    publishTime: result.publishTime,
    publishDay: result.publishDay,
    rankScore: result.rankScore,
    authInfoDescription: result.authInfoDescription,
    credibility: omitUndefined({
      tier: credibility.tier,
      method: credibility.method || undefined
    }),
    authorityRank: credibility.rank,
    topicId: binding.topicId,
    topicLabel: binding.topicLabel,
    sourcePolicy: binding.sourcePolicy,
    queryId: binding.queryId,
    queryText: binding.queryText,
    subjectAny: [...binding.subjectAny],
    eventAny: [...binding.eventAny],
    excludedAny: [...binding.excludedAny],
    rankPosition: result.rankPosition
  });
}

const noonCutoffMinutes = 12 * 60 + 30;
const maxNewsEvidenceItems = 24;

function timeAtOffset(instant: number, timezoneOffset: string): string {
  const shifted = new Date(instant + parseOffsetMilliseconds(timezoneOffset));
  return shifted.toISOString().slice(11, 16);
}

const maxCatchUpWindowMs = 72 * 3_600_000;

function dayAtOffset(instant: number, timezoneOffset: string): string {
  return new Date(instant + parseOffsetMilliseconds(timezoneOffset)).toISOString().slice(0, 10);
}

export function validateNewsCatchUpWindow(since: number, until: number): void {
  const duration = until - since;
  if (!(duration > 0 && duration <= maxCatchUpWindowMs)) {
    throw new Error("Catch-up window must be within 72 hours of occurrence.");
  }
}

/** @internal */
export function resolveNewsEditionWindow(
  until: number,
  timezoneOffset: string,
  edition: NewsBriefEdition
): { day: string; since: number; until: number; label: string; timezoneOffset: string } {
  if (!Number.isFinite(until)) {
    throw new Error("occurrence must be a valid date-time.");
  }
  const day = dayAtOffset(until, timezoneOffset);
  const dayStart = startOfCalendarDay(day, timezoneOffset);
  const noonCutoff = dayStart + noonCutoffMinutes * 60_000;
  const since = edition === "noon" ? dayStart : noonCutoff;
  const windowEnd = edition === "noon" ? Math.min(until, noonCutoff) : until;
  if (windowEnd <= since) {
    throw new Error(`${edition} news occurrence is earlier than its delivery window.`);
  }
  return {
    day,
    since,
    until: windowEnd,
    label: `${edition === "noon" ? "00:00" : "12:30"}–${timeAtOffset(windowEnd, timezoneOffset)}`,
    timezoneOffset
  };
}

export function resolveNewsBriefWindow(
  input: {
    edition: NewsBriefEdition;
    until: number;
    occurrenceLabel: string;
    since?: number;
    sinceLabel?: string;
  },
  timezoneOffset: string
): { day: string; since: number; until: number; label: string; timezoneOffset: string } {
  if (input.since !== undefined) {
    validateNewsCatchUpWindow(input.since, input.until);
    return {
      day: dayAtOffset(input.until, timezoneOffset),
      since: input.since,
      until: input.until,
      label: `${input.sinceLabel ?? new Date(input.since).toISOString()}–${input.occurrenceLabel}（补采）`,
      timezoneOffset
    };
  }
  return resolveNewsEditionWindow(input.until, timezoneOffset, input.edition);
}

function authorityTierForRank(rank: number): NewsEvidence["authorityTier"] {
  if (rank <= 1) {
    return "official";
  }
  if (rank <= 2) {
    return "authoritative";
  }
  return "unrated";
}

export function projectNewsEvidencePool(candidates: readonly NewsStory[]): {
  evidence: NewsEvidence[];
  candidateById: Map<string, NewsStory>;
} {
  const counts = new Map<string, number>();
  const evidence: NewsEvidence[] = [];
  const candidateById = new Map<string, NewsStory>();
  for (const story of candidates.slice(0, maxNewsEvidenceItems)) {
    let suffix = counts.get(story.id) ?? 1;
    let id = story.id;
    while (candidateById.has(id)) {
      suffix += 1;
      id = `${story.id}#${suffix}`;
    }
    counts.set(story.id, suffix);
    candidateById.set(id, story);
    evidence.push({
      id,
      title: story.title,
      url: story.canonicalUrl,
      publishTime: story.publishTime,
      summary: story.summary,
      siteName: story.siteName,
      suggestedSourceName: normalizeNewsSourceName(story.siteName, story.canonicalUrl),
      topicIds: story.topicIds,
      score: story.score,
      authorityTier: authorityTierForRank(story.authInfoLevel)
    });
  }
  return { evidence, candidateById };
}
