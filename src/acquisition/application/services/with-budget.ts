import { Deferred, Effect } from "effect";

import { isErr } from "../../../kernel/result.js";
import { parseCacheRequest } from "./cache-request.js";
import type { PresentCache, SearchBudget } from "../../domain/budget/aggregates/search-budget.js";
import { cacheKey, presentCachedPage, validateBudgetOptions } from "../../domain/budget/services/budget.js";
import type {
  BudgetLimits,
  BudgetState,
  CachedPage,
  CacheRequest,
  HashText,
  Reservation
} from "../../domain/budget/value-objects/budget.js";
import { NewsSearchError } from "../../domain/search/errors/search-error.js";
import type { SearchInput, SearchPage, SearchUsage } from "../../domain/search/value-objects/search-page.js";

type BudgetedSearchPage = SearchPage & { searchUsage: SearchUsage };

export type BudgetedSearch = {
  (input: SearchInput): Effect.Effect<BudgetedSearchPage, unknown>;
  cachedSearch: (input: SearchInput) => Effect.Effect<BudgetedSearchPage | undefined, NewsSearchError>;
  reserve: (input: SearchInput) => Effect.Effect<Reservation, NewsSearchError>;
  remember: (input: SearchInput, page: SearchPage, fetchedAt: string) => Effect.Effect<void, NewsSearchError>;
};

/** File and hash details stay outside this service. The driver closes over them. */
export type BudgetDriver = {
  stateFile: string;
  limits: BudgetLimits;
  provider: string;
  now: () => Date;
  hash: HashText;
  normalize: (provider: string) => string;
  isCacheable: (page: SearchPage) => boolean;
  decodePage: (page: SearchPage) => CachedPage;
  presentCache?: PresentCache;
  load: () => Effect.Effect<SearchBudget, NewsSearchError>;
  save: (state: BudgetState) => Effect.Effect<void, NewsSearchError>;
  withLock: <A, E>(effect: Effect.Effect<A, E>) => Effect.Effect<A, E | NewsSearchError>;
};

export function withBudget(search: (input: SearchInput) => Promise<SearchPage>, driver: BudgetDriver): BudgetedSearch {
  validateBudgetOptions({
    dailyLimit: driver.limits.dailyLimit,
    monthlyLimit: driver.limits.monthlyLimit,
    cacheTtlMs: driver.limits.cacheTtlMs,
    stateFile: driver.stateFile,
    timezoneOffset: driver.limits.timezoneOffset
  });
  const provider = driver.normalize(driver.provider);
  const present = driver.presentCache ?? presentCachedPage;
  // In-flight dedup keyed by cache request: one daemon execution per key, every
  // concurrent caller awaits the same Deferred, and the entry is dropped when
  // the attempt settles so the next call reserves again.
  const pending = new Map<string, Deferred.Deferred<BudgetedSearchPage, unknown>>();

  function inspect(request: CacheRequest, commit: boolean) {
    return driver.withLock(
      Effect.gen(function* () {
        const budget = yield* driver.load();
        const transition = yield* Effect.try({
          try: () => budget.reserve(request, driver.now(), commit, present),
          catch: (cause) =>
            cause instanceof NewsSearchError
              ? cause
              : new NewsSearchError("local_budget_state", cause instanceof Error ? cause.message : String(cause))
        });
        if (isErr(transition)) {
          return yield* Effect.fail(transition.error);
        }
        if (transition.value.events.some((event) => event._tag === "Reserved")) {
          yield* driver.save(transition.value.state.persisted);
        }
        return transition.value.value;
      })
    );
  }

  function rememberPage(request: CacheRequest, page: SearchPage, fetchedAt: string) {
    return Effect.gen(function* () {
      if (!driver.isCacheable(page)) {
        return;
      }
      const rawPage = yield* Effect.try({
        try: () => driver.decodePage(page),
        catch: (cause) =>
          cause instanceof NewsSearchError
            ? cause
            : new NewsSearchError("local_budget_state", cause instanceof Error ? cause.message : String(cause))
      });
      yield* driver.withLock(
        Effect.gen(function* () {
          const budget = yield* driver.load();
          const remembered = budget.remember(request, rawPage, fetchedAt, driver.hash, driver.isCacheable);
          if (isErr(remembered)) {
            return yield* Effect.fail(remembered.error);
          }
          if (remembered.value.events.some((event) => event._tag === "CacheStored")) {
            yield* driver.save(remembered.value.state.persisted);
          }
        })
      );
    });
  }

  function execute(input: SearchInput, request: CacheRequest) {
    return Effect.gen(function* () {
      const reservation = yield* inspect(request, true);
      if (reservation.cached) {
        return reservation.cached;
      }
      const page = yield* Effect.tryPromise({
        try: () => search(input),
        catch: (cause) => cause
      });
      const fetchedAt = driver.now().toISOString();
      yield* rememberPage(request, page, fetchedAt);
      return {
        ...page,
        searchUsage: {
          ...reservation.usage,
          source: "network" as const,
          fetchedAt
        }
      };
    });
  }

  const run = (input: SearchInput): Effect.Effect<BudgetedSearchPage, unknown> => {
    const request = parseCacheRequest(input, provider);
    const key = cacheKey(request, driver.hash);
    return Effect.gen(function* () {
      let deferred = pending.get(key);
      if (!deferred) {
        deferred = yield* Deferred.make<BudgetedSearchPage, unknown>();
        pending.set(key, deferred);
        const entry = deferred;
        yield* Effect.forkDetach(
          Effect.exit(execute(input, request)).pipe(
            Effect.flatMap((exit) => Deferred.done(entry, exit)),
            Effect.ignore,
            Effect.ensuring(Effect.sync(() => pending.delete(key)))
          )
        );
      }
      return yield* Deferred.await(deferred);
    });
  };

  return Object.assign(run, {
    cachedSearch: (input: SearchInput): Effect.Effect<BudgetedSearchPage | undefined, NewsSearchError> => {
      const request = parseCacheRequest(input, provider);
      return Effect.map(inspect(request, false), (value) => value.cached);
    },
    reserve: (input: SearchInput): Effect.Effect<Reservation, NewsSearchError> =>
      inspect(parseCacheRequest(input, provider), true),
    remember: (input: SearchInput, page: SearchPage, fetchedAt: string): Effect.Effect<void, NewsSearchError> =>
      rememberPage(parseCacheRequest(input, provider), page, fetchedAt)
  });
}
