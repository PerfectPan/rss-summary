import { runPluginEffect } from "../../runtime.js";
import { buildIndustryDocument, type IndustryBriefDocument } from "../shared/industry.js";
import { createDailyAiDeliveryReceipt, type DailyAiDeliveryReceipt } from "../../../delivery/index.js";
import { collectXAccountPosts, type XAccountPosts } from "../../../integrations/grok/index.js";
import { collectHubModels, type HubModelCollection } from "../../../integrations/hugging-face/index.js";
import {
  buildDailyAiDigest,
  industryEvidence,
  isDailyAiPaperSource,
  isWithinDailyAiWindow,
  resolveDailyAiWindow,
  xPostEvidence,
  type DailyAiDigest
} from "../../../editorial/index.js";
import { Option } from "effect";

import { omitUndefined } from "../../../kernel/index.js";
import { loadEnvConfig } from "../../config/env.js";
import { decodeToolString, requireToolInput } from "../shared/tool.js";

export type DailyAiDigestResult = DailyAiDigest & {
  day: string;
  windowLabel: string;
  generatedAt: string;
  warnings: string[];
  sourceAudit: {
    xAccounts: XAccountPosts["audit"];
    xSession?: XAccountPosts["session"];
    huggingFace?: HubModelCollection["audit"];
    industry?: NonNullable<IndustryBriefDocument["audit"]>;
  };
  deliveryReceipt: DailyAiDeliveryReceipt;
};

type DailyAiWindow = { since: string; until: string };

type DailyAiDigestDependencies = {
  env?: NodeJS.ProcessEnv;
  industry?: (window: DailyAiWindow, env: NodeJS.ProcessEnv) => Promise<IndustryBriefDocument>;
  xAccounts?: (
    value: { since: string; until: string; handles: string[] },
    options: { env: NodeJS.ProcessEnv; now?: () => Date }
  ) => Promise<XAccountPosts>;
  now?: () => Date;
  draft?: unknown;
};

async function defaultIndustry(window: DailyAiWindow, env: NodeJS.ProcessEnv): Promise<IndustryBriefDocument> {
  const timezoneOffset = env.FEED_TIMEZONE_OFFSET ?? "+08:00";
  const base = await runPluginEffect(loadEnvConfig(env));
  const config = {
    ...base,
    since: window.since,
    until: window.until,
    timezoneOffset,
    dryRun: true
  };
  return runPluginEffect(
    buildIndustryDocument({
      ...config,
      // Daily AI cannot publish paper candidates, so exclude their sources before fetching.
      industrySources: config.industrySources.filter((source) => !isDailyAiPaperSource(source))
    })
  );
}

const defaultDailyAiXHandles =
  "ClaudeDevs,OpenAIDevs,thsottiaux,bcherny,Sam_McCandlish,OfficialLoganK,mitchellh,Shijie_MiniMax,SpaceXSI,elonmusk";

function parseInput(value: unknown): { occurrence: string } {
  const record = requireToolInput(value, "Daily AI");
  const occurrence = decodeToolString(record.occurrence);
  if (Option.isNone(occurrence) || !Number.isFinite(Date.parse(occurrence.value))) {
    throw new Error("occurrence must be a valid date-time.");
  }
  return { occurrence: occurrence.value };
}

export async function generateDailyAiDigest(
  value: unknown,
  dependencies: DailyAiDigestDependencies = {}
): Promise<DailyAiDigestResult> {
  const input = parseInput(value);
  const env = dependencies.env ?? process.env;
  const timezoneOffset = env.FEED_TIMEZONE_OFFSET ?? "+08:00";
  const { day, since, until, window, windowLabel } = resolveDailyAiWindow(Date.parse(input.occurrence), timezoneOffset);
  const handles = (env.DAILY_AI_X_HANDLES ?? defaultDailyAiXHandles)
    .split(",")
    .map((handle) => handle.trim())
    .filter(Boolean);
  const xAccounts = await (
    dependencies.xAccounts ??
    ((value: Parameters<typeof collectXAccountPosts>[0], options: Parameters<typeof collectXAccountPosts>[1]) =>
      runPluginEffect(collectXAccountPosts(value, options)))
  )({ ...window, handles }, { env, now: dependencies.now });
  const [official, models] = await Promise.all([
    (dependencies.industry ?? defaultIndustry)(window, env),
    env.DAILY_AI_HF_MODELS === "0" ? undefined : collectHubModels(since, until)
  ]);
  const evidence = xPostEvidence(xAccounts.posts)
    .concat(industryEvidence(official.candidates), models?.evidence ?? [])
    .filter(({ publishedAt }) => isWithinDailyAiWindow(Date.parse(publishedAt), since, until));
  const digest = buildDailyAiDigest(evidence, { draft: dependencies.draft });
  if (digest.evidence.length === 0) {
    throw new Error("Daily AI digest has no usable evidence from subscribed X accounts, official sources or models.");
  }
  const failedOfficial = official.audit?.sources.filter(({ status }) => status !== "ok") ?? [];
  const warnings =
    failedOfficial.length > 0 ? [`部分官方来源暂不可用：${failedOfficial.map(({ name }) => name).join("、")}`] : [];
  if (models?.audit.status === "failed") {
    warnings.push("Hugging Face 模型列表暂不可用");
  }
  return {
    ...digest,
    day,
    windowLabel,
    generatedAt: (dependencies.now ?? (() => new Date()))().toISOString(),
    warnings,
    sourceAudit: omitUndefined({
      xAccounts: xAccounts.audit,
      xSession: xAccounts.session,
      huggingFace: models?.audit,
      industry: official.audit
    }),
    deliveryReceipt: createDailyAiDeliveryReceipt(
      input.occurrence,
      digest.items.flatMap(({ refs }) => refs)
    )
  };
}
