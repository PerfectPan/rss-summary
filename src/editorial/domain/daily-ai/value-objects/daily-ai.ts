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

/** Authoritative inclusion and exclusion boundaries for the seven Daily AI categories. */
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

export function cleanDailyAiTitle(title: string): string {
  return title
    .replace(/\s+/gu, " ")
    .trim()
    .replace(/[。.!！]+$/u, "");
}
