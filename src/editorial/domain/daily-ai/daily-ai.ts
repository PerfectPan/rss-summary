import { calendarDayAtOffset, parseOffsetMilliseconds } from "../../../kernel/index.js";

export const dailyAiCategories = [
  "概览/要闻",
  "额度重置",
  "模型发布",
  "开发生态",
  "产品应用",
  "行业动态",
  "技术与洞察"
] as const;

export type DailyAiCategory = (typeof dailyAiCategories)[number];

export const dailyAiReasonMaxLength = 240;

/** Authoritative inclusion and exclusion boundaries for the seven Daily AI categories.
 * @internal
 */
export const dailyAiCategoryDefinitions: Readonly<Record<DailyAiCategory, string>> = {
  "概览/要闻":
    "用于提炼当日 1–3 条最具影响力的头条级动态（如重要新模型发布、头部厂商核心产品能力、重大安全/对齐评估或全行业级事件）；无明显头条级动态时留空，不作普通动态兜底。",
  额度重置:
    "AI 模型、Coding Agent 或订阅服务的用量/额度重置、限额清零与重置时间/进度公告（含官方账号及产品负责人如 OpenAI Codex 负责人 @thsottiaux 发布的简短重置或二次重置通知）；不含常规订阅方案、永久性定价调整或平台常规配额规则变更。",
  模型发布:
    "新模型、新版本/新 checkpoint、开放权重或首次开放的新模型预览（含通过官方公告、客户端 release notes 或第三方平台公布的新模型），只要核心事件是新模型出现或开放即归本栏，预览须标明预览。headline 必须以模型为主语，聚焦模型定位、能力、规格、上下文或价格等本体信息，不得把客户端默认切换或平台接入写成主体；不含已有模型的客户端默认变更或平台接入。",
  开发生态:
    "面向开发者的工具链、接入平台与基础设施更新，包括 CLI/IDE/Coding Agent、SDK 与 API 行为变更、仅涉及已有模型的客户端默认切换或第三方平台接入/配额调整、云/CI 基础设施及推理训练框架；不含用量/额度重置公告。",
  产品应用:
    "面向终端用户或企业业务场景的 AI 应用产品与服务更新，包括交互产品功能、常规订阅/配额方案与隐私选项；不含用量/额度重置公告，也不含面向开发者的工具链、API 或基础设施变更。",
  行业动态:
    "公司、商业与治理层面的行业事件，包括融资并购、战略合作、机构级计划或安全治理试点、监管合规与组织人事变动；不含单品订阅促销、纯技术研究或开发工具更新。",
  技术与洞察:
    "研究论文、评测基准、安全与对齐披露、算法/系统架构复盘，以及研究者与核心开发者的实质性技术观点；不含一般云基础设施或开发平台功能发布。"
};

export const dailyAiEditorialPolicy = [
  "按用户影响筛选和排序，不设固定条数目标；优先模型能力、产品功能、研究结论、价格与安全变化，不凑数。",
  "七大栏目准入与边界（按事件核心归类；只要核心是新模型出现或开放就归「模型发布」，用量/额度重置通知归「额度重置」，其余归入最具体栏目）：",
  ...dailyAiCategories.map((category) => `- ${category}：${dailyAiCategoryDefinitions[category]}`),
  "「模型发布」写作与合并要求：即使新模型信息来自客户端 release notes 或第三方平台公告，headline 仍须以模型为主语，先交代模型本身（名称、定位、能力、规格、上下文、价格或预览状态），不要把「某客户端设为默认」「某平台接入」当作主体；若多条证据指向同一新模型，合并为一条并汇集所有支持来源。同一份 release notes 既有新模型又有客户端变更时，仍合并为一条归入「模型发布」，以模型信息为主，客户端变更可略去或附带一句。「模型发布」以模型首次公开为准；第三方推理框架或平台的「已支持/适配某模型」文章，如果模型本体不是当天新发布的，归入「开发生态」。",
  "典型错栏与写法反例：把新模型发布写成客户端默认变更或平台接入（如写成「某 CLI 将新模型设为默认」或「某平台接入新模型」）→ 应归「模型发布」并以新模型为主语重写；仅涉及已有模型的客户端默认切换、第三方平台接入或配额调整 → 开发生态，非模型发布；开发者 API 行为或 CLI 功能变更 → 开发生态，非产品应用；云容器配额或 CI 鉴权等平台功能 → 开发生态，非技术与洞察；单品常规订阅方案 → 产品应用，非行业动态；用量/额度重置或二次重置通知 → 额度重置，非产品应用或开发生态。",
  "CLI 和开发工具的 alpha、beta、preview、rc、nightly 若只有版本号、构建号或发布日期，直接跳过；正式版若同样没有具体变化也跳过。预发布仅在证据明确支持重要功能、安全修复或破坏性变化时保留，并标明预发布。",
  "AI 模型、产品、研究与安全候选充足时，跳过与 AI 无关的纯云基础设施、WAF/网络规则或单个密钥扫描检测器等 DevOps 变更日志，避免稀释日报信噪比。",
  "同一工具的多个版本、同一份 release notes 或同一条 evidence 必须合并为一条，只提炼最重要的具体变化，不得拆成多条占满日报。",
  "每条 headline 用一句精炼表述，按「主语 + 做了什么 + 一个关键数字或影响」写作，目标 20–35 字（硬上限 90 字）；避免用「并」「同时」堆砌次要从句，不写实现细节、内部 API 名称/字段或次要参数。不能只写发布了某版本，也不能从版本号推测功能。",
  `每条可附可选短字段 reason（${dailyAiReasonMaxLength} 字以内，简述归入该栏的依据，仅写入本地诊断日志，不会渲染输出）。`,
  "refs 必须逐字使用 evidence.id，不要使用 URL 或自行编造引用。",
  "X 内容经 Grok 整理；保留作者归属（如「@handle 称」），不将个人说法改写成已确认事实，也不要在标题末尾重复标注「未独立核验」或「未经独立核验」。发布时间不等于事件发生时间；旧事件的新转发不能写成今日新发布。",
  "重点关注 @thsottiaux（OpenAI Codex 负责人）关于额度/用量重置的发言：其 X 回复或引用帖常简短提及「重置」「第二次重置」「reset」及预计落地时间，摘要中可能未出现「Codex」或「额度」字样；凡涉及重置时间、进度或批次的通知均须收录并归入「额度重置」（不同重置批次或时间节点的通知不要遗漏），切勿因篇幅短或缺少背景上下文当成闲聊跳过；写作时保留「@thsottiaux 称」并仅陈述 evidence 中出现的时间、进度与次序，不擅自补写 evidence 未出现的字词。该账号的节日问候、日常寒暄或与重置无关的普通短回复仍应跳过。",
  "若全部候选都没有值得推送的变化，返回空数组 []；不要为避免空结果而选入低信息量条目。"
].join("\n");

type DailyAiSourceTier = "official" | "authoritative" | "aggregator" | "unverified";

export type DailyAiEvidence = {
  id: string;
  title: string;
  url: string;
  publishedAt: string;
  excerpt: string;
  tier: DailyAiSourceTier;
  sourceName: string;
  topicId?: string;
};

export type DailyAiXPost = {
  readonly id: string;
  readonly author: string;
  readonly title: string;
  readonly url: string;
  readonly publishedAt: string;
  readonly summary: string;
};

export type DailyAiWindow = {
  day: string;
  since: number;
  until: number;
  window: { since: string; until: string };
  windowLabel: string;
};

export type DailyAiEditorialItem = {
  category: DailyAiCategory;
  headline: string;
  refs: string[];
  reason?: string;
};

export type DailyAiDecision = {
  evidenceIds: string[];
  status: "selected" | "filtered" | "merged";
  reason: string;
};

type DailyAiEditorialIssueReason =
  | "invalid-draft"
  | "invalid-item"
  | "invalid-category"
  | "invalid-headline"
  | "unknown-reference";

export type DailyAiEditorialIssue = {
  index: number;
  refs: string[];
  reason: DailyAiEditorialIssueReason;
  message: string;
};

export type DailyAiEditorialValidation = {
  items: DailyAiEditorialItem[];
  issues: DailyAiEditorialIssue[];
};

export type DailyAiDigest = {
  evidence: DailyAiEvidence[];
  items: DailyAiEditorialItem[];
  audit: { decisions: DailyAiDecision[]; editorialIssues: DailyAiEditorialIssue[] };
};

export class DailyAiDraftValidationError extends Error {
  readonly code = "DAILY_AI_DRAFT_VALIDATION_FAILED";

  constructor(readonly issues: readonly DailyAiEditorialIssue[]) {
    super("Daily AI editorial draft must contain at least one valid item");
    this.name = "DailyAiDraftValidationError";
  }
}

export function cleanDailyAiTitle(title: string): string {
  return title
    .replace(/\s+/gu, " ")
    .trim()
    .replace(/[。.!！]+$/u, "");
}

function formatInstant(instant: number, timezoneOffset: string): string {
  return new Date(instant + parseOffsetMilliseconds(timezoneOffset)).toISOString().slice(0, 16).replace("T", " ");
}

function formatWindowLabel(since: number, until: number, timezoneOffset: string): string {
  return `${formatInstant(since, timezoneOffset)}–${formatInstant(until, timezoneOffset)} ${timezoneOffset}`;
}

export function resolveDailyAiWindow(occurrence: string, timezoneOffset: string): DailyAiWindow {
  const until = Date.parse(occurrence);
  if (!Number.isFinite(until)) {
    throw new Error("occurrence must be a valid date-time.");
  }
  const since = until - 24 * 60 * 60 * 1000;
  return {
    day: calendarDayAtOffset(occurrence, timezoneOffset),
    since,
    until,
    window: {
      since: new Date(since).toISOString(),
      until: new Date(until).toISOString()
    },
    windowLabel: formatWindowLabel(since, until, timezoneOffset)
  };
}

export function isWithinDailyAiWindow(publishedAt: string, since: number, until: number): boolean {
  const instant = Date.parse(publishedAt);
  return Number.isFinite(instant) && instant >= since && instant < until;
}

export function xPostEvidence(posts: readonly DailyAiXPost[]): DailyAiEvidence[] {
  return posts.map((post) => ({
    id: `x:${post.id}`,
    title: cleanDailyAiTitle(post.title),
    url: post.url,
    publishedAt: post.publishedAt,
    excerpt: post.summary,
    tier: "unverified",
    sourceName: `@${post.author} · X（Grok 整理）`
  }));
}

/** Source exclusion before a fetch: an arXiv host or a paper tag marks the source. */
export function isDailyAiPaperSource(source: { url: string; tags: readonly string[] }): boolean {
  const hostname = new URL(source.url).hostname;
  return (
    hostname === "arxiv.org" ||
    hostname.endsWith(".arxiv.org") ||
    source.tags.some((tag) => {
      const normalized = tag.toLowerCase();
      return normalized === "papers" || normalized === "academic";
    })
  );
}
