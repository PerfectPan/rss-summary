import { describe, expect, it } from "vite-plus/test";

import type { WebPageSubscription } from "../../acquisition/index.js";

import { extractWebPageEntries } from "./sites.js";

const zaiSource: WebPageSubscription = {
  type: "page",
  name: "Z.AI Release Notes",
  url: "https://docs.z.ai/release-notes/new-released",
  pathPrefixes: ["/guides/"],
  tags: ["Articles", "Developer Tools", "News"]
};

describe("z.ai release notes web page adapter", () => {
  it("extracts Mintlify update containers with non-duplicated summaries and same-origin guide links", () => {
    const entries = extractWebPageEntries(
      `<div class="update-container" id="2026-08-26">
        <button data-component-part="update-label">2026-08-26</button>
        <div data-component-part="update-description">  GLM-5.3-Flash </div>
        <div data-component-part="update-content">
          <ul>
            <li><span data-as="p">Native visual capabilities across code, browsers, and GUIs.</span></li>
            <li><span data-as="p">See the <a href="/guides/vlm/glm-5.3-flash">guide</a> for setup.</span></li>
          </ul>
        </div>
      </div>
      <div class="update-container" id="2026-08-18">
        <button data-component-part="update-label">invalid</button>
        <div data-component-part="update-description">GLM-5.3</div>
        <div data-component-part="update-content">
          <p>Stronger coding capabilities on benchmarks.</p>
          <p><a href="https://example.com/guides/ignored">External</a> <a href="https://docs.z.ai/guides/llm/glm-5.3">GLM-5.3 docs</a></p>
        </div>
      </div>
      <div class="update-container" id="2026-08-10">
        <button data-component-part="update-label">2026-08-10</button>
        <div data-component-part="update-description">Duplicate guide URL</div>
        <div data-component-part="update-content">
          <p><a href="/guides/llm/glm-5.3">Duplicate</a></p>
        </div>
      </div>
      <div class="update-container" id="2026-08-01">
        <button data-component-part="update-label">2026-08-01</button>
        <div data-component-part="update-description">No matching link</div>
        <div data-component-part="update-content">
          <p><a href="/other/page">Ignored</a></p>
        </div>
      </div>`,
      zaiSource
    );

    expect(entries).toEqual([
      {
        url: "https://docs.z.ai/guides/vlm/glm-5.3-flash",
        title: "GLM-5.3-Flash",
        publishedAt: "2026-08-26T12:00:00.000Z",
        summary: "Native visual capabilities across code, browsers, and GUIs. See the guide for setup."
      },
      {
        url: "https://docs.z.ai/guides/llm/glm-5.3",
        title: "GLM-5.3",
        publishedAt: "2026-08-18T12:00:00.000Z",
        summary: "Stronger coding capabilities on benchmarks. External GLM-5.3 docs"
      }
    ]);
  });

  it("falls through to generic extraction on non-release-notes paths", () => {
    const entries = extractWebPageEntries(
      `<a href="/guides/new-model"><time datetime="2026-12-10">Dec 10, 2026</time><h3>Guide post</h3></a>`,
      { ...zaiSource, url: "https://docs.z.ai/guides/", pathPrefixes: ["/guides/"] }
    );

    expect(entries).toEqual([
      {
        url: "https://docs.z.ai/guides/new-model",
        title: "Guide post",
        publishedAt: "2026-12-10T12:00:00.000Z"
      }
    ]);
  });
});
