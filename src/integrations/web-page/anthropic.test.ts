import { load } from "cheerio";
import { describe, expect, it } from "vite-plus/test";

import type { WebPageSubscription } from "../../acquisition/index.js";

import { anthropicAdapter } from "./anthropic.js";
import { extractWebPageEntries } from "./sites.js";

const newsSource: WebPageSubscription = {
  type: "page",
  name: "Anthropic News",
  url: "https://www.anthropic.com/news",
  pathPrefixes: ["/news/"],
  tags: ["AI", "News"]
};

describe("anthropic web page adapter", () => {
  it("pairs an Anthropic News row's date only with its repeated headline, never its category", () => {
    const entries = extractWebPageEntries(
      `<ul><li data-listing-row="one">
        <div><a href="/news/launch?from=list"><span><h3>New tools</h3></span><span>Read more</span></a></div>
        <div><a href="/news/launch"><p>We released new tools for developers.</p></a></div>
        <div><a href="/news/announcements">Announcements</a></div>
        <div><time>Dec 18, 2026</time></div>
        <div aria-hidden="true"><a href="/news/launch#details"><h3>New tools</h3></a></div>
      </li><li data-listing-row="two">
        <a href="/news/undated"><h3>Another update</h3></a>
      </li></ul>`,
      newsSource
    );
    expect(entries).toEqual([
      {
        url: "https://www.anthropic.com/news/launch",
        title: "New tools",
        publishedAt: "2026-12-18T12:00:00.000Z",
        summary: "We released new tools for developers."
      }
    ]);
  });

  it.each(["research", "engineering"])("reads the header date of an Anthropic %s article", (section) => {
    const entries = extractWebPageEntries(
      `<article data-listing-row="one">
        <header><p><a href="/research/team/economics">Economics</a></p><time>Dec 15, 2026</time></header>
        <div><h3><a href="/research/index">Economic index: December 2026</a></h3></div>
      </article>
      <article data-listing-row="two">
        <header><time datetime="2026-11-25">Nov 25</time></header>
        <h3><a href="/research/migration">Migrating the API</a></h3>
      </article>`,
      { ...newsSource, url: `https://www.anthropic.com/${section}`, pathPrefixes: ["/research/"] }
    );
    expect(entries).toEqual([
      {
        url: "https://www.anthropic.com/research/index",
        title: "Economic index: December 2026",
        publishedAt: "2026-12-15T12:00:00.000Z"
      },
      {
        url: "https://www.anthropic.com/research/migration",
        title: "Migrating the API",
        publishedAt: "2026-11-25T12:00:00.000Z"
      }
    ]);
  });

  it("prefers a link's own time element and falls back to the row date only when missing", () => {
    const entries = anthropicAdapter.extract(
      load(
        `<section>
          <a href="/news/featured"><time datetime="2026-12-20">Dec 20, 2026</time><h3>Featured launch</h3></a>
        </section>
        <ul>
          <li data-listing-row="featured">
            <a href="/news/featured"><h3>Featured launch</h3></a>
            <time>Dec 18, 2026</time>
          </li>
          <li data-listing-row="fallback">
            <a href="/news/row-dated"><h3>Row dated post</h3></a>
            <time>Dec 17, 2026</time>
          </li>
        </ul>`
      ),
      newsSource
    );
    expect(entries).toEqual([
      {
        url: "https://www.anthropic.com/news/featured",
        title: "Featured launch",
        publishedAt: "2026-12-20T12:00:00.000Z"
      },
      {
        url: "https://www.anthropic.com/news/row-dated",
        title: "Row dated post",
        publishedAt: "2026-12-17T12:00:00.000Z"
      }
    ]);
  });

  it("extracts single-segment root-level flagship announcements from Anthropic News listing rows while ignoring nav links and other sections", () => {
    const entries = extractWebPageEntries(
      `<nav><a href="/pricing"><time>Dec 21, 2026</time><h3>Pricing</h3></a></nav>
      <article>
        <a href="/claude-opus-5-6-and-sonnet-5-6">
          <h2>Introducing Claude Opus 5.6 and Claude Sonnet 5.6</h2>
          <p>More intelligent models for coding, analysis, and visual work.</p>
        </a>
      </article>
      <ul>
        <li data-listing-row="flagship">
          <a href="/claude-opus-5-6-and-sonnet-5-6"><h3>Introducing Claude Opus 5.6 and Claude Sonnet 5.6</h3></a>
          <a href="/news/announcements">Announcements</a>
          <time>Dec 21, 2026</time>
        </li>
        <li data-listing-row="other-section">
          <a href="/research/other"><h3>Other section</h3></a>
          <time>Dec 21, 2026</time>
        </li>
        <li data-listing-row="listing-root">
          <a href="/news"><h3>News index</h3></a>
          <time>Dec 21, 2026</time>
        </li>
        <li data-listing-row="research-root">
          <a href="/research"><h3>Research index</h3></a>
          <time>Dec 21, 2026</time>
        </li>
      </ul>`,
      newsSource
    );

    expect(entries).toEqual([
      {
        url: "https://www.anthropic.com/claude-opus-5-6-and-sonnet-5-6",
        title: "Introducing Claude Opus 5.6 and Claude Sonnet 5.6",
        publishedAt: "2026-12-21T12:00:00.000Z",
        summary: "More intelligent models for coding, analysis, and visual work."
      }
    ]);

    expect(
      extractWebPageEntries(
        `<ul><li data-listing-row="flagship">
          <a href="/claude-opus-5-6-and-sonnet-5-6"><h3>Introducing Claude Opus 5.6 and Claude Sonnet 5.6</h3></a>
          <time>Dec 21, 2026</time>
        </li></ul>`,
        { ...newsSource, url: "https://www.anthropic.com/research", pathPrefixes: ["/research/"] }
      )
    ).toEqual([]);
  });

  it("rejects ambiguous, out-of-scope, and non-listing Anthropic pages", () => {
    const row = (links: string) => `<li data-listing-row><time>Dec 10, 2026</time>${links}</li>`;
    const headline = '<a href="/news/one"><h3>One</h3></a>';
    const html = [
      row(`${headline}<a href="/news/two"><h3>Two</h3></a>`),
      row(`${headline}<time>Dec 11, 2026</time>`),
      row('<a href="/research/other"><h3>Other section</h3></a>'),
      row('<a href="https://other.example/news/post"><h3>External</h3></a>'),
      row('<a href="https://www.anthropic.com:8443/news/post"><h3>Other origin</h3></a>'),
      row('<a href="/news/announcements">Announcements</a>'),
      `<article><time>Dec 10, 2026</time>${headline}</article>`
    ].join("");
    expect(extractWebPageEntries(html, newsSource)).toEqual([]);
    expect(
      extractWebPageEntries(row(headline), {
        ...newsSource,
        url: "https://www.anthropic.com/about"
      })
    ).toEqual([]);
  });

  it("extracts featured.articles from Next.js escaped script payloads when missing from the DOM, prefers DOM entries, and rejects cross-section URLs", () => {
    const rscPayload = JSON.stringify({
      featured: {
        kind: "articles",
        articles: [
          {
            id: "1",
            href: "/research/oss-scanner-dec-2026",
            title: "OSS Scanner: Early results and updates",
            date: "Dec 22, 2026"
          },
          {
            id: "2",
            href: "/research/existing-dom-post",
            title: "Script title should not override DOM",
            date: "Dec 20, 2026"
          },
          {
            id: "3",
            href: "/news/updating-claudes-constitution",
            title: "Updating Claude’s constitution",
            date: "Dec 21, 2026"
          },
          {
            id: "4",
            href: "/science",
            title: "Science hub",
            date: "Dec 21, 2026"
          },
          {
            id: "5",
            href: "/claude-opus-5-6-and-sonnet-5-6",
            title: "Root slug news launch",
            date: "Dec 21, 2026"
          },
          {
            id: "6",
            href: "/research/title-with-brackets",
            title: 'Evaluating [agentic] "safety" &amp; robustness',
            date: "Dec 19, 2026"
          }
        ]
      }
    });
    const scriptHtml = `<script>self.__next_f.push([1,${JSON.stringify(`4:${rscPayload}\n`)}])</script>`;
    const domHtml = `<article data-listing-row="existing">
      <header><time datetime="2026-12-21">Dec 21, 2026</time></header>
      <a href="/research/existing-dom-post">
        <h3>DOM title wins</h3>
        <p>Preserved summary from the listing DOM entry.</p>
      </a>
    </article>`;

    const entries = extractWebPageEntries(`${domHtml}${scriptHtml}`, {
      ...newsSource,
      url: "https://www.anthropic.com/research",
      pathPrefixes: ["/research/"]
    });

    expect(entries).toEqual([
      {
        url: "https://www.anthropic.com/research/existing-dom-post",
        title: "DOM title wins",
        publishedAt: "2026-12-21T12:00:00.000Z",
        summary: "Preserved summary from the listing DOM entry."
      },
      {
        url: "https://www.anthropic.com/research/oss-scanner-dec-2026",
        title: "OSS Scanner: Early results and updates",
        publishedAt: "2026-12-22T12:00:00.000Z"
      },
      {
        url: "https://www.anthropic.com/research/title-with-brackets",
        title: 'Evaluating [agentic] "safety" &amp; robustness',
        publishedAt: "2026-12-19T12:00:00.000Z"
      }
    ]);
  });
});
