import { describe, expect, it } from "vite-plus/test";

import type { WebPageSubscription } from "../../acquisition/index.js";

import { extractWebPageEntries } from "./sites.js";

const reportsSource: WebPageSubscription = {
  type: "page",
  name: "OpenAI Misalignment Reports",
  url: "https://openai.com/safety-alignment/misalignment-reports/",
  pathPrefixes: ["/safety-alignment/misalignment-reports/"],
  tags: ["Articles", "Research", "Security"]
};

describe("openai web page adapter", () => {
  it("extracts reports using First posted instead of Incident date, Discovered, or Last updated", () => {
    const entries = extractWebPageEntries(
      `<a href="/safety-alignment/misalignment-reports/">
        <span class="text-h5"><span>Misalignment Reports Index</span></span>
        <div class="text-caption"><span><span>First posted: <time datetime="2026-12-01">Dec 1, 2026</time></span></span></div>
      </a>
      <a href="/safety-alignment/misalignment-reports/unexpected-tool-use/">
        <div><div>
          <span class="font-medium text-h5"><span>Unexpected tool use in sandbox</span></span>
          <span class="text-p2 text-secondary">The model invoked an unintended helper during an evaluation run.</span>
          <div class="flex text-caption">
            <span><span>Incident date: <time datetime="2026-12-17">Dec 17, 2026</time></span></span>
            <span><span>Discovered: <time datetime="2026-12-19">Dec 19, 2026</time></span></span>
            <span><span>First posted: <time datetime="2026-12-20">Dec 20, 2026</time></span></span>
            <span><span>Last updated: <time datetime="2026-12-21">Dec 21, 2026</time></span></span>
          </div>
        </div></div>
      </a>`,
      reportsSource
    );

    expect(entries).toEqual([
      {
        url: "https://openai.com/safety-alignment/misalignment-reports/unexpected-tool-use",
        title: "Unexpected tool use in sandbox",
        publishedAt: "2026-12-20T12:00:00.000Z",
        summary: "The model invoked an unintended helper during an evaluation run."
      }
    ]);
  });

  it("supports separate label spans, case-insensitive matching, and full month text dates", () => {
    const entries = extractWebPageEntries(
      `<a href="/safety-alignment/misalignment-reports/full-month/">
        <h3>Full month report</h3>
        <p>Summary prose without the text-p2 utility class.</p>
        <div class="text-caption">
          <span><span>first posted:</span> <time>December 17, 2026</time></span>
        </div>
      </a>`,
      reportsSource
    );

    expect(entries).toEqual([
      {
        url: "https://openai.com/safety-alignment/misalignment-reports/full-month",
        title: "Full month report",
        publishedAt: "2026-12-17T12:00:00.000Z",
        summary: "Summary prose without the text-p2 utility class."
      }
    ]);
  });

  it("skips entries missing First posted even when other dates exist", () => {
    const entries = extractWebPageEntries(
      `<a href="/safety-alignment/misalignment-reports/missing-first-posted/">
        <span class="text-h5"><span>Missing publication date</span></span>
        <span class="text-p2">This report must not fall back to other timestamps.</span>
        <div class="text-caption">
          <span><span>Incident date: <time datetime="2026-12-17">Dec 17, 2026</time></span></span>
          <span><span>Discovered: <time datetime="2026-12-19">Dec 19, 2026</time></span></span>
          <span><span>Last updated: <time datetime="2026-12-20">Dec 20, 2026</time></span></span>
        </div>
      </a>
      <a href="/safety-alignment/misalignment-reports/ambiguous-label/">
        <span class="text-h5"><span>Ambiguous label</span></span>
        <div class="text-caption">
          <span>First posted: TBA Last updated: <time datetime="2026-12-20">Dec 20, 2026</time></span>
        </div>
      </a>`,
      reportsSource
    );

    expect(entries).toEqual([]);
  });

  it("deduplicates by canonical URL and ignores out-of-scope links", () => {
    const entries = extractWebPageEntries(
      `<a href="/safety-alignment/misalignment-reports/dup-report/?ref=hero#top">
        <span class="text-h5"><span>Duplicate report</span></span>
        <div class="text-caption">
          <span><span>First posted: <time datetime="2026-12-18">Dec 18, 2026</time></span></span>
        </div>
      </a>
      <a href="/safety-alignment/misalignment-reports/dup-report/">
        <span class="text-h5"><span>Duplicate report</span></span>
        <span class="text-p2">Backfilled summary from the second card occurrence.</span>
        <div class="text-caption">
          <span><span>First posted: <time datetime="2026-12-18">Dec 18, 2026</time></span></span>
        </div>
      </a>
      <a href="/safety-alignment/other-page/">
        <span class="text-h5"><span>Other page</span></span>
        <div class="text-caption">
          <span><span>First posted: <time datetime="2026-12-18">Dec 18, 2026</time></span></span>
        </div>
      </a>
      <a href="https://openai.com:8443/safety-alignment/misalignment-reports/other-origin/">
        <span class="text-h5"><span>Other origin</span></span>
        <div class="text-caption">
          <span><span>First posted: <time datetime="2026-12-18">Dec 18, 2026</time></span></span>
        </div>
      </a>`,
      reportsSource
    );

    expect(entries).toEqual([
      {
        url: "https://openai.com/safety-alignment/misalignment-reports/dup-report",
        title: "Duplicate report",
        publishedAt: "2026-12-18T12:00:00.000Z",
        summary: "Backfilled summary from the second card occurrence."
      }
    ]);
  });

  it("falls back to generic extraction on other openai.com paths", () => {
    const entries = extractWebPageEntries(
      `<a href="/research/example-paper">
        <time datetime="2026-12-10">Dec 10, 2026</time>
        <h3>Example research paper</h3>
        <p>Generic extraction stays active outside misalignment reports.</p>
      </a>`,
      {
        ...reportsSource,
        name: "OpenAI Research",
        url: "https://openai.com/research/",
        pathPrefixes: ["/research/"]
      }
    );

    expect(entries).toEqual([
      {
        url: "https://openai.com/research/example-paper",
        title: "Example research paper",
        publishedAt: "2026-12-10T12:00:00.000Z",
        summary: "Generic extraction stays active outside misalignment reports."
      }
    ]);
  });
});
