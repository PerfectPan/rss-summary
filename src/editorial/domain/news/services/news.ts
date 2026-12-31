import { omitUndefined, parseOffsetMilliseconds, startOfCalendarDay } from "../../../../kernel/index.js";
import type {
  NewsBriefEdition,
  NewsCredibility,
  NewsEvidence,
  NewsSearchHit,
  NewsSourcePolicy,
  NewsStory
} from "../value-objects/news.js";
import { normalizeNewsSourceName } from "./news-quality.js";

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
