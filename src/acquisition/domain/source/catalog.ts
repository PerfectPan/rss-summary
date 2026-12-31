export type FeedSubscription = {
  name: string;
  url: string;
  tags: string[];
};

export type WebPageSubscription = {
  type: "page";
  name: string;
  url: string;
  pathPrefixes: string[];
  tags: string[];
};

export type IndustrySource = FeedSubscription | WebPageSubscription;

export type FeedSubscriptionInput = {
  name?: string;
  url: string;
  tags?: string[];
};

export function isWebPageSource(source: IndustrySource): source is WebPageSubscription {
  // Only WebPageSubscription carries the `type` discriminator; the feed parser
  // whitelists its fields, so a feed record never grows a `type` at runtime.
  return "type" in source;
}

export type PublicationKind = "article" | "paper" | "release";

/**
 * Item classification for a listing page: tags only. An academic host without
 * those tags stays an article (feed entries apply the host rule; see the feed
 * service's mapper).
 */
export function listingPublicationType(tags: readonly string[]): PublicationKind {
  const normalized = new Set(tags.map((tag) => tag.toLowerCase()));
  if (normalized.has("papers") || normalized.has("academic")) {
    return "paper";
  }
  if (normalized.has("releases")) {
    return "release";
  }
  return "article";
}

type DecodedSourceRecord = {
  readonly hasType: boolean;
  readonly type?: string;
  readonly url?: string;
  readonly name?: string;
  readonly tags?: readonly string[] | "invalid";
  readonly pathPrefixes?: readonly string[] | "invalid";
};

export type DecodedSourceItem =
  | { readonly kind: "url"; readonly value: string }
  | { readonly kind: "record"; readonly value: DecodedSourceRecord }
  | { readonly kind: "invalid" };

function hostnameOf(value: string): string {
  try {
    return new URL(value).hostname.replace(/^www\./u, "");
  } catch {
    return value;
  }
}

function requireString(value: string | undefined, label: string): string {
  if (value === undefined || value.trim().length === 0) {
    throw new Error(`${label} is required.`);
  }
  return value.trim();
}

function ensureHttpUrl(value: string, label: string): void {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${label} must be a valid URL.`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`${label} must use http or https.`);
  }
}

function parseStringArray(value: readonly string[] | "invalid" | undefined, label: string, required = true): string[] {
  if (value === undefined && !required) {
    return [];
  }
  if (value === undefined || value === "invalid") {
    throw new Error(`${label} must be an array of strings.`);
  }
  return value.map((item) => item.trim()).filter(Boolean);
}

function optionalName(value: string | undefined, url: string): string {
  return value !== undefined && value.trim() ? value.trim() : hostnameOf(url);
}

function parseFeedSubscriptionRecord(record: DecodedSourceRecord): FeedSubscription {
  const url = requireString(record.url, "RSS feed url");
  ensureHttpUrl(url, "RSS feed url");
  return {
    name: optionalName(record.name, url),
    url,
    tags: parseStringArray(record.tags, "RSS feed tags", false)
  };
}

function normalizeFeedSubscription(input: FeedSubscriptionInput): FeedSubscription {
  const url = input.url.trim();
  if (!url) {
    throw new Error("RSS feed url is required.");
  }

  return {
    name: input.name?.trim() || hostnameOf(url),
    url,
    tags: [...new Set((input.tags ?? []).map((tag) => tag.trim()).filter(Boolean))]
  };
}

export function addFeedSubscription(
  feeds: readonly FeedSubscription[],
  input: FeedSubscriptionInput
): FeedSubscription[] {
  const next = normalizeFeedSubscription(input);
  if (feeds.some((feed) => feed.url === next.url)) {
    throw new Error(`RSS feed already exists: ${next.url}`);
  }
  return [...feeds, next];
}

export function removeFeedSubscription(feeds: readonly FeedSubscription[], url: string): FeedSubscription[] {
  const normalizedUrl = url.trim();
  const next = feeds.filter((feed) => feed.url !== normalizedUrl);
  if (next.length === feeds.length) {
    throw new Error(`RSS feed not found: ${normalizedUrl}`);
  }
  return next;
}

export function formatFeedSubscriptions(feeds: readonly FeedSubscription[]): string {
  return `${JSON.stringify(feeds, null, 2)}\n`;
}

/** The sources-file grammar both catalogs speak: a JSON array of URL strings or typed objects. */
function parseUrlShorthand(url: string): FeedSubscription {
  return { name: hostnameOf(url), url, tags: [] };
}

function parseSourceItems<T>(
  items: readonly DecodedSourceItem[],
  itemMessage: string,
  parseUrl: (url: string) => T,
  parseRecord: (record: DecodedSourceRecord) => T
): T[] {
  return items.map((item): T => {
    // The URL-string shorthand builds the shape both domains give their entries.
    if (item.kind === "url") {
      return parseUrl(item.value);
    }
    if (item.kind !== "record") {
      throw new Error(itemMessage);
    }
    return parseRecord(item.value);
  });
}

export const feedArrayErrorMessage = "RSS feed configuration must be a JSON array.";
export const industryArrayErrorMessage = "Industry source configuration must be a JSON array.";

export function parseFeedSubscriptionItems(items: readonly DecodedSourceItem[]): FeedSubscription[] {
  return parseSourceItems(items, "Each RSS feed must be a URL string or an object.", parseUrlShorthand, (record) => {
    if (record.hasType && record.type !== "rss") {
      throw new Error("Personal feed configuration only supports RSS or Atom sources.");
    }
    return parseFeedSubscriptionRecord(record);
  });
}

export function parseIndustrySourceItems(items: readonly DecodedSourceItem[]): IndustrySource[] {
  return parseSourceItems(
    items,
    "Each industry source must be a URL string or an object.",
    parseUrlShorthand,
    (record) => {
      if (!record.hasType || record.type === "rss") {
        return parseFeedSubscriptionRecord(record);
      }
      if (record.type !== "page") {
        throw new Error("Industry source type must be either 'rss' or 'page'.");
      }

      const url = requireString(record.url, "Web page source url");
      ensureHttpUrl(url, "Web page source url");
      const pathPrefixes = parseStringArray(record.pathPrefixes, "Web page source pathPrefixes");
      if (pathPrefixes.length === 0 || pathPrefixes.some((prefix) => !prefix.startsWith("/"))) {
        throw new Error("Web page source pathPrefixes must contain absolute path prefixes.");
      }

      return {
        type: "page",
        name: optionalName(record.name, url),
        url,
        pathPrefixes,
        tags: parseStringArray(record.tags, "Web page source tags", false)
      };
    }
  );
}
