import { Effect, Layer } from "effect";
import { HttpClient } from "effect/http";

import { RssFeed, type ActivityCardDto, type FeedSubscription } from "../../acquisition/index.js";

import { acquireActivityCard } from "../shared/scoring-trace.js";
import { asError, provideHttp, timeoutFetch } from "../shared/http.js";
import { parseFeedXml } from "./mapper.js";

/** @internal */
export const rssHeaders = {
  accept: "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8",
  "user-agent": "rss-summary/0.1"
} as const;

export type RssFeedOptions = {
  fetch?: typeof fetch;
  timeoutMs?: number;
};

/** @internal */
export function readFeedEvents(
  feed: FeedSubscription,
  options: RssFeedOptions = {}
): Effect.Effect<ActivityCardDto[], Error> {
  const timeoutMs = options.timeoutMs ?? 12_000;
  const fetchImpl = timeoutFetch(options.fetch ?? fetch, timeoutMs);
  return Effect.gen(function* () {
    const http = yield* HttpClient.HttpClient;
    const response = yield* http.get(feed.url, { headers: rssHeaders }).pipe(Effect.mapError(asError));
    if (response.status < 200 || response.status >= 300) {
      return yield* Effect.fail(new Error(`RSS feed ${feed.name} returned ${response.status}`));
    }
    const xml = yield* response.text.pipe(Effect.mapError(asError));
    return parseFeedXml(xml, feed, new Date());
  }).pipe((effect) => provideHttp(effect, fetchImpl));
}

export const RssFeedLive = (options: RssFeedOptions = {}): Layer.Layer<RssFeed> =>
  Layer.succeed(RssFeed, {
    getFeedEvents: (feed) => Effect.map(readFeedEvents(feed, options), (cards) => cards.map(acquireActivityCard))
  });
