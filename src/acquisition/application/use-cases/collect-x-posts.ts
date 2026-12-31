import { Effect, Schema } from "effect";

import { boundedInteger, omitUndefined } from "../../../kernel/index.js";
import { calendarDayAtOffset } from "../../../kernel/time.js";
import type { GrokAccountsRequest, GrokProcessRequest, XAccountBatchResult } from "../ports.js";
import { isSearchFailure } from "../../domain/search/adapters/search-failure.js";
import { NewsSearchError } from "../../domain/search/errors/search-error.js";
import type {
  NativeSearchReceipt,
  SearchInput,
  SearchPage,
  SearchUsage
} from "../../domain/search/value-objects/search-page.js";
import type { BudgetUsage } from "../../domain/budget/value-objects/budget.js";
import { searchBudgetDefaults } from "../services/budget-defaults.js";
import { instantSchema } from "../services/cache-request.js";
import type { BudgetedSearch } from "../services/with-budget.js";

const X_KEYWORD_SEARCH_TOOL_LIMIT = 10;
const MAX_ACCOUNTS_PER_SESSION = 15;

const inputSchema = Schema.Struct({
  handles: Schema.Array(Schema.String.check(Schema.isPattern(/^@?[a-zA-Z0-9_]{1,15}$/u))),
  since: instantSchema,
  until: instantSchema
});

function pageReceipt(page: SearchPage): NativeSearchReceipt | undefined {
  return (page as SearchPage & { grok?: NativeSearchReceipt }).grok;
}

function errorReceipt(error: NewsSearchError): NativeSearchReceipt | undefined {
  return (error as NewsSearchError & { grok?: NativeSearchReceipt }).grok;
}

type XAccountAuditEntry = {
  handle: string;
  status: "ok" | "failed";
  acceptedCount: number;
  limitReached?: boolean;
  errorCode?: string;
  grok?: NativeSearchReceipt;
  searchUsage?: SearchUsage;
};

export type XAccountPosts = {
  posts: Array<{
    id: string;
    author: string;
    url: string;
    title: string;
    summary: string;
    publishedAt: string;
  }>;
  audit: XAccountAuditEntry[];
  session?: NativeSearchReceipt;
};

type XAccountClient = {
  search: (value: GrokProcessRequest) => Promise<SearchPage>;
  searchAccounts?: (value: GrokAccountsRequest) => Promise<XAccountBatchResult>;
};

/** @internal */
export type OpenSearchBudget = (options: {
  provider: string;
  stateFile: string;
  dailyLimit: number;
  monthlyLimit: number;
  timezoneOffset: string;
  cacheTtlMs: number;
  now?: () => Date;
  search: () => Promise<SearchPage>;
}) => BudgetedSearch;

export type CollectXAccountOptions = {
  env: NodeJS.ProcessEnv;
  now?: () => Date;
  client?: XAccountClient;
  openClient?: () => XAccountClient;
  openBudget: OpenSearchBudget;
};

const accountSummaryGuidance =
  "Summarize only the author's own claims, preserve attribution, and distinguish a new post from the date of any older event it discusses.";

function singleAccountInstruction(handle: string): string {
  return [
    `Collect posts authored by @${handle}. Use from:${handle} with Latest ordering.`,
    "Include original posts, quotes with the author's own commentary, self-threads, and substantive replies, including experiences, opinions, research and tutorials. Exclude only pure reposts; do not add -filter:replies to the search query and do not restrict to news or announcements.",
    accountSummaryGuidance
  ].join("\n");
}

const multiAccountInstruction = [
  "Collect posts authored by each listed account independently using one from:<handle> search per account with Latest ordering.",
  "Include all in-window posts authored by each account: original posts, quotes, self-threads, and all replies (including short, casual, greeting, thank-you, or emoji-only replies, as well as experiences, opinions, research and tutorials). Exclude only pure reposts; do not add -filter:replies to the search query and do not restrict to news or announcements.",
  "Keep the same per-account collection completeness as a single-account search: do not pre-filter, drop, or omit short, greeting, or emoji replies because multiple accounts are collected together; leave low-information filtering to the downstream editorial stage.",
  accountSummaryGuidance
].join("\n");

function acceptAccountPage(
  handle: string,
  page: SearchPage,
  sinceMs: number,
  untilMs: number,
  count: number,
  searchUsage: SearchUsage | undefined
): { posts: XAccountPosts["posts"]; audit: XAccountAuditEntry } {
  const inWindow = page.results.filter((post) => {
    const publishMs = Date.parse(post.publishTime ?? "");
    return Number.isFinite(publishMs) && publishMs >= sinceMs && publishMs < untilMs;
  });
  return {
    posts: inWindow.map((post) => ({
      id: post.id,
      author: handle,
      url: post.url,
      title: post.title,
      summary: post.summary ?? "",
      publishedAt: post.publishTime!
    })),
    audit: {
      handle,
      status: "ok",
      acceptedCount: inWindow.length,
      limitReached: page.resultCount >= Math.min(count, X_KEYWORD_SEARCH_TOOL_LIMIT),
      grok: pageReceipt(page),
      searchUsage
    }
  };
}

function failedAudit(handle: string, error: NewsSearchError): XAccountAuditEntry {
  return {
    handle,
    status: "failed",
    acceptedCount: 0,
    errorCode: error.code,
    grok: errorReceipt(error)
  };
}

type ResolvedHandle = { posts: XAccountPosts["posts"]; audit: XAccountAuditEntry };
type ReservedHandle = { handle: string; searchInput: SearchInput; usage: BudgetUsage };

type CollectionContext = {
  since: string;
  until: string;
  sinceMs: number;
  untilMs: number;
  count: number;
  handles: string[];
  client: XAccountClient;
  budgetBase: Omit<Parameters<OpenSearchBudget>[0], "search">;
  searchInputFor: (handle: string) => SearchInput;
  singleHandleSearch: (handle: string) => Promise<SearchPage>;
};

function parseCollectionContext(
  value: typeof inputSchema.Type,
  options: CollectXAccountOptions
): CollectionContext | undefined {
  const input = Schema.decodeUnknownSync(inputSchema)(value);
  const sinceMs = Date.parse(input.since);
  const untilMs = Date.parse(input.until);
  const since = new Date(sinceMs).toISOString();
  const until = new Date(untilMs).toISOString();
  if (since >= until) {
    throw new Error("X account collection requires a non-empty time window.");
  }
  const handles = [...new Set(input.handles.map((handle) => handle.replace(/^@/u, "").toLowerCase()))];
  if (!handles.length) {
    return undefined;
  }
  const env = options.env;
  const timezoneOffset = env.FEED_TIMEZONE_OFFSET ?? "+08:00";
  const model = env.NEWS_GROK_MODEL?.trim() || undefined;
  if (model && !/^[a-zA-Z0-9._-]+$/u.test(model)) {
    throw new Error("Invalid NEWS_GROK_MODEL.");
  }
  const count = boundedInteger(env.X_ACCOUNT_POSTS_PER_FETCH, X_KEYWORD_SEARCH_TOOL_LIMIT, 1, 50);
  const client = options.client ?? options.openClient?.();
  if (!client) {
    throw new Error("X account collection requires a search client.");
  }
  const cacheSince = new Date(Math.floor(sinceMs / 3_600_000) * 3_600_000).toISOString();
  const cacheUntil = new Date(Math.ceil(untilMs / 3_600_000) * 3_600_000).toISOString();
  const sinceDay = calendarDayAtOffset(since, timezoneOffset);
  const day = calendarDayAtOffset(new Date(untilMs - 1).toISOString(), timezoneOffset);
  return {
    since,
    until,
    sinceMs,
    untilMs,
    count,
    handles,
    client,
    budgetBase: {
      provider: `grok://cli/v1/${model ?? "default"}`,
      stateFile: env.NEWS_SEARCH_STATE_FILE?.trim() || searchBudgetDefaults.stateFile,
      dailyLimit: boundedInteger(env.NEWS_SEARCH_DAILY_LIMIT, searchBudgetDefaults.grok.dailyLimit, 0, 100_000),
      monthlyLimit: boundedInteger(env.NEWS_SEARCH_MONTHLY_LIMIT, searchBudgetDefaults.grok.monthlyLimit, 0, 1_000_000),
      timezoneOffset,
      cacheTtlMs:
        boundedInteger(env.NEWS_SEARCH_CACHE_TTL_MINUTES, searchBudgetDefaults.cacheTtlMinutes, 0, 43_200) * 60_000,
      now: options.now
    },
    searchInputFor: (handle) => ({
      query: `x-account:v1:${handle}:${cacheSince}:${cacheUntil}`,
      count,
      sinceDay,
      day,
      sourcePolicy: "news"
    }),
    singleHandleSearch: (handle) =>
      client.search({ handle, since, until, count, instruction: singleAccountInstruction(handle) })
  };
}

function failedEntry(handle: string, error: NewsSearchError): ResolvedHandle {
  return { posts: [], audit: failedAudit(handle, error) };
}

function captureSearchFailure<A>(
  effect: Effect.Effect<A, unknown>
): Effect.Effect<{ ok: true; value: A } | { ok: false; error: NewsSearchError }, unknown> {
  return Effect.gen(function* () {
    const outcome = yield* Effect.result(effect);
    if (outcome._tag === "Success") {
      return { ok: true as const, value: outcome.success };
    }
    if (!isSearchFailure(outcome.failure)) {
      return yield* Effect.fail(outcome.failure);
    }
    return { ok: false as const, error: outcome.failure as NewsSearchError };
  });
}

function collectSequentially(
  ctx: CollectionContext,
  options: CollectXAccountOptions
): Effect.Effect<XAccountPosts, unknown> {
  return Effect.gen(function* () {
    const result: XAccountPosts = { posts: [], audit: [] };
    for (const handle of ctx.handles) {
      const search = options.openBudget({ ...ctx.budgetBase, search: () => ctx.singleHandleSearch(handle) });
      const outcome = yield* captureSearchFailure(search(ctx.searchInputFor(handle)));
      if (!outcome.ok) {
        result.audit.push(failedAudit(handle, outcome.error));
        continue;
      }
      const accepted = acceptAccountPage(
        handle,
        outcome.value,
        ctx.sinceMs,
        ctx.untilMs,
        ctx.count,
        outcome.value.searchUsage
      );
      result.posts.push(...accepted.posts);
      result.audit.push(accepted.audit);
    }
    return result;
  });
}

function reserveUncachedHandles(
  ctx: CollectionContext,
  budget: BudgetedSearch
): Effect.Effect<{ resolved: Map<string, ResolvedHandle>; reserved: ReservedHandle[] }, unknown> {
  return Effect.gen(function* () {
    const resolved = new Map<string, ResolvedHandle>();
    const reserved: ReservedHandle[] = [];
    for (const handle of ctx.handles) {
      const searchInput = ctx.searchInputFor(handle);
      const outcome = yield* captureSearchFailure(budget.reserve(searchInput));
      if (!outcome.ok) {
        resolved.set(handle, failedEntry(handle, outcome.error));
        continue;
      }
      const { cached, usage } = outcome.value;
      if (cached) {
        const page = cached as SearchPage & { searchUsage?: SearchUsage };
        resolved.set(handle, acceptAccountPage(handle, page, ctx.sinceMs, ctx.untilMs, ctx.count, page.searchUsage));
        continue;
      }
      reserved.push({ handle, searchInput, usage });
    }
    return { resolved, reserved };
  });
}

function storeAndAccept(
  ctx: CollectionContext,
  budget: BudgetedSearch,
  target: ReservedHandle,
  page: SearchPage,
  fetchedAt: string
): Effect.Effect<ResolvedHandle, unknown> {
  return Effect.gen(function* () {
    const stored = yield* captureSearchFailure(budget.remember(target.searchInput, page, fetchedAt));
    if (!stored.ok) {
      return failedEntry(target.handle, stored.error);
    }
    return acceptAccountPage(target.handle, page, ctx.sinceMs, ctx.untilMs, ctx.count, {
      ...target.usage,
      source: "network",
      fetchedAt
    });
  });
}

function collectReservedHandles(
  ctx: CollectionContext,
  budget: BudgetedSearch,
  reserved: readonly ReservedHandle[],
  resolved: Map<string, ResolvedHandle>,
  now: () => Date
): Effect.Effect<NativeSearchReceipt | undefined, unknown> {
  return Effect.gen(function* () {
    let lastSession: NativeSearchReceipt | undefined;
    for (let index = 0; index < reserved.length; index += MAX_ACCOUNTS_PER_SESSION) {
      const chunk = reserved.slice(index, index + MAX_ACCOUNTS_PER_SESSION);
      if (chunk.length === 1) {
        const target = chunk[0]!;
        const outcome = yield* captureSearchFailure(
          Effect.tryPromise({ try: () => ctx.singleHandleSearch(target.handle), catch: (reason) => reason })
        );
        resolved.set(
          target.handle,
          outcome.ok
            ? yield* storeAndAccept(ctx, budget, target, outcome.value, now().toISOString())
            : failedEntry(target.handle, outcome.error)
        );
        continue;
      }
      const batchOutcome = yield* captureSearchFailure(
        Effect.tryPromise({
          try: () =>
            ctx.client.searchAccounts!({
              handles: chunk.map(({ handle }) => handle),
              since: ctx.since,
              until: ctx.until,
              count: ctx.count,
              instruction: multiAccountInstruction
            }),
          catch: (reason) => reason
        })
      );
      if (!batchOutcome.ok) {
        const receipt = errorReceipt(batchOutcome.error);
        const grok = receipt ? { nativeTools: [...receipt.nativeTools], rejectedResults: 0 } : undefined;
        for (const { handle } of chunk) {
          resolved.set(handle, {
            posts: [],
            audit: { handle, status: "failed", acceptedCount: 0, errorCode: batchOutcome.error.code, grok }
          });
        }
        lastSession = receipt ?? lastSession;
        continue;
      }
      const batch = batchOutcome.value;
      const fetchedAt = now().toISOString();
      const outcomesByHandle = new Map(
        batch.accounts.map((entry) => [entry.handle.replace(/^@/u, "").toLowerCase(), entry])
      );
      for (const target of chunk) {
        const entry = outcomesByHandle.get(target.handle);
        if (!entry) {
          const grok = batch.session ? { nativeTools: [...batch.session.nativeTools], rejectedResults: 0 } : undefined;
          const missing = new NewsSearchError(
            "grok_account_missing",
            `Grok response omitted account @${target.handle}.`,
            {
              grok
            }
          );
          resolved.set(target.handle, failedEntry(target.handle, missing));
        } else if (entry.status === "failed") {
          resolved.set(target.handle, failedEntry(target.handle, entry.error));
        } else {
          resolved.set(target.handle, yield* storeAndAccept(ctx, budget, target, entry.page, fetchedAt));
        }
      }
      lastSession = batch.session ?? lastSession;
    }
    return lastSession;
  });
}

/** Account subscriptions use caller-owned windows and do not apply news-topic ranking. */
export function collectXAccountPosts(
  value: typeof inputSchema.Type,
  options: CollectXAccountOptions
): Effect.Effect<XAccountPosts, unknown> {
  return Effect.gen(function* () {
    const ctx = yield* Effect.try({
      try: () => parseCollectionContext(value, options),
      catch: (cause) => (cause instanceof Error ? cause : new Error(String(cause)))
    });
    if (!ctx) {
      return { posts: [], audit: [] };
    }
    if (ctx.handles.length === 1 || !ctx.client.searchAccounts) {
      return yield* collectSequentially(ctx, options);
    }
    const budget = options.openBudget({
      ...ctx.budgetBase,
      search: () => Promise.reject(new Error("Multi-account X collection uses reserve/remember."))
    });
    const { resolved, reserved } = yield* reserveUncachedHandles(ctx, budget);
    const session = yield* collectReservedHandles(ctx, budget, reserved, resolved, options.now ?? (() => new Date()));
    const result: XAccountPosts = omitUndefined({ posts: [], audit: [], session });
    for (const handle of ctx.handles) {
      const entry = resolved.get(handle);
      if (entry) {
        result.posts.push(...entry.posts);
        result.audit.push(entry.audit);
      }
    }
    return result;
  });
}
