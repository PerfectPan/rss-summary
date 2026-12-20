import { describe, expect, it } from "vite-plus/test";

import { extractWebPageEntries } from "./dto.js";
import { acquireWebPage } from "./mapper.js";
import type { WebPageSubscription } from "../../acquisition/index.js";

const source: WebPageSubscription = {
  type: "page",
  name: "Example News",
  url: "https://example.com/news",
  pathPrefixes: ["/news/"],
  tags: ["AI", "News"]
};

describe("web page sources", () => {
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
      { ...source, url: "https://www.anthropic.com/news" }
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
      { ...source, url: `https://www.anthropic.com/${section}`, pathPrefixes: ["/research/"] }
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

  it("rejects ambiguous and out-of-scope Anthropic rows and leaves other sites alone", () => {
    const news = { ...source, url: "https://www.anthropic.com/news" };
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
    expect(extractWebPageEntries(html, news)).toEqual([]);
    expect(extractWebPageEntries(row(headline), source)).toEqual([]);
  });

  it("reads a blog card title without mixing in its author and reading time", () => {
    const entries = extractWebPageEntries(
      `<a href="/news/efficiency"><article>
        <div><time datetime="2026-10-06">Oct 6, 2026</time><span>Research</span></div>
        <div><p>Improved token efficiency</p></div><span>Research team · 7m</span>
      </article></a>`,
      source
    );
    expect(entries).toEqual([
      {
        url: "https://example.com/news/efficiency",
        title: "Improved token efficiency",
        publishedAt: "2026-10-06T12:00:00.000Z"
      }
    ]);
  });

  it("reads a heading title and drops card labels from the summary", () => {
    const entries = extractWebPageEntries(
      `<a href="/news/harness">
        <div><p>Engineering</p><p><time datetime="2026-11-02">Nov 2, 2026</time></p></div>
        <h5>Executing agent code as it streams</h5>
        <p>We rebuilt the agent harness to run whole workflows in a single program.</p>
        <div><p>Adam</p><div>0 min</div></div>
      </a>`,
      source
    );
    expect(entries).toEqual([
      {
        url: "https://example.com/news/harness",
        title: "Executing agent code as it streams",
        publishedAt: "2026-11-02T12:00:00.000Z",
        summary: "We rebuilt the agent harness to run whole workflows in a single program."
      }
    ]);
  });

  it("reports no summary when a card only repeats category and author labels", () => {
    const entries = extractWebPageEntries(
      `<a href="/news/labels">
        <p>Engineering</p>
        <p><time datetime="2026-11-03">Nov 3, 2026</time></p>
        <h5>Lighthouse accuracy</h5>
        <p>Ivan , Jurre</p>
      </a>`,
      source
    );
    expect(entries).toEqual([
      {
        url: "https://example.com/news/labels",
        title: "Lighthouse accuracy",
        publishedAt: "2026-11-03T12:00:00.000Z"
      }
    ]);
  });

  it("reads a card that prints its date as plain text instead of a time element", () => {
    const entries = extractWebPageEntries(
      `<a href="/news/connectors">
        <div><span>Article</span><span>Nov 10, 2026</span></div>
        <h3>Your apps can now open in Claude</h3>
        <p>Partners can now embed their apps directly in Claude, so both work in the same tool.</p>
      </a>`,
      source
    );
    expect(entries).toEqual([
      {
        url: "https://example.com/news/connectors",
        title: "Your apps can now open in Claude",
        publishedAt: "2026-11-10T12:00:00.000Z",
        summary: "Partners can now embed their apps directly in Claude, so both work in the same tool."
      }
    ]);
  });

  it("does not read a date out of a headline or a longer sentence", () => {
    const entries = extractWebPageEntries(
      `<a href="/news/no-date">
        <h3>What changed on Nov 10, 2026</h3>
        <p>This release note mentions Nov 10, 2026 without declaring the entry date.</p>
      </a>`,
      source
    );
    expect(entries).toEqual([]);
  });

  it("keeps the body of each changelog entry with its own dated links", () => {
    const entries = extractWebPageEntries(
      `<article>
        <p><a href="/news/remote"><time datetime="2026-10-06">Oct 6</time></a></p>
        <h2><a href="/news/remote">Remote control</a></h2>
        <p>Reply to your local agents from the mobile app.</p>
        <p>Your computer must stay online.</p>
      </article><article>
        <a href="/news/next"><time datetime="2026-10-07">Oct 7</time><h2>Next update</h2></a>
        <p>This text belongs to the next update.</p>
      </article>`,
      source
    );
    expect(entries[0]).toMatchObject({
      title: "Remote control",
      summary: "Reply to your local agents from the mobile app. Your computer must stay online."
    });
    expect(entries[1]?.summary).toBe("This text belongs to the next update.");
  });

  it("does not borrow a shared article body across different entry URLs", () => {
    const entries = extractWebPageEntries(
      `<article><a href="/news/one"><time datetime="2026-10-06">Oct 6</time><h2>One</h2></a>
       <a href="/news/two"><time datetime="2026-10-07">Oct 7</time><h2>Two</h2></a>
       <p>Unattributed shared content.</p></article>`,
      source
    );
    expect(entries.every(({ summary }) => summary === undefined)).toBe(true);
  });

  it("combines repeated date and title links for one same-origin article", () => {
    const entries = extractWebPageEntries(
      `<a href="/news/agent-release"><time datetime="2026-08-12">Aug 12, 2026</time></a>
       <a href="/news/agent-release">Agent Mode is generally available</a>
       <a href="https://other.example/news/ignored"><time datetime="2026-08-12">Ignored</time></a>
       <a href="/about"><time datetime="2026-08-12">About</time></a>`,
      source
    );

    expect(entries).toEqual([
      {
        url: "https://example.com/news/agent-release",
        title: "Agent Mode is generally available",
        publishedAt: "2026-08-12T12:00:00.000Z"
      }
    ]);
  });

  it("prefers a structured title and preserves a card summary", () => {
    expect(
      extractWebPageEntries(
        `<a href="/news/agent-release">
          <time>Aug 11, 2026</time><span class="card-title">Introducing Agent Mode</span>
          <p>A reliable long-running agent.</p>
        </a>`,
        source
      )
    ).toEqual([
      {
        url: "https://example.com/news/agent-release",
        title: "Introducing Agent Mode",
        publishedAt: "2026-08-11T12:00:00.000Z",
        summary: "A reliable long-running agent."
      }
    ]);
  });

  it("builds a publication item beside the listing card", () => {
    const [acquired] = acquireWebPage(
      `<a href="/news/agent-release"><time datetime="2026-08-12">Aug 12, 2026</time>Agent Mode is generally available</a>`,
      source
    );
    expect(acquired?.card).toMatchObject({
      type: "article",
      source: "web",
      title: "Agent Mode is generally available",
      createdAt: "2026-08-12T12:00:00.000Z"
    });
    expect(acquired?.item).toMatchObject({
      kind: "publication",
      signals: [{ type: "published-article", label: "website source: Example News" }],
      subject: { key: "publication:https://example.com/news/agent-release" }
    });
  });
});
