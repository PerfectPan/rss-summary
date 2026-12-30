import {
  NewsDraftValidationError,
  normalizeNewsSourceName,
  validateNewsEditorialDraft,
  type NewsEditorialIssue,
  type NewsEvidence,
  type NewsStory,
  type SelectedNewsStory
} from "../../../editorial/index.js";
import { omitUndefined } from "../../../kernel/index.js";
import { newsView } from "../../render/layouts/news.js";
import { renderViewMarkdown } from "../../render/markdown.js";
import { runPluginEffect } from "../../runtime.js";
import { cacheKey, parsePhaseInput, resolveCachedCollection } from "../shared/phases.js";
import {
  collectRivusNewsBrief,
  generateRivusNewsBrief,
  type CollectedRivusNewsBrief,
  type RivusNewsBriefOutput,
  type RivusNewsBriefResult
} from "./flow.js";

export type { RivusNewsBriefOutput };

export const newsEditorialPolicy = [
  "全部标题、摘要、来源名必须使用简体中文；外文可靠来源须翻译并重写为简体中文，但保留业界通用英文品牌与模型/技术专名（如 OpenAI、Claude Opus/Sonnet、Gemini Helium、Cloudflare、GitHub、Bun、CVE 编号），不要强行生硬意译或音译；低质量/无关/旧闻直接舍弃；",
  "标题采用陈述句、「主语 + 做了什么 + 一个关键数字或影响」，目标 20–35 字（最多 60 字），禁用问号/感叹号式标题党，不照搬原文或站内栏目名；",
  "摘要用一句干练简体中文交代核心影响或事实（不超过 90 字），不照搬 `# 标题`、`来源:`、`举报`、`浏览数` 等抓取原文噪声；",
  "来源名使用中文常见叫法（如 数字今日、IT之家、网易、至顶网、同花顺、Cloudflare 状态页、GitHub 官方、OpenAI 官方、律动），禁止韩文/日文/纯英文原名与域名后缀；",
  "同一事件的多篇报道必须合并为一条，优先引用一手官方或权威媒体，按主题 maxItems 与总计不超过 8 条筛选；文档页更新、教程文、旧版本回顾、股指行情一律不选；若无值得推送的新闻，返回空数组 []。"
].join("\n");

function withNewsMarkdown(result: RivusNewsBriefResult): RivusNewsBriefOutput {
  return {
    ...result,
    markdown: renderViewMarkdown(
      newsView({
        day: result.day,
        edition: result.edition,
        generatedAt: result.generatedAt,
        stories: result.stories,
        topics: result.topics,
        warnings: result.warnings,
        sourceStatus: result.sourceStatus,
        windowLabel: result.windowLabel,
        timezoneOffset: process.env.FEED_TIMEZONE_OFFSET ?? "+08:00"
      })
    )
  };
}

/** Legacy single-phase news Tool executor: run the brief flow and attach rendered Markdown. */
async function executeNewsBrief(input: unknown): Promise<RivusNewsBriefOutput> {
  return withNewsMarkdown(await runPluginEffect(generateRivusNewsBrief(input)));
}

export type RivusNewsToolResult =
  | (Pick<
      RivusNewsBriefResult,
      "day" | "edition" | "windowLabel" | "generatedAt" | "warnings" | "sourceStatus" | "topics"
    > & {
      phase: "collect";
      evidence: NewsEvidence[];
      editorialContract: {
        outputShape: "Array<{topicId, headline, summary, sourceName, refs}>";
        maxItems: 8;
        selectionPolicy: string;
      };
    })
  | (Pick<
      RivusNewsBriefResult,
      | "day"
      | "edition"
      | "generatedAt"
      | "windowLabel"
      | "itemCount"
      | "warnings"
      | "sourceStatus"
      | "stories"
      | "topics"
    > & {
      phase: "render";
      editorialIssues: NewsEditorialIssue[];
      markdown: string;
    });

type NewsExecutorDependencies = {
  collect?: (value: unknown) => Promise<CollectedRivusNewsBrief>;
  generate?: (value: unknown) => Promise<RivusNewsBriefOutput>;
};

const maxNewsEvidenceItems = 24;

function authorityTierForRank(rank: number): NewsEvidence["authorityTier"] {
  if (rank <= 1) {
    return "official";
  }
  if (rank <= 2) {
    return "authoritative";
  }
  return "unrated";
}

function projectNewsEvidencePool(candidates: readonly NewsStory[]): {
  evidence: NewsEvidence[];
  candidateById: Map<string, NewsStory>;
} {
  const counts = new Map<string, number>();
  const evidence: NewsEvidence[] = [];
  const candidateById = new Map<string, NewsStory>();
  for (const story of candidates.slice(0, maxNewsEvidenceItems)) {
    let suffix = counts.get(story.id) ?? 1;
    let id = story.id;
    while (candidateById.has(id)) {
      suffix += 1;
      id = `${story.id}#${suffix}`;
    }
    counts.set(story.id, suffix);
    candidateById.set(id, story);
    evidence.push({
      id,
      title: story.title,
      url: story.canonicalUrl,
      publishTime: story.publishTime,
      summary: story.summary,
      siteName: story.siteName,
      suggestedSourceName: normalizeNewsSourceName(story.siteName, story.canonicalUrl),
      topicIds: story.topicIds,
      score: story.score,
      authorityTier: authorityTierForRank(story.authInfoLevel)
    });
  }
  return { evidence, candidateById };
}

/** Two-phase news Tool executor with legacy single-phase fallback when `phase` is omitted. */
export function createRivusNewsExecutor(
  dependencies: NewsExecutorDependencies = {}
): (value: unknown) => Promise<RivusNewsToolResult | RivusNewsBriefOutput> {
  const collect = dependencies.collect ?? ((request) => runPluginEffect(collectRivusNewsBrief(request)));
  const generate = dependencies.generate ?? executeNewsBrief;
  const cache = new Map<string, CollectedRivusNewsBrief>();

  return async (value) => {
    const { phase, request, record } = parsePhaseInput(value, "News Tool", ["collect", "render"], false);
    if (!phase) {
      return generate(request);
    }
    const key = cacheKey(request);
    const collected = await resolveCachedCollection(cache, key, phase === "collect", () => collect(request));
    const { evidence, candidateById } = projectNewsEvidencePool(collected.candidates);
    if (phase === "collect") {
      return omitUndefined({
        phase: "collect" as const,
        day: collected.result.day,
        edition: collected.result.edition,
        windowLabel: collected.result.windowLabel,
        generatedAt: collected.result.generatedAt,
        warnings: collected.result.warnings,
        sourceStatus: collected.result.sourceStatus || undefined,
        topics: collected.result.topics,
        evidence,
        editorialContract: {
          outputShape: "Array<{topicId, headline, summary, sourceName, refs}>" as const,
          maxItems: 8 as const,
          selectionPolicy: newsEditorialPolicy
        }
      });
    }

    const validated = validateNewsEditorialDraft(record.draft, evidence, collected.result.topics);
    if (validated.items.length === 0 && validated.issues.length > 0) {
      throw new NewsDraftValidationError(validated.issues);
    }

    const evidenceById = new Map(evidence.map((item) => [item.id, item]));
    const stories: SelectedNewsStory[] = validated.items.map((item) => {
      const primary = evidenceById.get(item.refs[0]!)!;
      const source = candidateById.get(item.refs[0]!)!;
      return {
        ...source,
        title: item.headline,
        summary: item.summary,
        siteName: item.sourceName,
        canonicalUrl: primary.url,
        publishTime: primary.publishTime,
        selectedTopicId: item.topicId
      };
    });

    if (validated.issues.length === 0) {
      cache.delete(key);
    }
    return omitUndefined({
      phase: "render" as const,
      day: collected.result.day,
      edition: collected.result.edition,
      generatedAt: collected.result.generatedAt,
      windowLabel: collected.result.windowLabel,
      itemCount: stories.length,
      warnings: collected.result.warnings,
      sourceStatus: collected.result.sourceStatus || undefined,
      stories,
      topics: collected.result.topics,
      editorialIssues: validated.issues,
      markdown: renderViewMarkdown(
        newsView({
          day: collected.result.day,
          edition: collected.result.edition,
          generatedAt: collected.result.generatedAt,
          stories,
          topics: collected.result.topics,
          warnings: collected.result.warnings,
          sourceStatus: collected.result.sourceStatus,
          windowLabel: collected.result.windowLabel,
          timezoneOffset: process.env.FEED_TIMEZONE_OFFSET ?? "+08:00"
        })
      )
    });
  };
}
