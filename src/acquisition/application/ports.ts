import { Context, Effect } from "effect";

import type { SearchBudget } from "../domain/budget/aggregates/search-budget.js";
import type { BudgetLimits, BudgetState } from "../domain/budget/value-objects/budget.js";
import type { Acquired, PullRequestDetails, RepositoryMetadata } from "../domain/item/value-objects/item.js";
import type { NewsSearchError } from "../domain/search/errors/search-error.js";
import type { NativeSearchReceipt, SearchInput, SearchPage } from "../domain/search/value-objects/search-page.js";
import type { FeedSubscription, WebPageSubscription } from "../domain/source/services/catalog.js";

export type PaginationOptions = {
  perPage: number;
  pages: number;
};

export class RssFeed extends Context.Service<
  RssFeed,
  {
    readonly getFeedEvents: (feed: FeedSubscription) => Effect.Effect<Acquired[], Error>;
  }
>()("rss-summary/acquisition/RssFeed/v1") {}

export class WebPage extends Context.Service<
  WebPage,
  {
    readonly getEvents: (source: WebPageSubscription) => Effect.Effect<Acquired[], Error>;
  }
>()("rss-summary/acquisition/WebPage/v1") {}

/** Home and received-events are the two implementations behind this port. */
export class GitHubActivity extends Context.Service<
  GitHubActivity,
  {
    readonly getHomeEvents: () => Effect.Effect<Acquired[], Error>;
    readonly getReceivedEvents: (username: string, pagination: PaginationOptions) => Effect.Effect<Acquired[], Error>;
  }
>()("rss-summary/acquisition/GitHubActivity/v1") {}

export class GitHubCatalog extends Context.Service<
  GitHubCatalog,
  {
    readonly getRepository: (fullName: string) => Effect.Effect<RepositoryMetadata, Error>;
    readonly getPullRequest: (fullName: string, number: number) => Effect.Effect<PullRequestDetails, Error>;
    readonly getFollowing: (pagination?: PaginationOptions) => Effect.Effect<ReadonlySet<string>, Error>;
  }
>()("rss-summary/acquisition/GitHubCatalog/v1") {}

export class SourceCatalogStore extends Context.Service<
  SourceCatalogStore,
  {
    readonly loadFeeds: (path: string) => Effect.Effect<FeedSubscription[], Error>;
    readonly saveFeeds: (path: string, feeds: readonly FeedSubscription[]) => Effect.Effect<void, Error>;
  }
>()("rss-summary/acquisition/SourceCatalogStore/v1") {}

/** The only search plugin. Providers differ by their layer, not by a class hierarchy. */
export class SearchProvider extends Context.Service<
  SearchProvider,
  {
    readonly search: (input: SearchInput) => Effect.Effect<SearchPage, Error>;
  }
>()("rss-summary/acquisition/SearchProvider/v1") {}

export class SearchBudgetRepository extends Context.Service<
  SearchBudgetRepository,
  {
    readonly load: (path: string, limits: BudgetLimits) => Effect.Effect<SearchBudget, NewsSearchError>;
    readonly save: (path: string, state: BudgetState) => Effect.Effect<void, NewsSearchError>;
    readonly withLock: <A, E>(path: string, effect: Effect.Effect<A, E>) => Effect.Effect<A, E | NewsSearchError>;
  }
>()("rss-summary/acquisition/SearchBudgetRepository/v1") {}

/** One native X search: a bounded instruction plus the transport overrides. */
export type GrokProcessRequest = {
  instruction: string;
  count: number;
  since: string;
  until: string;
  handle?: string;
  executable?: string;
  model?: string;
  timeoutMs?: number;
};

/** Sequential multi-account native X collection in one CLI session. */
export type GrokAccountsRequest = {
  handles: readonly string[];
  instruction: string;
  count: number;
  since: string;
  until: string;
  executable?: string;
  model?: string;
  timeoutMs?: number;
};

export type XAccountBatchOutcome =
  | { readonly handle: string; readonly status: "ok"; readonly page: SearchPage }
  | { readonly handle: string; readonly status: "failed"; readonly error: NewsSearchError };

export type XAccountBatchResult = {
  readonly accounts: readonly XAccountBatchOutcome[];
  readonly session?: NativeSearchReceipt;
};

/** @internal */
export class GrokProcess extends Context.Service<
  GrokProcess,
  {
    readonly run: (request: GrokProcessRequest) => Effect.Effect<SearchPage, Error>;
  }
>()("rss-summary/acquisition/GrokProcess/v1") {}
