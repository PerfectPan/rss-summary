import { load } from "cheerio";
import { describe, expect, it, vi } from "vite-plus/test";

import type { WebPageSubscription } from "../../acquisition/index.js";

import { anthropicAdapter } from "./anthropic.js";
import { extractGenericWebPageEntries, type WebPageSiteAdapter } from "./dto.js";
import { extractWebPageEntries } from "./sites.js";

const exampleSource: WebPageSubscription = {
  type: "page",
  name: "Example News",
  url: "https://example.com/news",
  pathPrefixes: ["/news/"],
  tags: ["AI", "News"]
};

describe("web page site adapter dispatch", () => {
  it("dispatches a matching hostname to its registered adapter", () => {
    const customEntry = {
      url: "https://example.com/news/custom",
      title: "Custom adapter entry",
      publishedAt: "2026-12-19T12:00:00.000Z"
    };
    const customExtract = vi.fn<WebPageSiteAdapter["extract"]>(() => [customEntry]);
    const customAdapter: WebPageSiteAdapter = {
      hostname: "example.com",
      extract: customExtract
    };

    const entries = extractWebPageEntries(`<a href="/news/ignored">Ignored</a>`, exampleSource, [customAdapter]);

    expect(customExtract).toHaveBeenCalledTimes(1);
    expect(entries).toEqual([customEntry]);
  });

  it("skips the Anthropic adapter for non-Anthropic pages and keeps generic extraction output unchanged", () => {
    const spyExtract = vi.fn<WebPageSiteAdapter["extract"]>(anthropicAdapter.extract);
    const spyAnthropicAdapter: WebPageSiteAdapter = {
      hostname: anthropicAdapter.hostname,
      extract: spyExtract
    };

    const listingRowHtml = `<li data-listing-row><time>Dec 10, 2026</time><a href="/news/one"><h3>One</h3></a></li>`;
    expect(extractWebPageEntries(listingRowHtml, exampleSource, [spyAnthropicAdapter])).toEqual([]);
    expect(extractWebPageEntries(listingRowHtml, exampleSource)).toEqual([]);

    const nonAnthropicCases: Array<{ source: WebPageSubscription; html: string }> = [
      {
        source: {
          type: "page",
          name: "Cursor Changelog",
          url: "https://cursor.com/changelog",
          pathPrefixes: ["/changelog/"],
          tags: ["Developer Tools", "News"]
        },
        html: `<article>
          <p><a href="/changelog/remote"><time datetime="2026-10-06">Oct 6</time></a></p>
          <h2><a href="/changelog/remote">Remote control</a></h2>
          <p>Reply to your local agents from the mobile app.</p>
        </article>`
      },
      {
        source: {
          type: "page",
          name: "Cursor Blog",
          url: "https://cursor.com/blog",
          pathPrefixes: ["/blog/"],
          tags: ["Articles", "Developer Tools"]
        },
        html: `<a href="/blog/efficiency"><article>
          <div><time datetime="2026-10-06">Oct 6, 2026</time><span>Research</span></div>
          <div><p>Improved token efficiency</p></div><span>Research team · 7m</span>
        </article></a>`
      },
      {
        source: {
          type: "page",
          name: "Framer Blog",
          url: "https://www.framer.com/blog/",
          pathPrefixes: ["/blog/"],
          tags: ["Articles", "Design", "Frontend"]
        },
        html: `<a href="/blog/harness">
          <div><p>Engineering</p><p><time datetime="2026-11-02">Nov 2, 2026</time></p></div>
          <h5>Executing agent code as it streams</h5>
          <p>We rebuilt the agent harness to run whole workflows in a single program.</p>
        </a>`
      },
      {
        source: {
          type: "page",
          name: "Claude Resources",
          url: "https://claude.com/resources/articles",
          pathPrefixes: ["/resources/articles/"],
          tags: ["Articles", "AI"]
        },
        html: `<a href="/resources/articles/connectors">
          <div><span>Article</span><span>Nov 10, 2026</span></div>
          <h3>Your apps can now open in Claude</h3>
          <p>Partners can now embed their apps directly in Claude, so both work in the same tool.</p>
        </a>`
      }
    ];

    for (const { source, html } of nonAnthropicCases) {
      const dispatched = extractWebPageEntries(html, source, [spyAnthropicAdapter]);
      const defaultDispatched = extractWebPageEntries(html, source);
      const generic = extractGenericWebPageEntries(load(html), source);
      expect(dispatched).toEqual(generic);
      expect(defaultDispatched).toEqual(generic);
      expect(dispatched).toHaveLength(1);
    }

    expect(spyExtract).not.toHaveBeenCalled();
  });
});
