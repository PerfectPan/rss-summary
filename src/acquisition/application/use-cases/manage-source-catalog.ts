import { Effect } from "effect";

import { addFeedSubscription, removeFeedSubscription } from "../../domain/source/index.js";
import type { FeedSubscription, FeedSubscriptionInput } from "../../domain/source/index.js";
import { SourceCatalogStore } from "../ports.js";

export const listCatalogFeeds = (path: string): Effect.Effect<FeedSubscription[], Error, SourceCatalogStore> =>
  Effect.gen(function* () {
    const store = yield* SourceCatalogStore;
    return yield* store.loadFeeds(path);
  });

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

function updateCatalog(
  path: string,
  mutate: (feeds: FeedSubscription[]) => FeedSubscription[]
): Effect.Effect<FeedSubscription[], Error, SourceCatalogStore> {
  return Effect.gen(function* () {
    const store = yield* SourceCatalogStore;
    const feeds = yield* store.loadFeeds(path);
    const next = yield* Effect.try({
      try: () => mutate(feeds),
      catch: asError
    });
    yield* store.saveFeeds(path, next);
    return next;
  });
}

export const addCatalogFeed = (
  path: string,
  input: FeedSubscriptionInput
): Effect.Effect<FeedSubscription[], Error, SourceCatalogStore> =>
  updateCatalog(path, (feeds) => addFeedSubscription(feeds, input));

export const removeCatalogFeed = (
  path: string,
  url: string
): Effect.Effect<FeedSubscription[], Error, SourceCatalogStore> =>
  updateCatalog(path, (feeds) => removeFeedSubscription(feeds, url));
