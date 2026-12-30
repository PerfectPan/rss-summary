import { Effect } from "effect";

import {
  editionRotation,
  isSearchFailure,
  mergeSearches,
  NewsSearchError,
  resolveNewsCredibility,
  selectQueryIds,
  settleSearches,
  type NewsSearchInput,
  type SearchSettlement
} from "../../../acquisition/index.js";
import {
  buildNewsStoriesWithAudit,
  projectNewsHit,
  selectNewsStoriesWithAudit,
  type NewsBriefEdition,
  type NewsStory,
  type SelectedNewsStory
} from "../../../editorial/index.js";
import type { GlmResearch } from "../../../integrations/glm/index.js";
import type { AuditedSearchPage as NewsSearchPage } from "../../../integrations/grok/index.js";
import { Option, Schema } from "effect";

import {
  calendarDayAtOffset,
  canonicalizeUrl,
  parseOffsetMilliseconds,
  startOfCalendarDay
} from "../../../kernel/index.js";
import type { NewsSearchRequest } from "./hybrid.js";
import {
  buildNewsAudit,
  summarizeNewsSources,
  type NewsBriefAudit,
  type NewsSourceStatus,
  type NewsTopic
} from "./output.js";
import { buildNewsRequests, createNewsSearchRun, resolveNewsSearchConfig } from "./search.js";
import { loadNewsTopics } from "./topics.js";

/** @internal */
export type { NewsBriefEdition };

/** @internal */
export type RivusNewsBriefInput = {
  occurrence: string;
  edition: NewsBriefEdition;
  since?: string;
  reportedUrls?: string[];
};

/** Application result: pure document fields. Presentation adds `markdown`. */
export type RivusNewsBriefResult = {
  audit: NewsBriefAudit;
  day: string;
  edition: NewsBriefEdition;
  generatedAt: string;
  itemCount: number;
  warnings: string[];
  sourceStatus?: NewsSourceStatus;
  windowLabel: string;
  stories: SelectedNewsStory[];
  topics: NewsTopic[];
};

/** Tool shape after presentation renders Markdown. */
export type RivusNewsBriefOutput = RivusNewsBriefResult & { markdown: string };

/**
 * Every configured query failed because of provider or network availability.
 * Standalone news briefs still fail; aggregate products may safely degrade by
 * consuming the attached empty result and its complete per-query audit.
 * @internal
 */
export class AllNewsQueriesFailedError extends Error {
  readonly result: RivusNewsBriefResult;

  constructor(result: RivusNewsBriefResult) {
    const grokFailures = result.audit.queries.filter(({ errorCode }) => errorCode?.startsWith("grok_"));
    const reasons: Record<string, string> = {
      grok_timeout: "Grok 搜索超时",
      grok_call_limit: "Grok 持续追加搜索，已终止本次请求",
      grok_output_limit: "Grok 输出超过限制",
      grok_not_found: "未找到 Grok CLI",
      grok_invalid_response: "Grok 未返回完整、可验证的搜索结果",
      grok_source_policy: "Grok 不支持当前来源要求"
    };
    super(
      grokFailures.length
        ? `新闻搜索未完成：${[...new Set(grokFailures.map(({ errorCode }) => reasons[errorCode!] ?? "Grok 调用失败"))].join("；")}。本次未生成新闻简报。`
        : "All news search queries failed."
    );
    this.name = "AllNewsQueriesFailedError";
    this.result = result;
  }
}

type NewsBriefDependencies = {
  maxQueries?: number;
  glm?: GlmResearch;
  env?: NodeJS.ProcessEnv;
  now?: () => Date;
  random?: () => number;
  search?: (input: NewsSearchInput) => Promise<NewsSearchPage>;
  sleep?: (milliseconds: number) => Promise<void>;
  topics?: NewsTopic[];
};

const noonCutoffMinutes = 12 * 60 + 30;
const newsSearchConcurrency = 2;

const asError = (cause: unknown): Error => (cause instanceof Error ? cause : new Error(String(cause)));

function timeAtOffset(instant: number, timezoneOffset: string): string {
  const shifted = new Date(instant + parseOffsetMilliseconds(timezoneOffset));
  return shifted.toISOString().slice(11, 16);
}

/** @internal */
export function resolveNewsEditionWindow(
  occurrence: string,
  timezoneOffset: string,
  edition: NewsBriefEdition
): { day: string; since: number; until: number; label: string; timezoneOffset: string } {
  const until = Date.parse(occurrence);
  if (!Number.isFinite(until)) {
    throw new Error("occurrence must be a valid date-time.");
  }
  const day = calendarDayAtOffset(occurrence, timezoneOffset);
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

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

const decodeInputRecord = Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.Unknown));
const decodeString = Schema.decodeUnknownOption(Schema.String);
const decodeStringArray = Schema.decodeUnknownOption(Schema.Array(Schema.String));

function parseInput(value: unknown): RivusNewsBriefInput {
  const decoded = decodeInputRecord(value);
  if (Option.isNone(decoded)) {
    throw new Error("Rivus news brief input must be an object.");
  }
  const input = decoded.value;
  if (input.edition !== "noon" && input.edition !== "evening") {
    throw new Error("edition must be noon or evening.");
  }
  const occurrence = decodeString(input.occurrence);
  if (Option.isNone(occurrence) || occurrence.value.trim() === "") {
    throw new Error("occurrence must be a non-empty date-time string.");
  }
  let since: string | undefined;
  if (input.since !== undefined) {
    const decodedSince = decodeString(input.since);
    if (Option.isNone(decodedSince) || !Number.isFinite(Date.parse(decodedSince.value))) {
      throw new Error("since must be an ISO date-time.");
    }
    const duration = Date.parse(occurrence.value) - Date.parse(decodedSince.value);
    if (!(duration > 0 && duration <= 72 * 3_600_000)) {
      throw new Error("Catch-up window must be within 72 hours of occurrence.");
    }
    since = decodedSince.value;
  }
  let reportedUrls: string[] | undefined;
  if (input.reportedUrls !== undefined) {
    const urls = decodeStringArray(input.reportedUrls);
    if (Option.isNone(urls) || urls.value.length > 1000) {
      throw new Error("reportedUrls must contain at most 1000 valid URLs.");
    }
    reportedUrls = urls.value.map((url) => {
      const canonical = canonicalizeUrl(url);
      if (!canonical) {
        throw new Error("reportedUrls must contain at most 1000 valid URLs.");
      }
      return canonical;
    });
  }
  return { edition: input.edition, occurrence: occurrence.value, since, reportedUrls };
}

function resolveBriefWindow(input: RivusNewsBriefInput, timezoneOffset: string) {
  const base = input.since
    ? {
        day: calendarDayAtOffset(input.occurrence, timezoneOffset),
        since: Date.parse(input.since),
        until: Date.parse(input.occurrence),
        label: `${input.since}–${input.occurrence}（补采）`,
        timezoneOffset
      }
    : resolveNewsEditionWindow(input.occurrence, timezoneOffset, input.edition);
  return { ...base, reportedUrls: input.reportedUrls };
}

function projectSettledHits(requests: readonly NewsSearchRequest[], settled: readonly SearchSettlement[]) {
  return settled.flatMap((result, index) => {
    if (result._tag !== "Fulfilled") {
      return [];
    }
    const request = requests[index]!;
    return result.value.results.map((searchResult) =>
      projectNewsHit(
        searchResult,
        {
          topicId: request.topic.id,
          topicLabel: request.topic.label,
          sourcePolicy: request.topic.sourcePolicy,
          queryId: request.query.id,
          queryText: request.query.text,
          subjectAny: request.query.subjectAny,
          eventAny: request.query.eventAny,
          excludedAny: request.query.excludedAny
        },
        resolveNewsCredibility(searchResult)
      )
    );
  });
}

function failOrDegradeAllQueries(
  requests: readonly NewsSearchRequest[],
  settled: readonly SearchSettlement[],
  context: {
    day: string;
    edition: NewsBriefEdition;
    generatedAt: string;
    sourceStatus: NewsSourceStatus;
    topics: NewsTopic[];
    warnings: string[];
    windowLabel: string;
  }
): Effect.Effect<RivusNewsBriefResult, Error> {
  const failures = settled.flatMap((result) => (result._tag === "Rejected" ? [result.reason] : []));
  if (!failures.every((error) => isSearchFailure(error))) {
    return Effect.fail(new AggregateError(failures, "All news search queries failed."));
  }
  const unavailable: RivusNewsBriefResult = {
    audit: buildNewsAudit(requests, settled, [], [], 0, 0),
    day: context.day,
    edition: context.edition,
    generatedAt: context.generatedAt,
    itemCount: 0,
    warnings: context.warnings,
    sourceStatus: context.sourceStatus,
    windowLabel: context.windowLabel,
    stories: [],
    topics: context.topics
  };
  if (
    failures.every(
      (error) => isSearchFailure(error) && ["local_budget_exhausted", "query_deferred"].includes(error.code)
    )
  ) {
    return Effect.succeed(unavailable);
  }
  return Effect.fail(new AllNewsQueriesFailedError(unavailable));
}

/** Collected brief payload paired with the full ranked candidate stories for two-phase editing. */
export type CollectedRivusNewsBrief = {
  result: RivusNewsBriefResult;
  candidates: NewsStory[];
};

export function collectRivusNewsBrief(
  value: unknown,
  dependencies: NewsBriefDependencies = {}
): Effect.Effect<CollectedRivusNewsBrief, Error> {
  return Effect.gen(function* () {
    const input = yield* Effect.try({ try: () => parseInput(value), catch: asError });
    const env = dependencies.env ?? process.env;
    const timezoneOffset = env.FEED_TIMEZONE_OFFSET ?? "+08:00";
    const window = yield* Effect.try({
      try: () => resolveBriefWindow(input, timezoneOffset),
      catch: asError
    });
    const rotation = editionRotation(window.day, input.edition);
    const topics = (dependencies.topics ?? loadNewsTopics(env.NEWS_TOPICS_FILE)).filter(({ enabled }) => enabled);
    if (topics.length === 0) {
      return yield* Effect.fail(new Error("At least one news topic must be enabled."));
    }
    const config = yield* Effect.try({
      try: () => resolveNewsSearchConfig(env, dependencies.maxQueries),
      catch: asError
    });
    const requests = buildNewsRequests(topics, {
      count: config.count,
      mode: config.mode,
      rotation,
      timezoneOffset,
      window
    });
    const selectedQueryIds = selectQueryIds(
      requests.map((request) => request.query.id),
      rotation,
      config.maxQueries
    );
    const searchRun = yield* Effect.try({
      try: () =>
        createNewsSearchRun({
          config,
          env,
          glm: dependencies.glm,
          requests,
          retry: {
            now: dependencies.now,
            random: dependencies.random ?? Math.random,
            sleep: dependencies.sleep ?? sleep
          },
          rotation,
          search: dependencies.search,
          selectedQueryIds,
          window
        }),
      catch: asError
    });
    const settled = yield* settleSearches(
      requests,
      (request) => {
        const supplement = searchRun.supplementSources(request);
        if (!selectedQueryIds.has(request.query.id)) {
          if (supplement.length === 0) {
            return Effect.fail(new NewsSearchError("query_deferred", "Query deferred by the per-run search limit."));
          }
          // The primary never ran for this query; the supplement answers alone
          // and the audit discloses it through the deferral code.
          return Effect.map(mergeSearches(supplement)(request.input), (page) => ({
            ...page,
            providerFallback: { triggeredBy: "query_deferred" }
          }));
        }
        const primary = searchRun.execute
          ? Effect.tryPromise({ try: () => searchRun.execute!(request), catch: (reason) => reason })
          : searchRun.newsSearch(request.input);
        return supplement.length === 0
          ? primary
          : mergeSearches([{ name: config.mode, search: () => primary }, ...supplement])(request.input);
      },
      config.mode !== "doubao" ? 1 : newsSearchConcurrency
    );
    const { sourceStatus, warnings } = summarizeNewsSources(requests, settled);
    const generatedAt = (dependencies.now ?? (() => new Date()))().toISOString();
    if (!settled.some((result) => result._tag === "Fulfilled")) {
      const unavailable = yield* failOrDegradeAllQueries(requests, settled, {
        day: window.day,
        edition: input.edition,
        generatedAt,
        sourceStatus,
        topics,
        warnings,
        windowLabel: window.label
      });
      return { result: unavailable, candidates: [] };
    }

    const built = buildNewsStoriesWithAudit(projectSettledHits(requests, settled), window);
    const selection = selectNewsStoriesWithAudit(built.stories, topics);
    const stories = selection.stories;
    return {
      result: {
        audit: buildNewsAudit(
          requests,
          settled,
          built.decisions,
          selection.decisions,
          built.stories.length,
          stories.length
        ),
        day: window.day,
        edition: input.edition,
        generatedAt,
        itemCount: stories.length,
        warnings,
        sourceStatus,
        windowLabel: window.label,
        stories,
        topics
      },
      candidates: built.stories
    };
  });
}

export function generateRivusNewsBrief(
  value: unknown,
  dependencies: NewsBriefDependencies = {}
): Effect.Effect<RivusNewsBriefResult, Error> {
  return Effect.map(collectRivusNewsBrief(value, dependencies), ({ result }) => result);
}
