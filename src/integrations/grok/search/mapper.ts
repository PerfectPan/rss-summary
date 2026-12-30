import { Option, Schema } from "effect";

import {
  NewsSearchError,
  type Item,
  type SearchResult,
  type XAccountBatchOutcome,
  type XAccountBatchResult
} from "../../../acquisition/index.js";

import { isPlainObject } from "../../shared/json-record.js";
import { itemFromSearchResult } from "../../shared/search-item.js";
import type { AuditedSearchPage, GrokSearchAudit } from "../audit.js";
import {
  accountEntrySchema,
  accountHandleSchema,
  accountsResponseSchema,
  isNativeCall,
  isNativeUpdate,
  postSchema,
  responseSchema,
  trackNativeSearchEvent
} from "./dto.js";

export type GrokAcquired = {
  page: AuditedSearchPage;
  items: Item[];
};

const badge = "Grok 原生 X 搜索，内容经模型整理；未独立核验作者或原文";

function itemFromGrok(result: SearchResult): Item {
  return itemFromSearchResult(result, {
    kind: "post",
    excerpt: result.summary,
    publishedAt: { value: result.publishTime ?? "", precision: "instant" },
    provenance: { origin: result.url, note: badge },
    credibility: { tier: "unrated" }
  });
}

const decodeNonNegativeFinite = Schema.decodeUnknownOption(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)));
const decodeString = Schema.decodeUnknownOption(Schema.String);

function nonNegativeNumber(value: unknown): number | undefined {
  return Option.getOrUndefined(decodeNonNegativeFinite(value));
}

const ALLOWED_X_HOSTS = ["x.com", "twitter.com", "www.x.com", "www.twitter.com"];

function authorMatchesHandle(author: string, handle: string): boolean {
  const trimmed = author.trim();
  if (!trimmed) {
    return false;
  }
  const mentions = [...trimmed.matchAll(/(?:^|[\s([（【])@([a-zA-Z0-9_]{1,15})(?=$|[\s)\]）】,:;，。])/gu)].map(
    (match) => match[1]!.toLowerCase()
  );
  if (mentions.length === 0) {
    return true;
  }
  const expected = handle.toLowerCase();
  return mentions.every((mention) => mention === expected);
}

function collectGrokStreamState(stream: string): {
  calls: Set<string>;
  nativeTools: Set<string>;
  finalText: string;
  end: Record<string, unknown>;
} {
  const calls = new Set<string>();
  const nativeTools = new Set<string>();
  let finalText = "";
  let end: Record<string, unknown> | undefined;
  for (const line of stream.split(/\r?\n/u).filter((entry) => entry.trim())) {
    const event: unknown = JSON.parse(line);
    if (!isPlainObject(event)) {
      throw new Error("Invalid event");
    }
    if (end) {
      throw new Error("Events after completion");
    }
    const nativeCall = isNativeCall(event);
    const receipt = trackNativeSearchEvent(event, calls);
    if (receipt !== undefined) {
      nativeTools.add(receipt);
    }
    if (nativeCall || isNativeUpdate(event, calls)) {
      finalText = "";
    }
    const textData = event.type === "text" ? decodeString(event.data) : Option.none();
    if (Option.isSome(textData)) {
      finalText += textData.value;
    }
    if (event.type === "end") {
      end = event;
    }
  }
  if (!end || end.stopReason !== "end_turn" || !nativeTools.size) {
    throw new Error("Missing native search receipt or completion");
  }
  return { calls, nativeTools, finalText, end };
}

function parsePostLink(rawUrl: string): { handle: string; id: string } {
  const url = new URL(rawUrl);
  const match = /^\/([a-zA-Z0-9_]{1,15})\/status\/(\d{15,20})\/?$/u.exec(url.pathname);
  if (
    url.protocol !== "https:" ||
    !ALLOWED_X_HOSTS.includes(url.hostname) ||
    url.username ||
    url.password ||
    url.port ||
    !match
  ) {
    throw new Error("Invalid post link");
  }
  return { handle: match[1]!, id: match[2]! };
}

function parseGrokPost(
  candidate: unknown,
  since: number,
  until: number,
  allowedHandle: string | undefined,
  ids: Set<string>,
  rankPosition: number
): SearchResult {
  const post = Schema.decodeUnknownSync(postSchema)(candidate);
  const { handle, id } = parsePostLink(post.url);
  if (
    !authorMatchesHandle(post.author, handle) ||
    (allowedHandle && handle.toLowerCase() !== allowedHandle.toLowerCase()) ||
    ids.has(id)
  ) {
    throw new Error("Mismatched author or duplicate");
  }
  const instant = Number((BigInt(id) >> 22n) + 1288834974657n);
  const claimed = Date.parse(post.publishedAt);
  if (
    !/(?:Z|[+-]\d{2}:\d{2})$/u.test(post.publishedAt) ||
    !Number.isFinite(claimed) ||
    Math.abs(claimed - instant) > 60_000 ||
    instant < since ||
    instant >= until
  ) {
    throw new Error("Invalid publication time");
  }
  return {
    id,
    title: post.title,
    summary: post.summary,
    url: `https://x.com/${handle.toLowerCase()}/status/${id}`,
    siteName: `@${handle} · X（Grok 整理）`,
    publishTime: new Date(instant).toISOString(),
    rankPosition,
    authInfoLevel: 4,
    authInfoDescription: badge
  };
}

function buildGrokAudit(
  calls: Set<string>,
  nativeTools: Set<string>,
  end: Record<string, unknown>,
  rejectedResults: number
): GrokSearchAudit {
  let usage: Record<string, unknown> = {};
  if (isPlainObject(end.usage)) {
    usage = end.usage;
  }
  return {
    nativeTools: [...nativeTools],
    nativeCallCount: calls.size,
    rejectedResults,
    costUsd: nonNegativeNumber(end.total_cost_usd),
    totalTokens: nonNegativeNumber(usage.total_tokens),
    inputTokens: nonNegativeNumber(usage.input_tokens),
    cachedInputTokens: nonNegativeNumber(usage.cache_read_input_tokens),
    outputTokens: nonNegativeNumber(usage.output_tokens)
  };
}

function parseJsonResponseText(finalText: string): unknown {
  const json = finalText.trim().replace(/^```(?:json)?\s*\n([\s\S]*?)\n```$/u, "$1");
  return JSON.parse(json);
}

function collectAccountPosts(
  posts: readonly unknown[],
  count: number,
  since: number,
  until: number,
  allowedHandle?: string
): { results: SearchResult[]; acceptedCount: number; rejectedResults: number } {
  const ids = new Set<string>();
  const results: SearchResult[] = [];
  let rejectedResults = 0;
  for (const candidate of posts) {
    try {
      const result = parseGrokPost(candidate, since, until, allowedHandle, ids, results.length + 1);
      ids.add(result.id);
      results.push(result);
    } catch {
      rejectedResults += 1;
    }
  }
  return { results: results.slice(0, count), acceptedCount: results.length, rejectedResults };
}

function rethrowInvalidGrokResponse(cause: unknown): never {
  if (cause instanceof NewsSearchError) {
    throw cause;
  }
  throw new NewsSearchError(
    "grok_invalid_response",
    "Grok response lacks a completed native X search receipt, valid completion or structured results."
  );
}

export function parseGrokStream(
  stream: string,
  count: number,
  since: number,
  until: number,
  allowedHandle?: string
): GrokAcquired {
  try {
    const { calls, nativeTools, finalText, end } = collectGrokStreamState(stream);
    const response = Schema.decodeUnknownSync(responseSchema)(parseJsonResponseText(finalText));
    const { results, acceptedCount, rejectedResults } = collectAccountPosts(
      response.posts,
      count,
      since,
      until,
      allowedHandle
    );
    const page: AuditedSearchPage = {
      provider: "grok",
      resultCount: acceptedCount,
      results,
      grok: buildGrokAudit(calls, nativeTools, end, rejectedResults)
    };
    return { page, items: page.results.map(itemFromGrok) };
  } catch (cause) {
    rethrowInvalidGrokResponse(cause);
  }
}

export function parseGrokAccountsStream(
  stream: string,
  handles: readonly string[],
  count: number,
  since: number,
  until: number
): XAccountBatchResult {
  try {
    const { calls, nativeTools, finalText, end } = collectGrokStreamState(stream);
    const response = Schema.decodeUnknownSync(accountsResponseSchema)(parseJsonResponseText(finalText));
    const requested = [...new Set(handles.map((handle) => handle.replace(/^@/u, "").toLowerCase()))];
    const requestedSet = new Set(requested);
    const entriesByHandle = new Map<string, unknown>();
    for (const rawEntry of response.accounts) {
      const decoded = Schema.decodeUnknownOption(accountHandleSchema)(rawEntry);
      if (Option.isNone(decoded)) {
        continue;
      }
      const normalized = decoded.value.handle.replace(/^@/u, "").toLowerCase();
      if (requestedSet.has(normalized) && !entriesByHandle.has(normalized)) {
        entriesByHandle.set(normalized, rawEntry);
      }
    }
    const baseTools = [...nativeTools];
    let totalRejected = 0;
    const accounts: XAccountBatchOutcome[] = requested.map((handle) => {
      const rawEntry = entriesByHandle.get(handle);
      if (rawEntry === undefined) {
        return {
          handle,
          status: "failed",
          error: new NewsSearchError("grok_account_missing", `Grok response omitted account @${handle}.`, {
            grok: { nativeTools: [...baseTools], rejectedResults: 0 }
          })
        };
      }
      let entry: typeof accountEntrySchema.Type;
      try {
        entry = Schema.decodeUnknownSync(accountEntrySchema)(rawEntry);
      } catch {
        return {
          handle,
          status: "failed",
          error: new NewsSearchError("grok_account_invalid", `Grok response entry for @${handle} was malformed.`, {
            grok: { nativeTools: [...baseTools], rejectedResults: 0 }
          })
        };
      }
      if (entry.status === "failed") {
        return {
          handle,
          status: "failed",
          error: new NewsSearchError(
            "grok_account_failed",
            entry.error?.trim() || `Grok reported a search failure for @${handle}.`,
            { grok: { nativeTools: [...baseTools], rejectedResults: 0 } }
          )
        };
      }
      if (!entry.posts) {
        return {
          handle,
          status: "failed",
          error: new NewsSearchError("grok_account_invalid", `Grok response entry for @${handle} omitted posts.`, {
            grok: { nativeTools: [...baseTools], rejectedResults: 0 }
          })
        };
      }
      const { results, acceptedCount, rejectedResults } = collectAccountPosts(entry.posts, count, since, until, handle);
      totalRejected += rejectedResults;
      const page: AuditedSearchPage = {
        provider: "grok",
        resultCount: acceptedCount,
        results,
        grok: {
          nativeTools: [...baseTools],
          rejectedResults
        }
      };
      return { handle, status: "ok", page };
    });
    return {
      accounts,
      session: buildGrokAudit(calls, nativeTools, end, totalRejected)
    };
  } catch (cause) {
    rethrowInvalidGrokResponse(cause);
  }
}
