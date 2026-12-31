import {
  NewsDraftValidationError,
  newsEditorialPolicy,
  projectNewsEvidencePool,
  validateNewsEditorialDraft,
  type NewsEditorialIssue,
  type NewsEvidence,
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
