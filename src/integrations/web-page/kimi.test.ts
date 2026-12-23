import { describe, expect, it } from "vite-plus/test";

import type { WebPageSubscription } from "../../acquisition/index.js";

import { extractWebPageEntries } from "./sites.js";

const kimiSource: WebPageSubscription = {
  type: "page",
  name: "Kimi Blog",
  url: "https://www.kimi.ai/blog",
  pathPrefixes: ["/blog/"],
  tags: ["Articles", "Research", "News"]
};

describe("kimi web page adapter", () => {
  it("extracts stretched overlay blog cards with sibling ISO dates and deduplicates repeated cards", () => {
    const entries = extractWebPageEntries(
      `<nav>
        <div><a href="/blog" aria-label="Blog"></a><span>Blog</span></div>
        <div><a href="/blog/nav-only" aria-label="Featured"></a><span>Featured</span></div>
      </nav>
      <div class="menu-card menu-card-hero">
        <a href="/blog/kimi-k3-2-flash" aria-label="Kimi K3.2 Flash" class="absolute inset-0 z-[1]"></a>
        <div class="card-media"></div>
        <div class="card-body">
          <h2>Kimi K3.2 Flash</h2>
          <p class="card-date">2026-12-22</p>
        </div>
      </div>
      <div class="menu-card">
        <a href="/blog/kimi-k3-2-flash" aria-label="Kimi K3.2 Flash duplicate" class="absolute inset-0"></a>
        <div class="card-body">
          <h2>Kimi K3.2 Flash</h2>
          <p class="card-date">2026-12-20</p>
        </div>
      </div>
      <div class="menu-card">
        <a href="/blog/kimi-k3-1-pro" aria-label="Kimi K3.1 Pro" class="absolute inset-0"></a>
        <div class="card-body">
          <h2>Kimi K3.1 Pro</h2>
          <p>Next-generation reasoning and coding model for long-horizon tasks.</p>
          <p class="card-date"><time datetime="2026-10-24">2026-10-24</time></p>
        </div>
      </div>
      <div class="menu-card">
        <a href="https://example.com/blog/external" aria-label="External" class="absolute inset-0"></a>
        <p class="card-date">2026-12-22</p>
      </div>`,
      kimiSource
    );

    expect(entries).toEqual([
      {
        url: "https://www.kimi.ai/blog/kimi-k3-2-flash",
        title: "Kimi K3.2 Flash",
        publishedAt: "2026-12-22T12:00:00.000Z"
      },
      {
        url: "https://www.kimi.ai/blog/kimi-k3-1-pro",
        title: "Kimi K3.1 Pro",
        publishedAt: "2026-10-24T12:00:00.000Z",
        summary: "Next-generation reasoning and coding model for long-horizon tasks."
      }
    ]);
  });

  it("falls back to the card heading when aria-label is blank and falls through on non-blog paths", () => {
    const entries = extractWebPageEntries(
      `<div class="card">
        <a href="/blog/fallback-title" aria-label="  "></a>
        <h2>Fallback heading title</h2>
        <p>2026-11-05</p>
      </div>`,
      kimiSource
    );
    expect(entries).toEqual([
      {
        url: "https://www.kimi.ai/blog/fallback-title",
        title: "Fallback heading title",
        publishedAt: "2026-11-05T12:00:00.000Z"
      }
    ]);

    expect(
      extractWebPageEntries(
        `<a href="/news/post"><time datetime="2026-12-10">Dec 10, 2026</time><h3>News post</h3></a>`,
        { ...kimiSource, url: "https://www.kimi.ai/news", pathPrefixes: ["/news/"] }
      )
    ).toEqual([
      {
        url: "https://www.kimi.ai/news/post",
        title: "News post",
        publishedAt: "2026-12-10T12:00:00.000Z"
      }
    ]);
  });
});
