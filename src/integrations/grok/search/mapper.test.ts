import { expect, it } from "vite-plus/test";

import { isNativeCall, isNativeReceipt } from "./dto.js";
import { parseGrokAccountsStream, parseGrokStream } from "./mapper.js";

const publishedAt = "2026-08-16T04:00:00.000Z";
const postId = ((BigInt(Date.parse(publishedAt)) - 1288834974657n) << 22n).toString();
const since = Date.parse("2026-08-15T16:00:00.000Z");
const until = Date.parse("2026-08-16T16:00:00.000Z");

function stream(posts: unknown[]): string {
  return [
    { type: "tool_call", toolCallId: "native", rawInput: { variant: "XSearch", backend: true } },
    {
      type: "tool_call_update",
      toolCallId: "native",
      status: "completed",
      rawOutput: { name: "x_keyword_search" }
    },
    { type: "text", data: JSON.stringify({ posts }) },
    { type: "end", stopReason: "end_turn" }
  ]
    .map((event) => JSON.stringify(event))
    .join("\n");
}

it("accepts a native call receipt and rejects a plain object", () => {
  const call = {
    type: "tool_call",
    toolCallId: "native",
    rawInput: { variant: "XSearch", backend: true }
  };
  expect(isNativeCall(call)).toBe(true);
  expect(isNativeCall({})).toBe(false);
  const calls = new Set(["native"]);
  expect(
    isNativeReceipt(
      {
        type: "tool_call_update",
        toolCallId: "native",
        status: "completed",
        rawOutput: { name: "x_keyword_search" }
      },
      calls
    )
  ).toBe(true);
  expect(isNativeReceipt({ type: "tool_call_update", toolCallId: "other" }, calls)).toBe(false);
});

it("parses a completed native stream into an unrated post and leaves elapsed time unset", () => {
  const acquired = parseGrokStream(
    stream([
      {
        url: `https://x.com/OpenAI/status/${postId}`,
        author: "OpenAI",
        title: "发布",
        summary: "模型发布。",
        publishedAt
      }
    ]),
    1,
    since,
    until
  );
  expect(acquired.page.provider).toBe("grok");
  expect(acquired.page.grok?.elapsedMs).toBeUndefined();
  expect(acquired.page.results[0]).toMatchObject({
    id: postId,
    url: `https://x.com/openai/status/${postId}`,
    authInfoLevel: 4,
    siteName: "@OpenAI · X（Grok 整理）"
  });
  expect(acquired.items[0]).toMatchObject({
    kind: "post",
    credibility: { tier: "unrated" },
    provenance: { note: "Grok 原生 X 搜索，内容经模型整理；未独立核验作者或原文" }
  });
});

it("rejects a stream that has no native receipt", () => {
  expect(() => parseGrokStream("{}", 1, since, until)).toThrow(
    "Grok response lacks a completed native X search receipt, valid completion or structured results."
  );
});

it("accepts display names and matching @handles while rejecting empty authors and conflicting @handles", () => {
  const accepted = [
    {
      url: `https://x.com/ClaudeDevs/status/${postId}`,
      author: "Claude Developers",
      title: "发布",
      summary: "内容。",
      publishedAt
    },
    {
      url: `https://x.com/thsottiaux/status/${(BigInt(postId) + 1n).toString()}`,
      author: "Thariq",
      title: "发布",
      summary: "内容。",
      publishedAt
    },
    {
      url: `https://x.com/bcherny/status/${(BigInt(postId) + 2n).toString()}`,
      author: "Boris Cherny (@bcherny)",
      title: "发布",
      summary: "内容。",
      publishedAt
    },
    {
      url: `https://x.com/OpenAI/status/${(BigInt(postId) + 3n).toString()}`,
      author: "@openai",
      title: "发布",
      summary: "内容。",
      publishedAt
    }
  ];
  const rejected = [
    {
      url: `https://x.com/OpenAI/status/${(BigInt(postId) + 4n).toString()}`,
      author: "",
      title: "空作者",
      summary: "内容。",
      publishedAt
    },
    {
      url: `https://x.com/OpenAI/status/${(BigInt(postId) + 5n).toString()}`,
      author: "   ",
      title: "空白作者",
      summary: "内容。",
      publishedAt
    },
    {
      url: `https://x.com/OpenAI/status/${(BigInt(postId) + 6n).toString()}`,
      author: "@other",
      title: "冲突 handle",
      summary: "内容。",
      publishedAt
    },
    {
      url: `https://x.com/OpenAI/status/${(BigInt(postId) + 7n).toString()}`,
      author: "Other (@other)",
      title: "括号冲突 handle",
      summary: "内容。",
      publishedAt
    },
    {
      url: `https://x.com/OpenAI/status/${(BigInt(postId) + 8n).toString()}`,
      author: "OpenAI (@OpenAI) (@other)",
      title: "多 handle 冲突",
      summary: "内容。",
      publishedAt
    }
  ];
  const acquired = parseGrokStream(stream([...accepted, ...rejected]), 10, since, until);
  expect(acquired.page.results.map(({ url }) => url)).toEqual([
    `https://x.com/claudedevs/status/${postId}`,
    `https://x.com/thsottiaux/status/${(BigInt(postId) + 1n).toString()}`,
    `https://x.com/bcherny/status/${(BigInt(postId) + 2n).toString()}`,
    `https://x.com/openai/status/${(BigInt(postId) + 3n).toString()}`
  ]);
  expect(acquired.page.grok?.rejectedResults).toBe(rejected.length);
});

it("still enforces allowedHandle strictly against the URL handle even when author is a display name", () => {
  const acquired = parseGrokStream(
    stream([
      {
        url: `https://x.com/other/status/${postId}`,
        author: "Claude Developers",
        title: "冒充昵称",
        summary: "内容。",
        publishedAt
      },
      {
        url: `https://x.com/ClaudeDevs/status/${(BigInt(postId) + 1n).toString()}`,
        author: "Claude Developers",
        title: "真实账号",
        summary: "内容。",
        publishedAt
      }
    ]),
    10,
    since,
    until,
    "ClaudeDevs"
  );
  expect(acquired.page.results.map(({ url }) => url)).toEqual([
    `https://x.com/claudedevs/status/${(BigInt(postId) + 1n).toString()}`
  ]);
  expect(acquired.page.grok?.rejectedResults).toBe(1);
});

it("parses multi-account session output independently per handle and isolates failures", () => {
  const secondId = (BigInt(postId) + 1n).toString();
  const thirdId = (BigInt(postId) + 2n).toString();
  const payload = {
    accounts: [
      {
        handle: "@ClaudeDevs",
        status: "ok",
        posts: [
          {
            url: `https://x.com/ClaudeDevs/status/${postId}`,
            author: "@ClaudeDevs",
            title: "Claude 更新",
            summary: "Claude 发布了新能力。",
            publishedAt
          },
          {
            url: `https://x.com/OpenAIDevs/status/${secondId}`,
            author: "@OpenAIDevs",
            title: "串号帖子",
            summary: "不属于 ClaudeDevs。",
            publishedAt
          }
        ]
      },
      {
        handle: "openaidevs",
        status: "failed",
        error: "upstream timeout",
        posts: []
      },
      {
        handle: "mitchellh",
        status: "ok",
        posts: [
          {
            url: `https://x.com/mitchellh/status/${thirdId}`,
            author: "Mitchell Hashimoto",
            title: "Ghostty 动态",
            summary: "分享新进展。",
            publishedAt
          }
        ]
      },
      {
        handle: "brokenhandle",
        status: "ok"
      }
    ]
  };
  const multiStream = [
    { type: "tool_call", toolCallId: "c1", rawInput: { variant: "XSearch", backend: true } },
    { type: "tool_call_update", toolCallId: "c1", status: "completed", rawOutput: { name: "x_keyword_search" } },
    { type: "tool_call", toolCallId: "c2", rawInput: { variant: "XSearch", backend: true } },
    { type: "tool_call_update", toolCallId: "c2", status: "completed", rawOutput: { name: "x_keyword_search" } },
    { type: "text", data: JSON.stringify(payload) },
    {
      type: "end",
      stopReason: "end_turn",
      usage: { total_tokens: 500, input_tokens: 200, cache_read_input_tokens: 250, output_tokens: 50 },
      total_cost_usd: 0.012
    }
  ]
    .map((event) => JSON.stringify(event))
    .join("\n");

  const batch = parseGrokAccountsStream(
    multiStream,
    ["ClaudeDevs", "OpenAIDevs", "missinghandle", "brokenhandle", "mitchellh"],
    10,
    since,
    until
  );
  expect(batch.session).toMatchObject({
    nativeTools: ["x_keyword_search"],
    nativeCallCount: 2,
    rejectedResults: 1,
    costUsd: 0.012,
    totalTokens: 500
  });
  expect(batch.accounts.map(({ handle, status }) => [handle, status])).toEqual([
    ["claudedevs", "ok"],
    ["openaidevs", "failed"],
    ["missinghandle", "failed"],
    ["brokenhandle", "failed"],
    ["mitchellh", "ok"]
  ]);
  const claude = batch.accounts[0];
  expect(claude?.status).toBe("ok");
  if (claude?.status === "ok") {
    expect(claude.page.results.map(({ url }) => url)).toEqual([`https://x.com/claudedevs/status/${postId}`]);
    expect(claude.page.resultCount).toBe(1);
  }
  const openai = batch.accounts[1];
  expect(openai?.status === "failed" && openai.error.code).toBe("grok_account_failed");
  const missing = batch.accounts[2];
  expect(missing?.status === "failed" && missing.error.code).toBe("grok_account_missing");
  const broken = batch.accounts[3];
  expect(broken?.status === "failed" && broken.error.code).toBe("grok_account_invalid");
  const mitchell = batch.accounts[4];
  expect(mitchell?.status).toBe("ok");
  if (mitchell?.status === "ok") {
    expect(mitchell.page.results.map(({ url }) => url)).toEqual([`https://x.com/mitchellh/status/${thirdId}`]);
  }
});

it("resets transitional text on a failed trailing tool_call_update so earlier accounts stay intact", () => {
  const multiStream = [
    { type: "text", data: "Searching @ClaudeDevs..." },
    { type: "tool_call", toolCallId: "c1", rawInput: { variant: "XSearch", backend: true } },
    { type: "tool_call_update", toolCallId: "c1", status: "completed", rawOutput: { name: "x_keyword_search" } },
    { type: "text", data: "Now searching @OpenAIDevs..." },
    { type: "tool_call", toolCallId: "c2", rawInput: { variant: "XSearch", backend: true } },
    { type: "tool_call_update", toolCallId: "c2", status: "failed", rawOutput: { name: "x_keyword_search" } },
    {
      type: "text",
      data: JSON.stringify({
        accounts: [
          {
            handle: "ClaudeDevs",
            status: "ok",
            posts: [
              {
                url: `https://x.com/ClaudeDevs/status/${postId}`,
                author: "@ClaudeDevs",
                title: "Claude 更新",
                summary: "首账号成功结果。",
                publishedAt
              }
            ]
          },
          { handle: "OpenAIDevs", status: "failed", error: "upstream error", posts: [] }
        ]
      })
    },
    { type: "end", stopReason: "end_turn", total_cost_usd: 0.005 }
  ]
    .map((event) => JSON.stringify(event))
    .join("\n");

  const batch = parseGrokAccountsStream(multiStream, ["ClaudeDevs", "OpenAIDevs"], 10, since, until);
  expect(batch.accounts.map(({ handle, status }) => [handle, status])).toEqual([
    ["claudedevs", "ok"],
    ["openaidevs", "failed"]
  ]);
  const claude = batch.accounts[0];
  expect(claude?.status === "ok" && claude.page.results).toHaveLength(1);
});
