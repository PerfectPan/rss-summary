import type { NewsSearchHit } from "../value-objects/news.js";

export const newsEditorialPolicy = [
  "全部标题、摘要、来源名必须使用简体中文；外文可靠来源须翻译并重写为简体中文，但保留业界通用英文品牌与模型/技术专名（如 OpenAI、Claude Opus/Sonnet、Gemini Helium、Cloudflare、GitHub、Bun、CVE 编号），不要强行生硬意译或音译；低质量/无关/旧闻直接舍弃；",
  "标题采用陈述句、「主语 + 做了什么 + 一个关键数字或影响」，目标 20–35 字（最多 60 字），禁用问号/感叹号式标题党，不照搬原文或站内栏目名；",
  "摘要用一句干练简体中文交代核心影响或事实（不超过 90 字），不照搬 `# 标题`、`来源:`、`举报`、`浏览数` 等抓取原文噪声；",
  "来源名使用中文常见叫法（如 数字今日、IT之家、网易、至顶网、同花顺、Cloudflare 状态页、GitHub 官方、OpenAI 官方、律动），禁止韩文/日文/纯英文原名与域名后缀；",
  "同一事件的多篇报道必须合并为一条，优先引用一手官方或权威媒体，按主题 maxItems 与总计不超过 8 条筛选；文档页更新、教程文、旧版本回顾、股指行情一律不选；若无值得推送的新闻，返回空数组 []。"
].join("\n");

const blockedDomains = [
  // Tutorial / Q&A / SEO farms
  "w3cschool.cn",
  "w3schools.com",
  "runoob.com",
  "csdn.net",
  "cnblogs.com",
  "jianshu.com",
  "jb51.net",
  "51cto.com",
  "segmentfault.com",
  "geeksforgeeks.org",
  "tutorialspoint.com",
  "javatpoint.com",
  // Software directories / scrapers / outage monitors / stock-quote / foreign low-signal aggregators
  "alternativeto.net",
  "fedia.io",
  "aidr.today",
  "tsecurity.de",
  "toolnavs.com",
  "ai2022.vip",
  "uptimerobot.com",
  "instatus.com",
  "downdetector.com",
  "isitdownrightnow.com",
  "stockanalysis.com",
  "fool.com",
  "poradnikprzedsiebiorcy.pl",
  "mp.ofweek.com",
  // Official documentation hosts (docs updates are not news)
  "docs.aws.amazon.com",
  "docs.github.com",
  "developer.mozilla.org",
  "learn.microsoft.com",
  "docs.python.org",
  "docs.docker.com"
] as const;

const blockedPathPattern = /(?:^|\/)(?:list|tags?|categor(?:y|ies)|archive|is-it-down|quote|stocks?)(?:\/|$)/iu;
const rootSearchPathPattern = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?search(?:\/|$)/iu;
const docPathPattern = /(?:^|\/)(?:docs|documentation|reference|tutorials?|guides?|manual|api-reference)(?:\/|$)/iu;
const releaseNotesAllowPattern = /(?:^|\/)(?:release-notes|changelog)(?:\/|$)/iu;
const githubReleaseTagPattern = /^\/[^/]+\/[^/]+\/releases\/tag\/[^/]+\/?$/iu;
const foreignPathPattern = /(?:^|\/)(?:fr|de|jp|vi|pl)(?:\/|$)/iu;
const listingSearchParams = ["q", "s", "query", "keyword"] as const;

const blockedTitlePatterns = [
  /<\s*文章列表/u,
  /文章列表\s*[-–|]/u,
  /^热榜[（(]/u,
  /Stock Price,\s*Chart\s*&\s*News/iu,
  /^Boosts\s*-/iu,
  /早报[（(]\d+月\d+日[)）]/u
] as const;

export const foreignScriptPattern =
  /[\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Cyrillic}\p{Script=Arabic}]/u;

const staleContentPatterns = [
  /(?:并不是|并非|不是)\s*202\d\s*年(?:发布|推出|上线)/u,
  /而是\s*(?:19\d\d|20(?:0\d|1\d|2[0-4]))\s*年(?:的)?(?:历史)?版本/u,
  /(?:(?:属于|实为|确为|均为|仍为|系|则是|而是[^。！？!?]{0,12})历史版本|往年旧闻|多年前发布)/u
] as const;

const sourceNameRules: ReadonlyArray<{
  namePattern: RegExp;
  domains?: readonly string[];
  name: string;
}> = [
  { namePattern: /디지털투데이|^digitaltoday$/iu, domains: ["digitaltoday.co.kr"], name: "数字今日" },
  { namePattern: /^cloudflare\s*status$/iu, domains: ["cloudflarestatus.com"], name: "Cloudflare 状态页" },
  { namePattern: /^github\b/iu, domains: ["github.com"], name: "GitHub 官方" },
  { namePattern: /^openai\b/iu, domains: ["openai.com"], name: "OpenAI 官方" },
  { namePattern: /^anthropic\b/iu, domains: ["anthropic.com"], name: "Anthropic 官方" },
  { namePattern: /^deepmind\b/iu, domains: ["deepmind.google"], name: "DeepMind 官方" },
  { namePattern: /^google\b/iu, domains: ["blog.google"], name: "谷歌官方" },
  { namePattern: /^blockbeats$/iu, domains: ["theblockbeats.news"], name: "律动" },
  { namePattern: /^exmoo$/iu, domains: ["exmoo.com"], name: "力报" },
  { namePattern: /^36kr$/iu, domains: ["36kr.com"], name: "36氪" },
  { namePattern: /^reuters$/iu, domains: ["reuters.com"], name: "路透社" },
  { namePattern: /^bloomberg$/iu, domains: ["bloomberg.com"], name: "彭博社" },
  { namePattern: /it之家/iu, name: "IT之家" },
  { namePattern: /网易/u, name: "网易" },
  { namePattern: /至顶网/u, name: "至顶网" },
  { namePattern: /同花顺/u, name: "同花顺" },
  { namePattern: /长江商报/u, name: "长江商报" },
  { namePattern: /中财网/u, name: "中财网" },
  { namePattern: /证券之星/u, name: "证券之星" },
  { namePattern: /卫方智能网络安全资讯平台/u, domains: ["wafai.cn"], name: "卫方安全" },
  { namePattern: /^verisq\s*ai$/iu, domains: ["verisq.ai"], name: "Verisq 安全" },
  { namePattern: /^vulncheck$/iu, domains: ["vulncheck.com"], name: "VulnCheck 安全" },
  { namePattern: /^cve\b/iu, domains: ["cve.org"], name: "CVE 官方" },
  { namePattern: /^rapid7$/iu, domains: ["rapid7.com"], name: "Rapid7 安全" }
];

function parseUrlSafely(raw: string): URL | undefined {
  try {
    return new URL(raw);
  } catch {
    return undefined;
  }
}

function hostMatchesDomain(hostname: string, domain: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === domain || lower.endsWith(`.${domain}`);
}

function isBlockedDomain(hostname: string): boolean {
  return blockedDomains.some((domain) => hostMatchesDomain(hostname, domain));
}

function isBlockedUrl(parsed: URL): boolean {
  if (isBlockedDomain(parsed.hostname)) {
    return true;
  }
  if (parsed.hash.toLowerCase().includes("comment")) {
    return true;
  }
  const path = parsed.pathname;
  if (
    blockedPathPattern.test(path) &&
    !(hostMatchesDomain(parsed.hostname, "github.com") && githubReleaseTagPattern.test(path))
  ) {
    return true;
  }
  const hasListingQuery = listingSearchParams.some((param) => parsed.searchParams.has(param));
  if (parsed.searchParams.has("sc_word")) {
    return true;
  }
  if (
    rootSearchPathPattern.test(path) ||
    ((path === "/" || /(?:^|\/)search(?:\/|$)/iu.test(path)) && hasListingQuery)
  ) {
    return true;
  }
  if (docPathPattern.test(path) && !releaseNotesAllowPattern.test(path)) {
    return true;
  }
  if (foreignPathPattern.test(path) || parsed.searchParams.get("lang")?.toLowerCase() === "vi") {
    return true;
  }
  return false;
}

/** Reject low-signal sources, listing/doc pages, foreign scripts, and self-declared stale releases. */
export function qualityRejectionReason(
  hit: Pick<NewsSearchHit, "url" | "title" | "summary" | "snippet" | "siteName">
): "low-quality-source" | "stale-content" | undefined {
  const parsed = parseUrlSafely(hit.url.trim());
  if (parsed && isBlockedUrl(parsed)) {
    return "low-quality-source";
  }
  const title = hit.title.trim();
  if (foreignScriptPattern.test(title) || blockedTitlePatterns.some((pattern) => pattern.test(title))) {
    return "low-quality-source";
  }
  const text = [title, hit.summary, hit.snippet].filter(Boolean).join(" ");
  if (staleContentPatterns.some((pattern) => pattern.test(text))) {
    return "stale-content";
  }
  return undefined;
}

function stripSourceNoise(raw: string): string {
  return raw
    .replace(/<\s*文章列表.*$/u, "")
    .replace(/\s+--\s+.*$/u, "")
    .replace(/\s+-\s+.{6,}$/u, "")
    .trim();
}

function extractSocialHandle(siteName: string | undefined, parsed: URL | undefined): string | undefined {
  const fromSite = siteName?.match(/@[A-Za-z0-9_]{1,30}/u)?.[0];
  if (fromSite) {
    return fromSite;
  }
  const seg = parsed?.pathname.split("/").filter(Boolean)[0];
  if (seg && /^[A-Za-z0-9_]{1,30}$/u.test(seg) && !["search", "explore", "home", "i"].includes(seg.toLowerCase())) {
    return `@${seg}`;
  }
  return undefined;
}

/** Normalize foreign or noisy site names and hostnames into concise Simplified Chinese labels. */
export function normalizeNewsSourceName(siteName: string | undefined, url: string): string {
  const parsed = parseUrlSafely(url.trim());
  const hostname = parsed?.hostname.toLowerCase().replace(/^www\./u, "") ?? "";
  const cleaned = siteName ? stripSourceNoise(siteName) : "";

  if (hostname === "x.com" || hostname.endsWith(".x.com") || cleaned === "X") {
    const handle = extractSocialHandle(cleaned, parsed);
    return handle ? `${handle}（X 平台）` : "X 平台";
  }

  for (const rule of sourceNameRules) {
    if (
      (cleaned && rule.namePattern.test(cleaned)) ||
      (hostname && rule.domains?.some((domain) => hostMatchesDomain(hostname, domain)))
    ) {
      return rule.name;
    }
  }

  return cleaned || hostname;
}
