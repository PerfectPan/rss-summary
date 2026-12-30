import * as rivusAgent from "@rivus/agent";
import {
  RIVUS_PLUGIN_API_VERSION,
  type RivusAutomationTemplate,
  type RivusPlugin,
  type RivusPluginRegistry
} from "@rivus/agent";

import { omitUndefined } from "../../kernel/index.js";
import { products } from "../products/index.js";
import {
  generateRivusIndustryBrief,
  RSS_SUMMARY_INDUSTRY_TOOL_ID,
  type RivusIndustryBriefResult
} from "../products/frontier/tool.js";
import { createNewsToolExecutor, RSS_SUMMARY_NEWS_TOOL_ID, type RivusNewsBriefOutput } from "../products/news/tool.js";
import {
  createSubscriptionsToolExecutor,
  RSS_SUMMARY_TOOL_ID,
  type RivusDigestResult
} from "../products/subscriptions/tool.js";
import { createDailyAiToolExecutor, RSS_SUMMARY_DAILY_AI_TOOL_ID } from "../products/daily-ai/tool.js";
import { createArticleResearchExecutor, type RivusArticleResearchResult } from "../products/research/tool.js";
import { RSS_SUMMARY_RESEARCH_TOOL_ID } from "../products/shared/tool-ids.js";
import { RSS_SUMMARY_SYSTEM_PROMPT } from "./profile.js";

export const RSS_SUMMARY_PROFILE_ID = "rss-digest";

type RssSummaryPluginDependencies = {
  generateDigest?: (input: unknown) => Promise<RivusDigestResult>;
  generateNewsBrief?: (input: unknown) => Promise<RivusNewsBriefOutput>;
  generateIndustryBrief?: (input: unknown) => Promise<RivusIndustryBriefResult>;
  generateDailyAiDigest?: (input: unknown) => Promise<RivusDailyAiToolResult>;
  researchArticle?: (input: unknown) => Promise<RivusArticleResearchResult>;
};

type RivusDailyAiToolResult = Awaited<ReturnType<ReturnType<typeof createDailyAiToolExecutor>>>;

type HostPresentationReader = (value: unknown) => unknown;

function acceptsSchemaVersion(readPresentation: HostPresentationReader, schemaVersion: number): boolean {
  try {
    readPresentation({ schemaVersion, title: "probe", meta: [], sections: [] });
    return true;
  } catch {
    return false;
  }
}

/**
 * Adapt automation presentation callbacks to the installed Rivus host:
 * - hosts without `readAutomationPresentation` (e.g. 0.12.7) receive the template unchanged;
 * - v2 hosts (e.g. 0.24.0) receive `schemaVersion: 2`;
 * - v1 hosts (e.g. 0.18.0) receive `schemaVersion: 1`;
 * - unknown future schema versions omit `createPresentation` so the host falls back to Markdown.
 * @internal
 */
export function resolveHostPresentationAdapter(
  readPresentation: HostPresentationReader | undefined
): (automation: RivusAutomationTemplate) => RivusAutomationTemplate {
  if (!readPresentation || acceptsSchemaVersion(readPresentation, 2)) {
    return (automation) => automation;
  }
  if (acceptsSchemaVersion(readPresentation, 1)) {
    return (automation) => {
      if (!automation.createPresentation) {
        return automation;
      }
      const render = automation.createPresentation;
      return {
        ...automation,
        createPresentation: (output) => {
          const presentation = { ...render(output) };
          // Set schemaVersion 1 at runtime for v1 hosts without violating v2 compile-time types.
          Object.defineProperty(presentation, "schemaVersion", {
            value: 1,
            enumerable: true,
            writable: true,
            configurable: true
          });
          return presentation;
        }
      };
    };
  }
  return (automation) => {
    const { createPresentation: _createPresentation, ...rest } = automation;
    return rest;
  };
}

export function createRssSummaryPlugin(dependencies: RssSummaryPluginDependencies = {}): RivusPlugin {
  const executeDigest = createSubscriptionsToolExecutor(omitUndefined({ generateDigest: dependencies.generateDigest }));
  const executeNewsBriefWithDefaults = dependencies.generateNewsBrief ?? createNewsToolExecutor();
  const executeIndustryBrief = dependencies.generateIndustryBrief ?? generateRivusIndustryBrief;
  const executeDailyAiDigest = dependencies.generateDailyAiDigest ?? createDailyAiToolExecutor();
  const executeArticleResearch = dependencies.researchArticle ?? createArticleResearchExecutor();
  const hostReader = (rivusAgent as { readAutomationPresentation?: HostPresentationReader }).readAutomationPresentation;
  const adaptAutomation = resolveHostPresentationAdapter(hostReader);

  // Registration order is locked by tests/golden/registration.test.ts.
  const toolOrder = [
    { productId: "daily-ai", id: RSS_SUMMARY_DAILY_AI_TOOL_ID, execute: executeDailyAiDigest },
    { productId: "subscriptions", id: RSS_SUMMARY_TOOL_ID, execute: executeDigest },
    { productId: "research", id: RSS_SUMMARY_RESEARCH_TOOL_ID, execute: executeArticleResearch },
    {
      productId: "news",
      id: RSS_SUMMARY_NEWS_TOOL_ID,
      execute: executeNewsBriefWithDefaults
    },
    {
      productId: "frontier",
      id: RSS_SUMMARY_INDUSTRY_TOOL_ID,
      execute: (input: unknown) => executeIndustryBrief(input)
    }
  ];
  const automationOrder = ["subscriptions", "daily-ai", "news", "frontier"] as const;

  return {
    manifest: {
      apiVersion: RIVUS_PLUGIN_API_VERSION,
      id: "rss-summary",
      version: "1.0.0"
    },
    register(registry: RivusPluginRegistry): void {
      for (const tool of toolOrder) {
        const product = products.find((product) => product.id === tool.productId);
        if (!product) {
          throw new Error(`No product registered for tool ${tool.id}`);
        }
        registry.registerTool({
          createExecutor: () => ({ execute: (input) => tool.execute(input) }),
          ...product.tool.descriptor,
          id: tool.id
        });
      }
      registry.registerAgentProfile({
        displayName: "Subscriptions & Frontier Briefs",
        id: RSS_SUMMARY_PROFILE_ID,
        memory: { scopes: [] },
        model: {},
        skills: { allow: [] },
        systemPrompt: RSS_SUMMARY_SYSTEM_PROMPT,
        tools: {
          allow: [
            RSS_SUMMARY_TOOL_ID,
            RSS_SUMMARY_DAILY_AI_TOOL_ID,
            RSS_SUMMARY_RESEARCH_TOOL_ID,
            RSS_SUMMARY_NEWS_TOOL_ID,
            RSS_SUMMARY_INDUSTRY_TOOL_ID
          ]
        }
      });
      for (const id of automationOrder) {
        const product = products.find((product) => product.id === id);
        if (!product) {
          throw new Error(`Unknown product: ${id}`);
        }
        for (const automation of product.automations(RSS_SUMMARY_PROFILE_ID)) {
          registry.registerAutomation(adaptAutomation(automation));
        }
      }
    }
  };
}

// The plugin module keeps the historical constant surface for hosts.
export { RSS_SUMMARY_TOOL_ID, type RivusDigestResult } from "../products/subscriptions/tool.js";
export { RSS_SUMMARY_INDUSTRY_TOOL_ID } from "../products/frontier/tool.js";
export { RSS_SUMMARY_NEWS_TOOL_ID } from "../products/news/tool.js";
export { RSS_SUMMARY_DAILY_AI_TOOL_ID } from "../products/daily-ai/tool.js";
export { RSS_SUMMARY_RESEARCH_TOOL_ID } from "../products/shared/tool-ids.js";
export {
  RSS_SUMMARY_MORNING_AUTOMATION_ID,
  RSS_SUMMARY_AUTOMATION_SUPPRESSED
} from "../products/subscriptions/automation.js";
export { RSS_SUMMARY_DAILY_AI_AUTOMATION_ID } from "../products/daily-ai/automation.js";
export { RSS_SUMMARY_NOON_AUTOMATION_ID, RSS_SUMMARY_EVENING_AUTOMATION_ID } from "../products/news/automation.js";
export { RSS_SUMMARY_INDUSTRY_AUTOMATION_ID } from "../products/frontier/automation.js";

export default createRssSummaryPlugin();
