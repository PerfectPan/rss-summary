import { describe, expect, it } from "vite-plus/test";

import type { WebPageSubscription } from "../../acquisition/index.js";

import { extractWebPageEntries } from "./sites.js";

const alignmentSource: WebPageSubscription = {
  type: "page",
  name: "Anthropic Alignment",
  url: "https://alignment.anthropic.com/reports/",
  pathPrefixes: ["/reports/"],
  tags: ["Articles", "Research", "Security"]
};

describe("anthropic alignment web page adapter", () => {
  it("extracts dated report notes with ordinal dates and relative URLs", () => {
    const entries = extractWebPageEntries(
      `<a href="working-around-monitors-with-cot-control/" class="note" target="_blank" rel="noopener">
        <h3>Working around monitors with CoT control</h3>
        <div class="description">We found instances of models deliberately keeping content out of their chain of thought.</div>
        <div class="meta">Published December 22nd, 2026</div>
      </a>
      <a href="working-around-safety-measures/" class="note">
        <h2>Trying to work around internal security or safety measures</h2>
        <div class="description">We found instances of models trying to work around internal security measures.</div>
        <div class="meta">December 15th, 2026</div>
      </a>
      <a href="working-around-monitors-with-cot-control/" class="note">
        <h3>Duplicate entry</h3>
        <div class="meta">Published December 1st, 2026</div>
      </a>
      <a href="https://example.com/reports/external/" class="note">
        <h3>External report</h3>
        <div class="meta">Published December 22nd, 2026</div>
      </a>
      <a href="/other/page/" class="note">
        <h3>Wrong prefix</h3>
        <div class="meta">Published December 22nd, 2026</div>
      </a>`,
      alignmentSource
    );

    expect(entries).toEqual([
      {
        url: "https://alignment.anthropic.com/reports/working-around-monitors-with-cot-control",
        title: "Working around monitors with CoT control",
        publishedAt: "2026-12-22T12:00:00.000Z",
        summary: "We found instances of models deliberately keeping content out of their chain of thought."
      },
      {
        url: "https://alignment.anthropic.com/reports/working-around-safety-measures",
        title: "Trying to work around internal security or safety measures",
        publishedAt: "2026-12-15T12:00:00.000Z",
        summary: "We found instances of models trying to work around internal security measures."
      }
    ]);
  });

  it("handles st/nd/rd ordinal suffixes and skips undated notes", () => {
    const entries = extractWebPageEntries(
      `<a href="first/" class="note"><h3>First</h3><div class="meta">Published January 1st, 2026</div></a>
      <a href="third/" class="note"><h3>Third</h3><div class="meta">Published March 3rd, 2026</div></a>
      <a href="undated/" class="note"><h3>Undated</h3><div class="meta">Draft</div></a>`,
      alignmentSource
    );

    expect(entries).toEqual([
      {
        url: "https://alignment.anthropic.com/reports/first",
        title: "First",
        publishedAt: "2026-01-01T12:00:00.000Z"
      },
      {
        url: "https://alignment.anthropic.com/reports/third",
        title: "Third",
        publishedAt: "2026-03-03T12:00:00.000Z"
      }
    ]);
  });

  it("falls through to generic extraction on non-reports paths", () => {
    const entries = extractWebPageEntries(
      `<a href="/posts/sample"><time datetime="2026-12-10">Dec 10, 2026</time><h3>Sample post</h3></a>`,
      { ...alignmentSource, url: "https://alignment.anthropic.com/posts/", pathPrefixes: ["/posts/"] }
    );

    expect(entries).toEqual([
      {
        url: "https://alignment.anthropic.com/posts/sample",
        title: "Sample post",
        publishedAt: "2026-12-10T12:00:00.000Z"
      }
    ]);
  });
});
