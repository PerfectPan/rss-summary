export type {
  ActivityCardDto,
  ActivitySource,
  ActivityType,
  Acquired,
  PullRequestDetails,
  RepositoryMetadata
} from "./domain/item/value-objects/item.js";
export type {
  CredibilityMethod,
  CredibilityTier,
  Item,
  ItemKind,
  ItemRouting,
  SignalType
} from "./domain/item/value-objects/item.js";
export { resolveNewsCredibility } from "./domain/item/services/news-credibility.js";
export { addFeedSubscription } from "./domain/source/services/catalog.js";
/** @internal */
export { parseFeedSubscriptions, parseIndustrySources } from "./domain/source/adapters/catalog.js";
export { listingPublicationType } from "./domain/source/services/catalog.js";
export type { FeedSubscription, IndustrySource, WebPageSubscription } from "./domain/source/services/catalog.js";
export {
  GitHubActivity,
  GitHubCatalog,
  RssFeed,
  SourceCatalogStore,
  WebPage,
  type GrokAccountsRequest,
  type PaginationOptions,
  type XAccountBatchOutcome,
  type XAccountBatchResult
} from "./application/ports.js";
export { collectIndustrySources, collectRssFeeds } from "./application/use-cases/collect-sources.js";
export { addCatalogFeed, listCatalogFeeds, removeCatalogFeed } from "./application/use-cases/manage-source-catalog.js";
export { decodeFeedsJson } from "./infra/models/feeds.js";
export { decodeIndustryJson } from "./infra/models/industry-feeds.js";
export { SourceCatalogStoreLive } from "./infra/repository/source-catalog-file.js";
export { SearchBudgetRepositoryLive } from "./infra/repository/search-budget-file.js";
export { isSearchFailure } from "./domain/search/adapters/search-failure.js";
export { NewsSearchError } from "./domain/search/errors/search-error.js";
export { editionRotation, selectQueryIds, shareSearchBudget } from "./domain/search/services/query-selection.js";
export type {
  MergedSearchSource,
  NativeSearchReceipt,
  NewsSearchInput,
  ProviderFallback,
  SearchFallback,
  SearchHitFields,
  SearchInput,
  SearchPage,
  SearchResult,
  SearchSourcePolicy,
  SearchUsage
} from "./domain/search/value-objects/search-page.js";
/** @internal */
export type { NewsSearchResult } from "./domain/search/value-objects/search-page.js";
export { instantSchema } from "./application/services/cache-request.js";
export { searchBudgetDefaults } from "./application/services/budget-defaults.js";
export { SearchBudgetRepository, SearchProvider } from "./application/ports.js";
export { retrySearchEffect } from "./application/services/with-retry.js";
/** @internal */
export { searchWithRetry } from "./application/services/with-retry.js";
/** @internal */
export { withBudget, type BudgetDriver } from "./application/services/with-budget.js";
/** @internal */
export { cacheablePage, presentCachedPage } from "./domain/budget/services/budget.js";
/** @internal */
export { SearchBudget } from "./domain/budget/aggregates/search-budget.js";
/** @internal */
export type { BudgetLimits, BudgetState, CachedPage } from "./domain/budget/value-objects/budget.js";
export {
  shouldFallbackOnSourceOutage,
  withFallback,
  type FallbackSearchProvider
} from "./application/services/with-fallback.js";
export { mergeSearches, type SearchSource } from "./application/services/merge-searches.js";
export { settleSearches, type SearchSettlement } from "./application/use-cases/search.js";
export { createBudgetedNewsSearch } from "./infra/factories/budgeted-search.js";
export {
  collectXAccountPosts,
  type CollectXAccountOptions,
  type XAccountPosts
} from "./application/use-cases/collect-x-posts.js";
