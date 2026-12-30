import { Option, Schema } from "effect";
import { load } from "cheerio";

import { decodeSchema } from "../../shared/decode.js";
import { toPlainObject, toPlainObjectOrNull } from "../../shared/json-record.js";

export type HomeFeedLinkSnapshot = {
  text: string;
  href: string;
};

export type HomeFeedCardSnapshot = {
  id: string;
  card: Record<string, unknown> | null;
  text: string;
  links: HomeFeedLinkSnapshot[];
};

export type RawHomeFeedCardSnapshot = {
  id: string;
  hydroView?: string | undefined;
  text: string;
  links: HomeFeedLinkSnapshot[];
};

const githubHomeUrl = "https://github.com/";

const linkSchema = Schema.Struct({
  text: Schema.optional(Schema.Unknown),
  href: Schema.optional(Schema.Unknown)
});

const snapshotSchema = Schema.Struct({
  id: Schema.optional(Schema.Unknown),
  card: Schema.optional(Schema.NullOr(Schema.Unknown)),
  text: Schema.optional(Schema.Unknown),
  links: Schema.optional(Schema.Array(linkSchema))
});

function cleanText(text: string): string {
  return text.replace(/\s+/gu, " ").trim();
}

const hydroViewSchema = Schema.Struct({
  payload: Schema.optional(
    Schema.Struct({
      feed_card: Schema.optional(Schema.Record(Schema.String, Schema.Unknown))
    })
  )
});

function parseHydroFeedCard(value: string | undefined): Record<string, unknown> | null {
  if (!value) {
    return null;
  }
  try {
    const decoded = decodeSchema(hydroViewSchema, JSON.parse(value));
    return decoded._tag === "Ok" ? (decoded.value.payload?.feed_card ?? null) : null;
  } catch {
    return null;
  }
}

/** Resolve a scraped href against the Home origin; unparseable hrefs pass through. */
function absoluteGithubHref(href: string): string {
  try {
    return new URL(href, githubHomeUrl).href;
  } catch {
    return href;
  }
}

const decodeString = Schema.decodeUnknownOption(Schema.String);
const decodeUnknownArray = Schema.decodeUnknownOption(Schema.Array(Schema.Unknown));

function asString(value: unknown): string {
  return Option.getOrElse(decodeString(value), () => "");
}

/** A decoded snapshot, soft-casting anything the schema rejects. */
export function homeSnapshot(input: unknown): HomeFeedCardSnapshot {
  const decoded = decodeSchema(snapshotSchema, input);
  const raw = decoded._tag === "Ok" ? decoded.value : toPlainObject(input);
  const links = Option.getOrElse(decodeUnknownArray(raw.links), () => []);
  return {
    id: asString(raw.id),
    card: toPlainObjectOrNull(raw.card),
    text: asString(raw.text),
    links: links.map((link) => {
      const record = toPlainObject(link);
      return {
        text: asString(record.text),
        href: asString(record.href)
      };
    })
  };
}

export function decodeHomeFeedSnapshot(raw: RawHomeFeedCardSnapshot): HomeFeedCardSnapshot {
  return homeSnapshot({
    id: raw.id,
    card: parseHydroFeedCard(raw.hydroView),
    text: raw.text,
    links: raw.links
  });
}

export function extractHomeFeedSnapshotsFromHtml(html: string): HomeFeedCardSnapshot[] {
  const $ = load(html);
  return $("#conduit-feed-frame article.js-feed-item-component, article.js-feed-item-component")
    .toArray()
    .map((article) => {
      const element = $(article);
      const links = element
        .find("a[href]")
        .toArray()
        .map((link) => ({
          text: cleanText($(link).text()),
          href: absoluteGithubHref($(link).attr("href") ?? "")
        }));

      return homeSnapshot({
        id: element.attr("id") ?? "",
        card: parseHydroFeedCard(element.attr("data-hydro-view")),
        text: cleanText(element.text()),
        links
      });
    });
}

/** @internal */
export function hasGitHubHomeFeedMarkup(html: string): boolean {
  const $ = load(html);
  return $("feed-container").length > 0 && $("#conduit-feed-frame").length > 0;
}
