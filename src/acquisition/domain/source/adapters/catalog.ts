import { Result, Schema } from "effect";

import {
  feedArrayErrorMessage,
  industryArrayErrorMessage,
  parseFeedSubscriptionItems,
  parseIndustrySourceItems,
  type DecodedSourceItem
} from "../services/catalog.js";
import type { FeedSubscription, IndustrySource } from "../value-objects/subscription.js";

const rawArraySchema = Schema.Array(Schema.Unknown);
const rawRecordSchema = Schema.Struct({
  type: Schema.optionalKey(Schema.Unknown),
  url: Schema.optionalKey(Schema.Unknown),
  name: Schema.optionalKey(Schema.Unknown),
  tags: Schema.optionalKey(Schema.Unknown),
  pathPrefixes: Schema.optionalKey(Schema.Unknown)
});
const stringArraySchema = Schema.Array(Schema.String);

function decodeOptionalString(value: unknown): string | undefined {
  return Result.getOrUndefined(Schema.decodeUnknownResult(Schema.String)(value));
}

function decodeOptionalStringArray(value: unknown): readonly string[] | "invalid" | undefined {
  if (value === undefined) {
    return undefined;
  }
  return Result.getOrElse(Schema.decodeUnknownResult(stringArraySchema)(value), () => "invalid" as const);
}

function decodeSourceItem(item: unknown): DecodedSourceItem {
  const url = Schema.decodeUnknownResult(Schema.String)(item);
  if (Result.isSuccess(url)) {
    return { kind: "url", value: url.success };
  }
  const record = Schema.decodeUnknownResult(rawRecordSchema)(item);
  if (Result.isFailure(record)) {
    return { kind: "invalid" };
  }
  const fields = record.success;
  return {
    kind: "record",
    value: {
      hasType: fields.type !== undefined,
      type: decodeOptionalString(fields.type),
      url: decodeOptionalString(fields.url),
      name: decodeOptionalString(fields.name),
      tags: decodeOptionalStringArray(fields.tags),
      pathPrefixes: decodeOptionalStringArray(fields.pathPrefixes)
    }
  };
}

function decodeSourceList(value: string, arrayMessage: string): DecodedSourceItem[] {
  const parsed: unknown = JSON.parse(value);
  const decoded = Schema.decodeUnknownResult(rawArraySchema)(parsed);
  if (Result.isFailure(decoded)) {
    throw new Error(arrayMessage);
  }
  return decoded.success.map(decodeSourceItem);
}

export function parseFeedSubscriptions(value: string): FeedSubscription[] {
  return parseFeedSubscriptionItems(decodeSourceList(value, feedArrayErrorMessage));
}

export function parseIndustrySources(value: string): IndustrySource[] {
  return parseIndustrySourceItems(decodeSourceList(value, industryArrayErrorMessage));
}
