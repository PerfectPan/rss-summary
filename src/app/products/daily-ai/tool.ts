import type { RivusToolDescriptor } from "@rivus/agent";
import { Option, Schema } from "effect";

import { createDailyAiDeliveryReceipt, saveDailyAiDiagnostics } from "../../../delivery/index.js";
import {
  buildDailyAiDigest,
  dailyAiCategories,
  dailyAiCategoryDefinitions,
  dailyAiReasonMaxLength
} from "../../../editorial/index.js";
import { omitUndefined } from "../../../kernel/index.js";
import { dailyAiView } from "../../render/layouts/daily-ai.js";
import { renderViewMarkdown } from "../../render/markdown.js";
import { resolveCachedCollection } from "../shared/phases.js";
import { generateDailyAiDigest, type DailyAiDigestResult } from "./flow.js";

export const RSS_SUMMARY_DAILY_AI_TOOL_ID = "rss-summary/generate-daily-ai-digest";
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

export const dailyAiToolDescriptor: Pick<
  RivusToolDescriptor,
  "description" | "digest" | "idempotency" | "inputSchema" | "risk" | "version"
> = {
  description: "Generate a source-grounded Daily AI Digest for the rolling 24 hours before the occurrence",
  digest: "sha256:rss-summary-generate-daily-ai-digest-v10",

  idempotency: "none",
  inputSchema: {
    additionalProperties: false,
    properties: {
      draft: {
        description:
          "Editorial Array<{category, headline, refs, reason?}> produced only from collect evidence; required for render; [] when no meaningful updates",
        items: {
          additionalProperties: false,
          properties: {
            category: { enum: [...dailyAiCategories], type: "string" },
            headline: { description: "At most 90 characters", maxLength: 90, type: "string" },
            reason: {
              description: `Optional brief rationale for the chosen category (at most ${dailyAiReasonMaxLength} characters; longer values are truncated in diagnostics and omitted from rendered output)`,
              type: "string"
            },
            refs: {
              description: "Exact evidence.id values from collect, never URLs",
              items: { type: "string" },
              minItems: 1,
              type: "array"
            }
          },
          required: ["category", "headline", "refs"],
          type: "object"
        },
        type: "array"
      },
      occurrence: { format: "date-time", type: "string" },
      phase: { enum: ["collect", "render"], type: "string" }
    },
    required: ["occurrence", "phase"],
    type: "object"
  },
  risk: "observe",
  version: "1.6.0"
};

export type RivusDailyAiToolResult =
  | {
      phase: "collect";
      day: string;
      windowLabel: string;
      generatedAt: string;
      evidence: DailyAiDigestResult["evidence"];
      warnings: string[];
      sourceAudit: {
        xAccounts: DailyAiDigestResult["sourceAudit"]["xAccounts"];
        xSession?: DailyAiDigestResult["sourceAudit"]["xSession"];
        industry?: Pick<NonNullable<DailyAiDigestResult["sourceAudit"]["industry"]>, "counts" | "sources">;
      };
      editorialContract: {
        categories: readonly string[];
        itemTarget: string;
        outputShape: string;
        selectionPolicy: string;
      };
    }
  | (Pick<DailyAiDigestResult, "day" | "windowLabel" | "generatedAt" | "warnings" | "deliveryReceipt"> & {
      phase: "render";
      itemCount: number;
      markdown: string;
      audit: Pick<DailyAiDigestResult["audit"], "editorialIssues">;
    });

type DailyAiExecutorDependencies = {
  collect?: (value: unknown) => Promise<DailyAiDigestResult>;
  saveDiagnostics?: (snapshot: Parameters<typeof saveDailyAiDiagnostics>[0]) => Promise<void>;
};

const decodeInputRecord = Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.Unknown));
const decodeString = Schema.decodeUnknownOption(Schema.String);

function parseToolInput(value: unknown): {
  occurrence: string;
  phase: "collect" | "render";
  draft?: unknown;
} {
  const decoded = decodeInputRecord(value);
  if (Option.isNone(decoded)) {
    throw new Error("Daily AI Tool input must be an object.");
  }
  const record = decoded.value;
  const occurrence = decodeString(record.occurrence);
  if (Option.isNone(occurrence) || !Number.isFinite(Date.parse(occurrence.value))) {
    throw new Error("occurrence must be a valid date-time.");
  }
  if (record.phase !== "collect" && record.phase !== "render") {
    throw new Error("phase must be collect or render.");
  }
  return { occurrence: occurrence.value, phase: record.phase, draft: record.draft };
}

/** @internal */
export function createRivusDailyAiDigestExecutor(
  dependencies: DailyAiExecutorDependencies = {}
): (value: unknown) => Promise<RivusDailyAiToolResult> {
  const collect = dependencies.collect ?? generateDailyAiDigest;
  const saveDiagnostics = dependencies.saveDiagnostics ?? saveDailyAiDiagnostics;
  const cache = new Map<string, DailyAiDigestResult>();

  return async (value) => {
    const input = parseToolInput(value);
    const collected = await resolveCachedCollection(
      cache,
      input.occurrence,
      input.phase === "collect",
      () => collect({ occurrence: input.occurrence }),
      (result) => saveDiagnostics({ occurrence: input.occurrence, phase: "collect", result })
    );
    if (input.phase === "collect") {
      return {
        phase: "collect",
        day: collected.day,
        windowLabel: collected.windowLabel,
        generatedAt: collected.generatedAt,
        evidence: collected.evidence,
        warnings: collected.warnings,
        sourceAudit: omitUndefined({
          xAccounts: collected.sourceAudit.xAccounts,
          xSession: collected.sourceAudit.xSession,
          industry: collected.sourceAudit.industry
            ? {
                counts: collected.sourceAudit.industry.counts,
                sources: collected.sourceAudit.industry.sources
              }
            : undefined
        }),
        editorialContract: {
          categories: dailyAiCategories,
          itemTarget: "No fixed item count; select meaningful changes, never fill a quota",
          outputShape: "Array<{category, headline, refs, reason?}>",
          selectionPolicy: dailyAiEditorialPolicy
        }
      };
    }

    const digest = buildDailyAiDigest(collected.evidence, { draft: input.draft });
    const result = {
      ...collected,
      ...digest,
      deliveryReceipt: createDailyAiDeliveryReceipt(
        input.occurrence,
        digest.items.flatMap(({ refs }) => refs)
      )
    };
    await saveDiagnostics({ occurrence: input.occurrence, phase: "render", result });
    cache.delete(input.occurrence);
    return {
      day: result.day,
      windowLabel: result.windowLabel,
      generatedAt: result.generatedAt,
      warnings: result.warnings,
      deliveryReceipt: result.deliveryReceipt,
      audit: { editorialIssues: result.audit.editorialIssues },
      phase: "render",
      itemCount: result.items.length,
      markdown: renderViewMarkdown(
        dailyAiView({
          day: result.day,
          windowLabel: result.windowLabel,
          items: result.items,
          evidence: result.evidence,
          warnings: result.warnings
        })
      )
    };
  };
}

/** Default executor: the two-phase protocol with diagnostics snapshots. */
export function createDailyAiToolExecutor() {
  return createRivusDailyAiDigestExecutor();
}
