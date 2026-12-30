import { Option, Schema } from "effect";

import { NewsSearchError, type SearchPage, type SearchResult } from "../../acquisition/index.js";
import type { Item } from "../../acquisition/index.js";

import { number, text, toPlainObject } from "../shared/json-record.js";
import { itemFromDoubao } from "./mapper.js";

export class DoubaoSearchError extends NewsSearchError {
  constructor(code: string, message: string, options: { retryAfterMs?: number } = {}) {
    super(code, `Doubao search API error ${code}: ${message}`, options);
    this.name = "DoubaoSearchError";
  }
}

export type DoubaoAcquired = {
  page: SearchPage;
  items: Item[];
};

function parseDoubaoResult(
  value: unknown,
  fallbackRankPosition: number
): { result: SearchResult; item: Item } | undefined {
  const record = toPlainObject(value);
  const id = text(record.Id);
  const title = text(record.Title);
  const url = text(record.Url);
  if (!id || !title || !url) {
    return undefined;
  }
  const sortId = number(record.SortId);
  const rankPosition = sortId !== undefined && Number.isInteger(sortId) && sortId > 0 ? sortId : fallbackRankPosition;
  const result: SearchResult = {
    id,
    title,
    url,
    siteName: text(record.SiteName),
    snippet: text(record.Snippet),
    summary: text(record.Summary),
    publishTime: text(record.PublishTime),
    rankScore: number(record.RankScore),
    rankPosition,
    authInfoDescription: text(record.AuthInfoDes),
    authInfoLevel: number(record.AuthInfoLevel)
  };
  return { result, item: itemFromDoubao(result) };
}

const decodeUnknownArray = Schema.decodeUnknownOption(Schema.Array(Schema.Unknown));

export function parseDoubaoResponse(value: unknown, retryAfterMs?: number): DoubaoAcquired {
  const root = toPlainObject(value);
  const metadata = toPlainObject(root.ResponseMetadata);
  const error = toPlainObject(metadata.Error);
  if (Object.keys(error).length > 0) {
    const code = text(error.Code) ?? text(error.CodeN) ?? "unknown";
    const message = text(error.Message) ?? "unknown error";
    throw new DoubaoSearchError(code, message, { retryAfterMs });
  }

  const result = toPlainObject(root.Result);
  const webResults = decodeUnknownArray(result.WebResults);
  const parsed = Option.isSome(webResults)
    ? webResults.value.flatMap((item, index) => {
        const acquired = parseDoubaoResult(item, index + 1);
        return acquired ? [acquired] : [];
      })
    : [];
  return {
    page: {
      logId: text(result.LogId),
      resultCount: number(result.ResultCount) ?? parsed.length,
      timeCostMs: number(result.TimeCost),
      results: parsed.map(({ result: hit }) => hit)
    },
    items: parsed.map(({ item }) => item)
  };
}
