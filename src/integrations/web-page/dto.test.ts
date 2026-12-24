import { describe, expect, it } from "vite-plus/test";

import { isBareDate, normalizedDate } from "./dto.js";
import { extractWebPageEntries } from "./sites.js";

describe("web page chinese date parsing", () => {
  it("normalizes Chinese calendar dates with optional whitespace and single-digit months/days", () => {
    expect(normalizedDate("2026 年 9 月 10 日")).toBe("2026-09-10T12:00:00.000Z");
    expect(normalizedDate("2026年12月5日")).toBe("2026-12-05T12:00:00.000Z");
    expect(normalizedDate("2026 年 2 月 31 日")).toBeUndefined();
    expect(isBareDate("2026 年 9 月 10 日")).toBe(true);
    expect(isBareDate("2026年9月10日")).toBe(true);
    expect(isBareDate("发布于 2026 年 9 月 10 日")).toBe(false);
  });

  it("extracts cards with bare Chinese calendar dates via generic extraction", () => {
    const entries = extractWebPageEntries(
      `<a href="/news/release-note">
        <span>2026 年 9 月 10 日</span>
        <h3>DeepSeek 模型更新</h3>
        <p>我们发布了新一代模型，支持更长上下文与工具调用。</p>
      </a>`,
      {
        type: "page",
        name: "DeepSeek News",
        url: "https://www.deepseek.com/news/",
        pathPrefixes: ["/news/"],
        tags: ["Articles", "Research", "News"]
      }
    );

    expect(entries).toEqual([
      {
        url: "https://www.deepseek.com/news/release-note",
        title: "DeepSeek 模型更新",
        publishedAt: "2026-09-10T12:00:00.000Z",
        summary: "我们发布了新一代模型，支持更长上下文与工具调用。"
      }
    ]);
  });
});
