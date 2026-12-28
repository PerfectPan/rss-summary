import type { FeedSubscription, FeedSubscriptionInput, IndustrySource } from "../index.js";

function hostnameOf(value: string): string {
  try {
    return new URL(value).hostname.replace(/^www\./u, "");
  } catch {
    return value;
  }
}

function requireString(value: unknown, label: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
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

function parseStringArray(value: unknown, label: string, required = true): string[] {
  if (value === undefined && !required) {
    return [];
  }
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    throw new Error(`${label} must be an array of strings.`);
  }
  return value.map((item) => item.trim()).filter(Boolean);
}

function optionalName(value: unknown, url: string): string {
  return typeof value === "string" && value.trim() ? value.trim() : hostnameOf(url);
}

function parseFeedSubscriptionRecord(record: object): FeedSubscription {
  const url = requireString("url" in record ? record.url : undefined, "RSS feed url");
  ensureHttpUrl(url, "RSS feed url");
  return {
    name: optionalName("name" in record ? record.name : undefined, url),
    url,
    tags: parseStringArray("tags" in record ? record.tags : undefined, "RSS feed tags", false)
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

function parseSourceList<T>(
  value: string,
  messages: { array: string; item: string },
  parseUrl: (url: string) => T,
  parseRecord: (record: object) => T
): T[] {
  const parsed: unknown = JSON.parse(value);
  if (!Array.isArray(parsed)) {
    throw new Error(messages.array);
  }

  return parsed.map((item: unknown): T => {
    // The URL-string shorthand builds the shape both domains give their entries.
    if (typeof item === "string") {
      return parseUrl(item);
    }
    if (item === null || typeof item !== "object") {
      throw new Error(messages.item);
    }
    return parseRecord(item);
  });
}

export function parseFeedSubscriptions(value: string): FeedSubscription[] {
  return parseSourceList(
    value,
    { array: "RSS feed configuration must be a JSON array.", item: "Each RSS feed must be a URL string or an object." },
    parseUrlShorthand,
    (record) => {
      const type = "type" in record ? record.type : undefined;
      if (type !== undefined && type !== "rss") {
        throw new Error("Personal feed configuration only supports RSS or Atom sources.");
      }
      return parseFeedSubscriptionRecord(record);
    }
  );
}

export function parseIndustrySources(value: string): IndustrySource[] {
  return parseSourceList(
    value,
    {
      array: "Industry source configuration must be a JSON array.",
      item: "Each industry source must be a URL string or an object."
    },
    parseUrlShorthand,
    (record) => {
      const type = "type" in record ? record.type : undefined;
      if (type === undefined || type === "rss") {
        return parseFeedSubscriptionRecord(record);
      }
      if (type !== "page") {
        throw new Error("Industry source type must be either 'rss' or 'page'.");
      }

      const url = requireString("url" in record ? record.url : undefined, "Web page source url");
      ensureHttpUrl(url, "Web page source url");
      const pathPrefixes = parseStringArray(
        "pathPrefixes" in record ? record.pathPrefixes : undefined,
        "Web page source pathPrefixes"
      );
      if (pathPrefixes.length === 0 || pathPrefixes.some((prefix) => !prefix.startsWith("/"))) {
        throw new Error("Web page source pathPrefixes must contain absolute path prefixes.");
      }

      return {
        type: "page",
        name: optionalName("name" in record ? record.name : undefined, url),
        url,
        pathPrefixes,
        tags: parseStringArray("tags" in record ? record.tags : undefined, "Web page source tags", false)
      };
    }
  );
}
