import { Option, Schema } from "effect";
import { XMLParser } from "fast-xml-parser";

import { decodeSchema } from "../shared/decode.js";
import { toPlainObject } from "../shared/json-record.js";

export type XmlRecord = Record<string, unknown>;

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  textNodeName: "#text",
  removeNSPrefix: true,
  trimValues: true
});

const xmlRootSchema = Schema.Record(Schema.String, Schema.Unknown);

function itemOf(value: unknown): XmlRecord {
  return toPlainObject(value);
}

/** XML nodes: missing → [], single → [node], list → list. An existing array is kept; every other value is wrapped. */
export function xmlChildren(value: unknown): unknown[] {
  if (value === undefined) {
    return [];
  }
  return Array.isArray(value) ? value : [value];
}

const decodeStringOrNumber = Schema.decodeUnknownOption(Schema.Union([Schema.String, Schema.Number]));

export function text(value: unknown): string | undefined {
  const direct = decodeStringOrNumber(value);
  if (Option.isSome(direct)) {
    return String(direct.value);
  }
  const nested = decodeStringOrNumber(toPlainObject(value)["#text"]);
  return Option.isSome(nested) ? String(nested.value) : undefined;
}

/** A parsed feed document: RSS channel items or Atom entries, never both. */
export function xmlFeed(xml: string): { channelItems: XmlRecord[]; atomEntries: XmlRecord[] } {
  const parsed: unknown = parser.parse(xml);
  const decoded = decodeSchema(xmlRootSchema, parsed);
  // A document the schema rejects still follows the historical soft cast.
  const root = decoded._tag === "Ok" ? decoded.value : toPlainObject(parsed);
  const rssChannel = toPlainObject(toPlainObject(root.rss).channel);
  if (Object.keys(rssChannel).length > 0) {
    return { channelItems: xmlChildren(rssChannel.item).map(itemOf), atomEntries: [] };
  }

  const atomFeed = toPlainObject(root.feed);
  if (Object.keys(atomFeed).length > 0) {
    return { channelItems: [], atomEntries: xmlChildren(atomFeed.entry).map(itemOf) };
  }

  return { channelItems: [], atomEntries: [] };
}
