import { describe, expect, it } from "vite-plus/test";

import { normalizeNewsSourceName, qualityRejectionReason } from "./news-quality.js";

function candidate(overrides: Partial<Parameters<typeof qualityRejectionReason>[0]> = {}) {
  return {
    url: "https://openai.com/news/new-model",
    title: "OpenAI 正式发布新推理模型",
    summary: "OpenAI 正式开放新推理模型 API。",
    snippet: undefined,
    siteName: "OpenAI",
    ...overrides
  };
}

describe("qualityRejectionReason", () => {
  it("allows clean official and authoritative news pages in Chinese or English", () => {
    expect(qualityRejectionReason(candidate())).toBeUndefined();
    expect(
      qualityRejectionReason(
        candidate({
          url: "https://www.cloudflarestatus.com/incidents/abc123",
          title: "Durable Objects and Downstream Service Errors",
          summary: "Cloudflare is investigating elevated error rates.",
          siteName: "Cloudflare Status"
        })
      )
    ).toBeUndefined();
    expect(
      qualityRejectionReason(
        candidate({
          url: "https://bun.sh/blog/release-notes/bun-v1.5",
          title: "Bun 1.5 release notes",
          summary: "Adds precompiled execution support.",
          siteName: "Bun"
        })
      )
    ).toBeUndefined();
    expect(
      qualityRejectionReason(
        candidate({
          url: "https://docs.example.org/changelog/2026-12",
          title: "API changelog update",
          summary: "New streaming endpoint available.",
          siteName: "Example"
        })
      )
    ).toBeUndefined();
    for (const url of [
      "https://openai.com/research/gpt-5",
      "https://anthropic.com/research/claude-4",
      "https://openai.com/index/introducing-deep-research",
      "https://openai.com/index/introducing-chatgpt-search",
      "https://blog.google/products/search/new-feature",
      "https://example.org/docs/release-notes"
    ]) {
      expect({ url, reason: qualityRejectionReason(candidate({ url })) }).toEqual({
        url,
        reason: undefined
      });
    }
  });

  it("rejects tutorial, directory, outage-scraper, stock-quote, and documentation hosts", () => {
    const blockedUrls = [
      "https://www.w3cschool.cn/typescript/ts-1-1.html",
      "https://alternativeto.net/software/cursor/",
      "https://uptimerobot.com/is-it-down/cloudflare",
      "https://docs.aws.amazon.com/bedrock/latest/userguide/what-is-bedrock.html",
      "https://docs.github.com/en/copilot/overview",
      "https://sub.stockanalysis.com/stocks/nvda/",
      "https://bun.sh/docs/runtime/overview",
      "https://aws.amazon.com/documentation/s3/",
      "https://example.com/fr/news/openai-release",
      "https://example.com/news/update?lang=vi",
      "https://digitaltoday.co.kr/cn/list?view_type=sm&sc_word=AI",
      "https://example.com/search?q=ai",
      "https://example.com/news/item#comment-42"
    ];
    for (const url of blockedUrls) {
      expect({ url, reason: qualityRejectionReason(candidate({ url })) }).toEqual({
        url,
        reason: "low-quality-source"
      });
    }
  });

  it("rejects listing breadcrumbs, roundups, and foreign-script titles", () => {
    const blockedTitles = [
      "简体中文 < 文章列表 - 数字今日 (DigitalToday)",
      "AI 行业文章列表 - 示例媒体",
      "热榜（2026-12-23）",
      "NVDA Stock Price, Chart & News",
      "Boosts - Fedia",
      "早报（12月23日）",
      "디지털투데이 AI 뉴스",
      "新しいAIモデルが発表",
      "Новый релиз модели"
    ];
    for (const title of blockedTitles) {
      expect({ title, reason: qualityRejectionReason(candidate({ title })) }).toEqual({
        title,
        reason: "low-quality-source"
      });
    }
  });

  it("keeps Traditional Chinese candidates from valid sources for LLM rewriting", () => {
    expect(
      qualityRejectionReason(
        candidate({
          url: "https://www.exmoo.com/article/123456.html",
          title: "OpenAI發布新一代推理模型",
          summary: "該模型已在多個基準測試中表現突出。",
          siteName: "Exmoo"
        })
      )
    ).toBeUndefined();
  });

  it("rejects self-declared historical or old releases", () => {
    expect(
      qualityRejectionReason(
        candidate({
          title: "TypeScript 1.1.0 发布",
          summary: "TypeScript 1.1.0 并不是 2026 年发布的新版本，而是 2014 年的历史版本。"
        })
      )
    ).toBe("stale-content");
    expect(
      qualityRejectionReason(
        candidate({
          title: "某组件发布安全更新",
          summary: "本次补丁修复历史版本漏洞并建议尽快升级。"
        })
      )
    ).toBeUndefined();
    expect(
      qualityRejectionReason(
        candidate({
          title: "某个框架发布说明",
          snippet: "本文介绍多年前发布的版本特性。"
        })
      )
    ).toBe("stale-content");
  });

  it("allows GitHub /releases/tag/ URLs while blocking instatus outage pages", () => {
    expect(
      qualityRejectionReason(
        candidate({
          url: "https://github.com/openai/codex/releases/tag/rust-v0.180.0",
          title: "Release 0.180.0 · openai/codex",
          siteName: "GitHub"
        })
      )
    ).toBeUndefined();
    expect(
      qualityRejectionReason(
        candidate({
          url: "https://instatus.com/now/zh/aptible.com",
          title: "Aptible 崩了？用户正在报告故障｜实时状态",
          siteName: "Instatus"
        })
      )
    ).toBe("low-quality-source");
  });
});

describe("normalizeNewsSourceName", () => {
  it("normalizes foreign and noisy site names and hostnames into concise Simplified Chinese names", () => {
    expect(normalizeNewsSourceName("디지털투데이", "https://www.digitaltoday.co.kr/news/articleView.html")).toBe(
      "数字今日"
    );
    expect(normalizeNewsSourceName("Cloudflare Status", "https://www.cloudflarestatus.com/incidents/1")).toBe(
      "Cloudflare 状态页"
    );
    expect(normalizeNewsSourceName(undefined, "https://github.com/openai/codex/releases")).toBe("GitHub 官方");
    expect(normalizeNewsSourceName("OpenAI", "https://openai.com/news/test")).toBe("OpenAI 官方");
    expect(normalizeNewsSourceName("Anthropic", "https://anthropic.com/news/test")).toBe("Anthropic 官方");
    expect(normalizeNewsSourceName("BlockBeats", "https://en.theblockbeats.news/flash/1")).toBe("律动");
    expect(normalizeNewsSourceName("Exmoo", "https://www.exmoo.com/article/1")).toBe("力报");
    expect(normalizeNewsSourceName("卫方智能网络安全资讯平台", "https://www.wafai.cn/1")).toBe("卫方安全");
    expect(normalizeNewsSourceName("Verisq AI", "https://verisq.ai/advisory")).toBe("Verisq 安全");
    expect(normalizeNewsSourceName("VulnCheck", "https://vulncheck.com/advisory")).toBe("VulnCheck 安全");
    expect(normalizeNewsSourceName("X", "https://x.com/OpenAI/status/123")).toBe("@OpenAI（X 平台）");
    expect(normalizeNewsSourceName("@claudedevs", "https://x.com/claudedevs/status/1")).toBe("@claudedevs（X 平台）");
    expect(normalizeNewsSourceName("IT之家 < 文章列表 - 科技", "https://www.ithome.com/0/123.htm")).toBe("IT之家");
    expect(normalizeNewsSourceName("Tech Example -- Latest AI News", "https://example.org/post")).toBe("Tech Example");
    expect(normalizeNewsSourceName("FakeOpenAI", "https://fakeopenai.com/news/post")).toBe("FakeOpenAI");
  });
});
