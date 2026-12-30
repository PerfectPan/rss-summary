import type { RivusToolDescriptor } from "@rivus/agent";

import { createRivusNewsExecutor, newsEditorialPolicy, type RivusNewsBriefOutput } from "./phases.js";

export const RSS_SUMMARY_NEWS_TOOL_ID = "rss-summary/generate-news-brief";
export { newsEditorialPolicy };
export type { RivusNewsBriefOutput };

/** Default news Tool executor supporting both legacy single-phase and two-phase collect/render calls. */
export function createNewsToolExecutor() {
  return createRivusNewsExecutor();
}

export const newsToolDescriptor: Pick<
  RivusToolDescriptor,
  "description" | "digest" | "idempotency" | "inputSchema" | "risk" | "version"
> = {
  description: "Generate a read-only noon or evening Markdown news brief from bounded, configured news searches",
  digest: "sha256:rss-summary-generate-news-brief-v4",

  idempotency: "none",
  inputSchema: {
    additionalProperties: false,
    properties: {
      draft: {
        description:
          "Simplified-Chinese editorial Array<{topicId, headline, summary, sourceName, refs}> produced only from collect evidence; required for render; [] when no worthwhile news",
        items: {
          additionalProperties: false,
          properties: {
            headline: {
              description: "Simplified Chinese declarative sentence, at most 60 characters",
              maxLength: 60,
              type: "string"
            },
            refs: {
              description: "Exact evidence.id values from collect, never URLs",
              items: { type: "string" },
              minItems: 1,
              type: "array"
            },
            sourceName: {
              description: "Concise Simplified Chinese source name, at most 24 characters",
              maxLength: 24,
              type: "string"
            },
            summary: {
              description: "Concise Simplified Chinese summary, at most 120 characters",
              maxLength: 120,
              type: "string"
            },
            topicId: { minLength: 1, type: "string" }
          },
          required: ["topicId", "headline", "summary", "sourceName", "refs"],
          type: "object"
        },
        type: "array"
      },
      edition: { enum: ["noon", "evening"], type: "string" },
      occurrence: {
        description: "Scheduled occurrence as an ISO date-time",
        format: "date-time",
        type: "string"
      },
      phase: { enum: ["collect", "render"], type: "string" },
      reportedUrls: {
        type: "array",
        maxItems: 1000,
        items: { type: "string" },
        description: "URLs confirmed delivered; suppress duplicates during catch-up"
      },
      since: {
        type: "string",
        format: "date-time",
        description: "Optional catch-up start, at most 72 hours before occurrence"
      }
    },
    required: ["edition", "occurrence"],
    type: "object"
  },
  risk: "observe",
  version: "1.2.0"
};
