import { describe, expect, it } from "vite-plus/test";

import type { WebPageSubscription } from "../../acquisition/index.js";

import { extractWebPageEntries } from "./sites.js";

const changelogSource: WebPageSubscription = {
  type: "page",
  name: "Antigravity Changelog",
  url: "https://antigravity.google/docs/changelog/",
  pathPrefixes: ["/releases"],
  tags: ["Developer Tools", "News"]
};

describe("antigravity web page adapter", () => {
  it("extracts hub, cli, and ide releases while preserving query params and stripping hashes", () => {
    const entries = extractWebPageEntries(
      `<div id="panel-hub" class="rn-panel">
        <article class="rn-row release-entry" id="rel-hub-2.42.0">
          <a class="rn-version-tag" href="/releases?tab=hub&amp;version=2.42.0#details">v2.42.0</a>
          <time datetime="2026-12-18">Dec 18, 2026</time>
          <h3 class="rn-headline">Sectioned settings, browser picker Add to Chat, and image pinch zoom</h3>
          <div class="rn-summary">
            <p>Settings are now organized by workflow.</p>
            <p>Images support pinch zoom in the preview pane.</p>
          </div>
        </article>
      </div>
      <div id="panel-cli" class="rn-panel">
        <article class="rn-row release-entry" id="rel-cli-1.8.0">
          <a class="rn-version-tag" href="/releases?tab=cli&amp;version=1.8.0">v1.8.0</a>
          <time>December 15, 2026</time>
          <h3 class="rn-headline">Faster diff streaming</h3>
        </article>
      </div>
      <div id="panel-ide" class="rn-panel">
        <article class="rn-row release-entry" id="rel-ide-3.1.0">
          <a class="rn-version-tag" href="/releases?tab=ide&amp;version=3.1.0">v3.1.0</a>
          <time datetime="2026-12-12">Dec 12, 2026</time>
          <h3 class="rn-headline">Inline terminal context</h3>
        </article>
      </div>`,
      changelogSource
    );

    expect(entries).toEqual([
      {
        url: "https://antigravity.google/releases?tab=hub&version=2.42.0",
        title: "Antigravity App v2.42.0: Sectioned settings, browser picker Add to Chat, and image pinch zoom",
        publishedAt: "2026-12-18T12:00:00.000Z",
        summary: "Settings are now organized by workflow. Images support pinch zoom in the preview pane."
      },
      {
        url: "https://antigravity.google/releases?tab=cli&version=1.8.0",
        title: "Antigravity CLI v1.8.0: Faster diff streaming",
        publishedAt: "2026-12-15T12:00:00.000Z"
      },
      {
        url: "https://antigravity.google/releases?tab=ide&version=3.1.0",
        title: "Antigravity IDE v3.1.0: Inline terminal context",
        publishedAt: "2026-12-12T12:00:00.000Z"
      }
    ]);
  });

  it("skips model launch cards, out-of-prefix links, undated entries, and duplicates", () => {
    const entries = extractWebPageEntries(
      `<div id="panel-hub" class="rn-panel">
        <article class="rn-row release-entry">
          <div class="rn-model-card">Model launch card</div>
          <a class="rn-version-tag" href="/releases?tab=hub&amp;version=2.43.0">v2.43.0</a>
          <time datetime="2026-12-19">Dec 19, 2026</time>
          <h3 class="rn-headline">Model launch</h3>
        </article>
        <article class="rn-row release-entry">
          <a class="rn-version-tag" href="/download#antigravity-sdk">SDK</a>
          <time datetime="2026-12-18">Dec 18, 2026</time>
          <h3 class="rn-headline">Download SDK</h3>
        </article>
        <article class="rn-row release-entry">
          <a class="rn-version-tag" href="https://other.example/releases?tab=hub&amp;version=2.40.0">v2.40.0</a>
          <time datetime="2026-12-17">Dec 17, 2026</time>
          <h3 class="rn-headline">External release</h3>
        </article>
        <article class="rn-row release-entry">
          <a class="rn-version-tag" href="/releases?tab=hub&amp;version=2.39.0">v2.39.0</a>
          <h3 class="rn-headline">Undated release</h3>
        </article>
        <article class="rn-row release-entry">
          <a class="rn-version-tag" href="/releases?tab=hub&amp;version=2.42.0">v2.42.0</a>
          <time datetime="2026-12-18">Dec 18, 2026</time>
          <h3 class="rn-headline">First occurrence</h3>
        </article>
        <article class="rn-row release-entry">
          <a class="rn-version-tag" href="/releases?tab=hub&amp;version=2.42.0#dup">v2.42.0</a>
          <time datetime="2026-12-18">Dec 18, 2026</time>
          <h3 class="rn-headline">Duplicate occurrence</h3>
        </article>
      </div>`,
      changelogSource
    );

    expect(entries).toEqual([
      {
        url: "https://antigravity.google/releases?tab=hub&version=2.42.0",
        title: "Antigravity App v2.42.0: First occurrence",
        publishedAt: "2026-12-18T12:00:00.000Z"
      }
    ]);
  });

  it("reads panel heading fallback for unknown panels and falls back to generic extraction on other paths", () => {
    const unknownPanel = extractWebPageEntries(
      `<div id="panel-sdk" class="rn-panel">
        <h2>Antigravity SDK</h2>
        <article class="rn-row release-entry">
          <a class="rn-version-tag" href="/releases?tab=sdk&amp;version=0.9.0">v0.9.0</a>
          <time datetime="2026-12-10">Dec 10, 2026</time>
          <h3 class="rn-headline">Streaming hook API</h3>
        </article>
      </div>`,
      changelogSource
    );
    expect(unknownPanel).toEqual([
      {
        url: "https://antigravity.google/releases?tab=sdk&version=0.9.0",
        title: "Antigravity SDK v0.9.0: Streaming hook API",
        publishedAt: "2026-12-10T12:00:00.000Z"
      }
    ]);

    const otherPath = extractWebPageEntries(
      `<a href="/blog/launch">
        <time datetime="2026-12-11">Dec 11, 2026</time>
        <h3>Antigravity launch blog post</h3>
        <p>Generic extraction handles non-changelog pages.</p>
      </a>`,
      {
        ...changelogSource,
        name: "Antigravity Blog Page",
        url: "https://antigravity.google/blog/",
        pathPrefixes: ["/blog/"]
      }
    );
    expect(otherPath).toEqual([
      {
        url: "https://antigravity.google/blog/launch",
        title: "Antigravity launch blog post",
        publishedAt: "2026-12-11T12:00:00.000Z",
        summary: "Generic extraction handles non-changelog pages."
      }
    ]);
  });
});
