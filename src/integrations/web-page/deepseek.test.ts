import { describe, expect, it } from "vite-plus/test";

import type { WebPageSubscription } from "../../acquisition/index.js";

import { extractWebPageEntries } from "./sites.js";

const deepseekSource: WebPageSubscription = {
  type: "page",
  name: "DeepSeek API Updates",
  url: "https://api-docs.deepseek.com/updates/",
  pathPrefixes: ["/updates", "/news/"],
  tags: ["Developer Tools", "News"]
};

describe("deepseek api updates web page adapter", () => {
  it("extracts dated changelog h3 entries, prefers same-origin /news/ links, and falls back to anchor URLs", () => {
    const entries = extractWebPageEntries(
      `<article>
        <div class="col col--12">
          <h1>Change Log</h1>
          <h2 id="date-2026-12-14">Date: 2026-12-14<a href="#date-2026-12-14" class="hash-link">&#8203;</a></h2>
          <h3 id="deepseek-v41-flash-1214-update">DeepSeek-V4.1-Flash-1214 Update<a href="#deepseek-v41-flash-1214-update" class="hash-link">&#8203;</a></h3>
          <p>DeepSeek V4.1 Flash has been updated to the latest version.</p>
          <p>Parallel tool calls reduce wait time.</p>
          <h3 id="release-note-with-news">Release with News Link<a href="#release-note-with-news" class="hash-link">#</a></h3>
          <p>Read the <a href="/news/news-261214">announcement</a> for details.</p>
          <h2 id="date-2026-11-13">Date: 2026-11-13</h2>
          <h3 id="duplicate-news">Duplicate News</h3>
          <p>Should be deduplicated against <a href="/news/news-261214">earlier link</a>.</p>
          <h3 id="external-link-only">External News Ignored</h3>
          <p>See <a href="https://example.com/news/external">external</a>.</p>
          <hr />
          <h2 id="not-a-date">General Notes</h2>
          <h3 id="ignored-entry">Should be ignored</h3>
          <p>No date heading.</p>
        </div>
      </article>`,
      deepseekSource
    );

    expect(entries).toEqual([
      {
        url: "https://api-docs.deepseek.com/updates/#deepseek-v41-flash-1214-update",
        title: "DeepSeek-V4.1-Flash-1214 Update",
        publishedAt: "2026-12-14T12:00:00.000Z",
        summary: "DeepSeek V4.1 Flash has been updated to the latest version. Parallel tool calls reduce wait time."
      },
      {
        url: "https://api-docs.deepseek.com/news/news-261214",
        title: "Release with News Link",
        publishedAt: "2026-12-14T12:00:00.000Z",
        summary: "Read the announcement for details."
      },
      {
        url: "https://api-docs.deepseek.com/updates/#external-link-only",
        title: "External News Ignored",
        publishedAt: "2026-11-13T12:00:00.000Z",
        summary: "See external."
      }
    ]);
  });

  it("reads date from h2 id when heading text omits Date prefix and falls through on non-updates paths", () => {
    const entries = extractWebPageEntries(
      `<article>
        <h2 id="date-2026-10-01">2026-10-01</h2>
        <h3 id="api-change">API Change</h3>
        <p>Updated endpoint behavior.</p>
      </article>`,
      deepseekSource
    );
    expect(entries).toEqual([
      {
        url: "https://api-docs.deepseek.com/updates/#api-change",
        title: "API Change",
        publishedAt: "2026-10-01T12:00:00.000Z",
        summary: "Updated endpoint behavior."
      }
    ]);

    expect(
      extractWebPageEntries(
        `<a href="/news/post"><time datetime="2026-12-10">Dec 10, 2026</time><h3>News post</h3></a>`,
        { ...deepseekSource, url: "https://api-docs.deepseek.com/news/", pathPrefixes: ["/news/"] }
      )
    ).toEqual([
      {
        url: "https://api-docs.deepseek.com/news/post",
        title: "News post",
        publishedAt: "2026-12-10T12:00:00.000Z"
      }
    ]);
  });
});
