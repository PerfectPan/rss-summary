import { load } from "cheerio";
import { describe, expect, it, vi } from "vite-plus/test";

import type { WebPageSubscription } from "../../acquisition/index.js";

import { anthropicAlignmentAdapter } from "./anthropic-alignment.js";
import { anthropicAdapter } from "./anthropic.js";
import { antigravityAdapter } from "./antigravity.js";
import { deepseekAdapter } from "./deepseek.js";
import { extractGenericWebPageEntries, type WebPageSiteAdapter } from "./dto.js";
import { kimiAdapter } from "./kimi.js";
import { openaiAdapter } from "./openai.js";
import { extractWebPageEntries } from "./sites.js";
import { zaiAdapter } from "./zai.js";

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

  it("dispatches OpenAI and Antigravity listing pages to their adapters without affecting generic pages", () => {
    const spyOpenai = vi.fn<WebPageSiteAdapter["extract"]>(openaiAdapter.extract);
    const spyAntigravity = vi.fn<WebPageSiteAdapter["extract"]>(antigravityAdapter.extract);
    const adapters: readonly WebPageSiteAdapter[] = [
      anthropicAdapter,
      { hostname: openaiAdapter.hostname, extract: spyOpenai },
      { hostname: antigravityAdapter.hostname, extract: spyAntigravity }
    ];

    const openaiEntries = extractWebPageEntries(
      `<a href="/safety-alignment/misalignment-reports/sample/">
        <span class="text-h5"><span>Sample report</span></span>
        <div class="text-caption"><span><span>First posted: <time datetime="2026-12-20">Dec 20, 2026</time></span></span></div>
      </a>`,
      {
        type: "page",
        name: "OpenAI Misalignment Reports",
        url: "https://openai.com/safety-alignment/misalignment-reports/",
        pathPrefixes: ["/safety-alignment/misalignment-reports/"],
        tags: ["Articles", "Research", "Security"]
      },
      adapters
    );
    expect(spyOpenai).toHaveBeenCalledTimes(1);
    expect(openaiEntries).toHaveLength(1);

    const antigravityEntries = extractWebPageEntries(
      `<div id="panel-hub" class="rn-panel">
        <article class="rn-row release-entry">
          <a class="rn-version-tag" href="/releases?tab=hub&amp;version=2.42.0">v2.42.0</a>
          <time datetime="2026-12-18">Dec 18, 2026</time>
          <h3 class="rn-headline">Release headline</h3>
        </article>
      </div>`,
      {
        type: "page",
        name: "Antigravity Changelog",
        url: "https://antigravity.google/docs/changelog/",
        pathPrefixes: ["/releases"],
        tags: ["Developer Tools", "News"]
      },
      adapters
    );
    expect(spyAntigravity).toHaveBeenCalledTimes(1);
    expect(antigravityEntries).toHaveLength(1);

    const genericHtml = `<a href="/news/generic"><time datetime="2026-12-10">Dec 10, 2026</time><h3>Generic post</h3></a>`;
    expect(extractWebPageEntries(genericHtml, exampleSource, adapters)).toEqual(
      extractGenericWebPageEntries(load(genericHtml), exampleSource)
    );
    expect(spyOpenai).toHaveBeenCalledTimes(1);
    expect(spyAntigravity).toHaveBeenCalledTimes(1);
  });

  it("dispatches Anthropic Alignment, Kimi, DeepSeek API, and Z.AI listing pages to their adapters", () => {
    const spyAlignment = vi.fn<WebPageSiteAdapter["extract"]>(anthropicAlignmentAdapter.extract);
    const spyKimi = vi.fn<WebPageSiteAdapter["extract"]>(kimiAdapter.extract);
    const spyDeepseek = vi.fn<WebPageSiteAdapter["extract"]>(deepseekAdapter.extract);
    const spyZai = vi.fn<WebPageSiteAdapter["extract"]>(zaiAdapter.extract);
    const adapters: readonly WebPageSiteAdapter[] = [
      { hostname: anthropicAlignmentAdapter.hostname, extract: spyAlignment },
      { hostname: kimiAdapter.hostname, extract: spyKimi },
      { hostname: deepseekAdapter.hostname, extract: spyDeepseek },
      { hostname: zaiAdapter.hostname, extract: spyZai }
    ];

    const alignmentEntries = extractWebPageEntries(
      `<a href="sample/" class="note"><h3>Sample note</h3><div class="meta">Published December 22nd, 2026</div></a>`,
      {
        type: "page",
        name: "Anthropic Alignment",
        url: "https://alignment.anthropic.com/reports/",
        pathPrefixes: ["/reports/"],
        tags: ["Articles", "Research", "Security"]
      },
      adapters
    );
    expect(spyAlignment).toHaveBeenCalledTimes(1);
    expect(alignmentEntries).toHaveLength(1);

    const kimiEntries = extractWebPageEntries(
      `<div><a href="/blog/kimi-k3" aria-label="Kimi K3"></a><p>2026-12-22</p></div>`,
      {
        type: "page",
        name: "Kimi Blog",
        url: "https://www.kimi.ai/blog",
        pathPrefixes: ["/blog/"],
        tags: ["Articles", "Research", "News"]
      },
      adapters
    );
    expect(spyKimi).toHaveBeenCalledTimes(1);
    expect(kimiEntries).toHaveLength(1);

    const deepseekEntries = extractWebPageEntries(
      `<article><h2 id="date-2026-12-14">Date: 2026-12-14</h2><h3 id="update-1">Update 1</h3><p>Summary text.</p></article>`,
      {
        type: "page",
        name: "DeepSeek API Updates",
        url: "https://api-docs.deepseek.com/updates/",
        pathPrefixes: ["/updates", "/news/"],
        tags: ["Developer Tools", "News"]
      },
      adapters
    );
    expect(spyDeepseek).toHaveBeenCalledTimes(1);
    expect(deepseekEntries).toHaveLength(1);

    const zaiEntries = extractWebPageEntries(
      `<div class="update-container" id="2026-08-26"><div data-component-part="update-label">2026-08-26</div><div data-component-part="update-description">GLM-5.3-Flash</div><div data-component-part="update-content"><p><a href="/guides/vlm/glm-5.3-flash">Guide</a></p></div></div>`,
      {
        type: "page",
        name: "Z.AI Release Notes",
        url: "https://docs.z.ai/release-notes/new-released",
        pathPrefixes: ["/guides/"],
        tags: ["Articles", "Developer Tools", "News"]
      },
      adapters
    );
    expect(spyZai).toHaveBeenCalledTimes(1);
    expect(zaiEntries).toHaveLength(1);

    const genericHtml = `<a href="/news/generic"><time datetime="2026-12-10">Dec 10, 2026</time><h3>Generic post</h3></a>`;
    expect(extractWebPageEntries(genericHtml, exampleSource, adapters)).toEqual(
      extractGenericWebPageEntries(load(genericHtml), exampleSource)
    );
    expect(spyAlignment).toHaveBeenCalledTimes(1);
    expect(spyKimi).toHaveBeenCalledTimes(1);
    expect(spyDeepseek).toHaveBeenCalledTimes(1);
    expect(spyZai).toHaveBeenCalledTimes(1);
  });
});
