import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import {
  allowed,
  createCaseRunner,
  fresh,
  rejects,
  type Case,
  type CaseResult
} from "@perfectpan/lint-config/boundaries";
import { checkUnknownData } from "@perfectpan/lint-config/unknown-data";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import {
  checkLocalBoundaries,
  checkManifestIntegration,
  checkValueImportCycles,
  type SourceInput,
  type Violation
} from "../../infra/architecture/check.js";
import viteConfig from "../../vite.config.js";

const root = fileURLToPath(new URL("../..", import.meta.url));

const PKG = ".";

const boundaryCases: readonly Case[] = [
  // Legal import graph
  allowed("kernel plain export", PKG, fresh("src/kernel/text.ts"), "export const empty = '';\n"),
  allowed(
    "acquisition domain imports kernel and parameterized Date",
    PKG,
    fresh("src/acquisition/domain/item/item.ts"),
    'import { canonicalizeUrl } from "../../../kernel/text.js";\nexport const created = (value: string) => new Date(value);\nexport const label = canonicalizeUrl;\n'
  ),
  allowed(
    "acquisition application imports effect and domain",
    PKG,
    fresh("src/acquisition/application/use-cases/search.ts"),
    'import { Effect } from "effect";\nimport type { Item } from "../../domain/item/item.js";\nexport const search = (item: Item) => [Effect, item];\n'
  ),
  allowed(
    "integration service imports module index and integrations/shared",
    PKG,
    fresh("src/integrations/rss/mapper.ts"),
    'import { collectRssFeeds } from "../../acquisition/index.js";\nimport { decodeSchema } from "../shared/decode.js";\nexport const parsed = [collectRssFeeds, decodeSchema];\n'
  ),
  allowed(
    "integrations/shared imports module index types",
    PKG,
    fresh("src/integrations/shared/scoring-trace.ts"),
    'import type { Acquired } from "../../acquisition/index.js";\nexport const routed = (acquired: Acquired) => acquired;\n'
  ),
  allowed(
    "acquisition infra imports effect and kernel",
    PKG,
    fresh("src/acquisition/infra/repository/search-budget-file.ts"),
    'import { Effect } from "effect";\nimport { canonicalizeUrl } from "../../../kernel/text.js";\nexport const file = [Effect, canonicalizeUrl];\n'
  ),
  allowed(
    "editorial domain imports acquisition types and kernel",
    PKG,
    fresh("src/editorial/domain/news/news-funnel.ts"),
    'import type { Acquired } from "../../../acquisition/index.js";\nimport { canonicalizeUrl } from "../../../kernel/text.js";\nexport const rank = (item: Acquired) => [canonicalizeUrl, item];\n'
  ),
  allowed(
    "app/products/shared imports module index and integrations/shared",
    PKG,
    fresh("src/app/products/shared/industry.ts"),
    'import { collectIndustrySources } from "../../../acquisition/index.js";\nimport { refreshRouting } from "../../../integrations/shared/index.js";\nexport const industry = [collectIndustrySources, refreshRouting];\n'
  ),
  allowed(
    "app product imports module index, kernel, and integration",
    PKG,
    fresh("src/app/products/news/flow.ts"),
    'import { settleSearches } from "../../../acquisition/index.js";\nimport { omitUndefined } from "../../../kernel/index.js";\nimport { createGlmResearch } from "../../../integrations/glm/index.js";\nexport const flow = [settleSearches, omitUndefined, createGlmResearch];\n'
  ),

  // Domain cannot import node builtins or effect
  rejects(
    "domain rejects node:fs and effect",
    PKG,
    fresh("src/acquisition/domain/item/item.ts"),
    [
      'import { readFileSync } from "node:fs";',
      'import { Effect } from "effect";',
      "export const value = readFileSync;",
      "export const effect = Effect;"
    ].join("\n"),
    "external-dependency",
    "node-builtin"
  ),

  // Effect.run* restriction
  allowed(
    "app runtime allows Effect.run*",
    PKG,
    "src/app/runtime.ts",
    "export const runtimeProbe = () => Effect.runPromise(Effect.void);\n"
  ),
  allowed(
    "test files are exempt from Effect.run*",
    PKG,
    "src/kernel/text.test.ts",
    'import { Effect as EffectProbe } from "effect";\nexport const testRunProbe = () => EffectProbe.runPromise(EffectProbe.void);\n'
  ),
  rejects(
    "integration rejects Effect.run*",
    PKG,
    fresh("src/integrations/rss/client.ts"),
    'import { Effect } from "effect";\nexport const run = () => Effect.runPromise(Effect.void);\n',
    "effect-run"
  ),

  // Product isolation (allowed)
  allowed(
    "product imports shared and own sibling",
    PKG,
    fresh("src/app/products/frontier/cli.ts"),
    [
      'import { buildIndustryDocument } from "../shared/industry.js";',
      'import { generateRivusIndustryBrief } from "./tool.js";',
      "export const flow = [buildIndustryDocument, generateRivusIndustryBrief];"
    ].join("\n")
  ),
  allowed(
    "products/shared imports own sibling and module index",
    PKG,
    fresh("src/app/products/shared/industry.ts"),
    [
      'import { runAuditDecisions } from "./candidates.js";',
      'import { collectIndustrySources } from "../../../acquisition/index.js";',
      "export const industry = [runAuditDecisions, collectIndustrySources];"
    ].join("\n")
  ),
  allowed(
    "products registry under app/products/ composes products",
    PKG,
    "src/app/products/index.ts",
    'import { generateRivusIndustryBrief as industryBriefProbe } from "./frontier/tool.js";\nexport const descriptorProbe = industryBriefProbe;\n'
  ),
  rejects(
    "undeclared product directory under app/products/ is rejected",
    PKG,
    fresh("src/app/products/podcasts/flow.ts"),
    'import { runIndustryCommand } from "../frontier/cli.js";\nexport const flow = runIndustryCommand;\n',
    "layer",
    "undeclared-source"
  ),
  allowed(
    "product sibling test is exempt from product isolation",
    PKG,
    "src/app/products/daily-ai/flow.test.ts",
    'import { generateNewsBrief as newsBriefProbe } from "../news/flow.js";\nexport const spyProbe = newsBriefProbe;\n'
  ),

  // Product isolation (rejected)
  rejects(
    "daily-ai rejects frontier value import",
    PKG,
    fresh("src/app/products/daily-ai/flow.ts"),
    'import { runIndustryCommand } from "../frontier/cli.js";\nexport const flow = runIndustryCommand;\n',
    "layer"
  ),
  rejects(
    "frontier rejects subscriptions import",
    PKG,
    fresh("src/app/products/frontier/cli.ts"),
    'import { buildSubscriptionOutput } from "../subscriptions/output.js";\nexport const flow = buildSubscriptionOutput;\n',
    "layer"
  ),
  rejects(
    "research rejects news import",
    PKG,
    fresh("src/app/products/research/cli.ts"),
    'import { createHybridNewsSearch } from "../news/hybrid.js";\nexport const cli = createHybridNewsSearch;\n',
    "layer"
  ),
  rejects(
    "subscriptions rejects research import",
    PKG,
    fresh("src/app/products/subscriptions/automation.ts"),
    'import { createArticleResearchExecutor } from "../research/tool.js";\nexport const automation = createArticleResearchExecutor;\n',
    "layer"
  ),
  rejects(
    "daily-ai rejects frontier type import",
    PKG,
    fresh("src/app/products/daily-ai/tool.ts"),
    'import type { RivusIndustryBriefResult } from "../frontier/tool.js";\nexport type Doc = RivusIndustryBriefResult;\n',
    "layer"
  ),
  rejects(
    "products/shared rejects product import",
    PKG,
    fresh("src/app/products/shared/industry.ts"),
    'import { generateRivusIndustryBrief } from "../frontier/tool.js";\nexport const industry = generateRivusIndustryBrief;\n',
    "layer"
  ),

  // Module dependency, relative escape, external restrictions
  rejects(
    "editorial rejects delivery import",
    PKG,
    fresh("src/editorial/domain/news/news-funnel.ts"),
    'import { deliver } from "../../../delivery/index.js";\nexport const ranked = deliver;\n',
    "context-dependency"
  ),
  rejects(
    "kernel rejects relative escape outside src",
    PKG,
    fresh("src/kernel/text.ts"),
    'import { boundaries } from "../../infra/architecture/boundaries.js";\nexport const text = boundaries;\n',
    "relative-escape"
  ),
  rejects(
    "domain rejects cheerio",
    PKG,
    fresh("src/acquisition/domain/item/item.ts"),
    'import { load } from "cheerio";\nexport const item = load;\n',
    "external-dependency"
  ),
  rejects(
    "kernel rejects @rivus/agent",
    PKG,
    fresh("src/kernel/text.ts"),
    'import type { RivusPlugin } from "@rivus/agent";\nexport type TextPlugin = RivusPlugin;\n',
    "external-dependency"
  ),

  // Infra console/parser and app Rivus imports allowed
  allowed(
    "infra allows node builtins, cheerio, process.env, and console.error",
    PKG,
    fresh("src/delivery/infra/notifier.ts"),
    [
      'import { appendFileSync } from "node:fs";',
      'import { load } from "cheerio";',
      "const webhook = process.env.NOTIFY_WEBHOOK_URL;",
      'console.error("delivery failed");',
      "export const notifier = [appendFileSync, load, webhook];"
    ].join("\n")
  ),
  allowed(
    "app allows @rivus/agent",
    PKG,
    fresh("src/app/rivus/plugin.ts"),
    'import type { RivusPlugin } from "@rivus/agent";\nexport type PluginRef = RivusPlugin;\n'
  ),

  // Layer, types-only, deep import, clock, process-env, console, pinned playwright
  rejects(
    "domain rejects application import and bare clock",
    PKG,
    fresh("src/acquisition/domain/item/item.ts"),
    [
      'import { SearchProvider } from "../../application/ports.js";',
      "export const now = new Date();",
      "export const label = Date.now();",
      "export const adapter = SearchProvider;"
    ].join("\n"),
    "clock",
    "layer"
  ),
  rejects(
    "application rejects infra import, node builtin, process.env, and console",
    PKG,
    fresh("src/acquisition/application/use-cases/search.ts"),
    [
      'import { createBudgetedNewsSearch } from "../../infra/factories/budgeted-search.js";',
      'import { readFileSync } from "node:fs";',
      "const token = process.env.TOKEN;",
      'console.error("search");',
      "export const value = [createBudgetedNewsSearch, readFileSync, token];"
    ].join("\n"),
    "console",
    "layer",
    "node-builtin",
    "process-env"
  ),
  rejects(
    "editorial rejects value import from acquisition index",
    PKG,
    fresh("src/editorial/domain/news/news-funnel.ts"),
    'import { collectRssFeeds } from "../../../acquisition/index.js";\nexport const ranked = collectRssFeeds;\n',
    "types-only"
  ),
  rejects(
    "editorial rejects deep import into acquisition internals",
    PKG,
    fresh("src/editorial/domain/news/news-funnel.ts"),
    'import type { Item } from "../../../acquisition/domain/item/item.js";\nexport type Ranked = Item;\n',
    "layer"
  ),
  rejects(
    "app rejects deep import into business module internals",
    PKG,
    fresh("src/app/products/news/flow.ts"),
    'import { settleSearches } from "../../../acquisition/application/use-cases/search.js";\nexport const flow = settleSearches;\n',
    "layer"
  ),
  rejects(
    "infra rejects playwright",
    PKG,
    fresh("src/acquisition/infra/factories/budgeted-search.ts"),
    'import { chromium } from "playwright";\nexport const browser = chromium;\n',
    "external-dependency",
    "pinned"
  ),

  // Integrations allowed
  allowed(
    "integration service imports effect, node builtin, module index, kernel, and shared",
    PKG,
    fresh("src/integrations/glm/search/provider.ts"),
    [
      'import { Layer } from "effect";',
      'import { readFile } from "node:fs/promises";',
      'import { HttpClient } from "effect/http";',
      'import { SearchProvider } from "../../../acquisition/index.js";',
      'import { canonicalizeUrl } from "../../../kernel/text.js";',
      'import { toPlainObject } from "../../shared/json-record.js";',
      "export const provider = [Layer, readFile, HttpClient, SearchProvider, canonicalizeUrl, toPlainObject];"
    ].join("\n")
  ),
  allowed(
    "integrations/shared imports cheerio",
    PKG,
    fresh("src/integrations/shared/http.ts"),
    'import { load } from "cheerio";\nexport const http = load;\n'
  ),
  allowed(
    "app/layers imports integration service",
    PKG,
    "src/app/layers.ts",
    'import { GlmSearchLive as glmSearchLiveProbe } from "../integrations/glm/index.js";\nexport const liveProbe = glmSearchLiveProbe;\n'
  ),
  allowed(
    "integrations/shared/browser.ts allows playwright",
    PKG,
    "src/integrations/shared/browser.ts",
    'export const playwrightProbe = () => import("playwright");\n'
  ),

  // Integrations rejected
  rejects(
    "integration service rejects sibling service import",
    PKG,
    fresh("src/integrations/doubao/client.ts"),
    'import { parseGrokSearchStream } from "../grok/index.js";\nexport const provider = parseGrokSearchStream;\n',
    "context-dependency"
  ),
  rejects(
    "integrations/shared rejects concrete service import",
    PKG,
    fresh("src/integrations/shared/http.ts"),
    'import { fetchGitHubHome } from "../github/index.js";\nexport const http = fetchGitHubHome;\n',
    "layer"
  ),
  rejects(
    "integration service rejects app import",
    PKG,
    fresh("src/integrations/glm/search/provider.ts"),
    'import { runPluginEffect } from "../../../app/runtime.js";\nexport const provider = runPluginEffect;\n',
    "layer"
  ),
  rejects(
    "integration service rejects deep business-module import",
    PKG,
    fresh("src/integrations/glm/search/provider.ts"),
    'import type { Item } from "../../../acquisition/domain/item/item.js";\nexport type ProviderItem = Item;\n',
    "layer"
  ),
  rejects(
    "integration service rejects playwright outside browser.ts",
    PKG,
    fresh("src/integrations/doubao/client.ts"),
    'import { chromium } from "playwright";\nexport const provider = chromium;\n',
    "external-dependency",
    "pinned"
  ),
  rejects(
    "integrations rejects loose files at root",
    PKG,
    fresh("src/integrations/loose.ts"),
    "export const loose = true;\n",
    "undeclared-source"
  ),

  // Business modules and entry files stay off integrations
  rejects(
    "acquisition infra rejects integrations import",
    PKG,
    fresh("src/acquisition/infra/factories/budgeted-search.ts"),
    'import { RssFeedLive } from "../../../integrations/rss/index.js";\nexport const live = RssFeedLive;\n',
    "context-dependency"
  ),
  rejects(
    "acquisition entry rejects integrations import",
    PKG,
    "src/acquisition/index.ts",
    'export { DoubaoSearchLive as doubaoProbe } from "../integrations/doubao/index.js";\n',
    "context-dependency"
  ),
  rejects(
    "editorial domain rejects integrations import",
    PKG,
    fresh("src/editorial/domain/news/news-funnel.ts"),
    'import { buildGrokXAccountAudit } from "../../../integrations/grok/index.js";\nexport const ranked = buildGrokXAccountAudit;\n',
    "context-dependency"
  ),

  // Sibling tests reaching integrations are exempt in vp lint
  allowed(
    "integration sibling test may import sibling integration",
    PKG,
    "src/integrations/glm/search/provider.test.ts",
    'import { parseGrokSearchStream as grokProbe } from "../../grok/search/mapper.js";\nexport const suiteProbe = grokProbe;\n'
  ),
  allowed(
    "module sibling test may import integration file",
    PKG,
    "src/editorial/domain/news/news-funnel.test.ts",
    'import { buildGrokXAccountAudit as grokAuditProbe } from "../../../integrations/grok/audit.js";\nexport const testProbe = grokAuditProbe;\n'
  ),

  // Stage 4 stricter boundaries: context-kind (extension & technical), entry purity/exports, entries, syntax, globals, render, product->rivus
  allowed(
    "technical reading allows infra importing sibling lib",
    PKG,
    fresh("src/reading/infra/probe.ts"),
    'import { validateResearchUrl } from "../lib/url-policy.js";\nexport const probe = validateResearchUrl;\n'
  ),
  allowed(
    "technical delivery allows infra importing sibling lib",
    PKG,
    fresh("src/delivery/infra/probe.ts"),
    'import { createEmptyFeedState } from "../lib/feed-state.js";\nexport const probe = createEmptyFeedState;\n'
  ),
  rejects(
    "business editorial application rejects sibling lib import",
    PKG,
    fresh("src/editorial/application/probe.ts"),
    'import { decodeOptionalString } from "../lib/decode.js";\nexport const probe = decodeOptionalString;\n',
    "layer"
  ),
  rejects(
    "business editorial infra rejects sibling lib import",
    PKG,
    fresh("src/editorial/infra/probe.ts"),
    'import { decodeOptionalString } from "../lib/decode.js";\nexport const probe = decodeOptionalString;\n',
    "layer"
  ),
  rejects(
    "extension context rejects infra directory",
    PKG,
    fresh("src/integrations/rss/infra/bad.ts"),
    "export const bad = true;\n",
    "context-kind"
  ),
  rejects(
    "technical reading rejects business domain directory",
    PKG,
    fresh("src/reading/domain/bad.ts"),
    "export const bad = true;\n",
    "context-kind"
  ),
  rejects(
    "technical delivery rejects business application directory",
    PKG,
    fresh("src/delivery/application/bad.ts"),
    "export const bad = true;\n",
    "context-kind"
  ),
  rejects(
    "technical lib rejects node builtin and non-whitelisted effect import",
    PKG,
    fresh("src/delivery/lib/bad.ts"),
    'import { readFileSync } from "node:fs";\nimport { Effect } from "effect";\nexport const bad = [readFileSync, Effect];\n',
    "domain-effect",
    "node-builtin"
  ),
  rejects(
    "extension context rejects business domain directory",
    PKG,
    fresh("src/integrations/rss/domain/bad.ts"),
    "export const bad = true;\n",
    "context-kind"
  ),
  rejects(
    "package entry rejects export star",
    PKG,
    "src/app/rivus/plugin.ts",
    'export * from "./codex-reset.js";\n',
    "entry-export"
  ),
  rejects(
    "integration facade rejects export star",
    PKG,
    "src/integrations/rss/index.ts",
    'export * from "./mapper.js";\n',
    "facade-export-star"
  ),
  rejects(
    "integration facade rejects local implementation export",
    PKG,
    "src/integrations/rss/index.ts",
    "export const facadeLocalProbe = 1;\n",
    "facade-purity"
  ),
  rejects(
    "integration facade rejects top-level expression side effect",
    PKG,
    "src/integrations/rss/index.ts",
    'performance.mark("probe");\n',
    "facade-purity"
  ),
  rejects(
    "production file rejects importing package entry",
    PKG,
    fresh("src/app/products/news/flow.ts"),
    'import { createRssSummaryPlugin } from "../../rivus/plugin.js";\nexport const plugin = createRssSummaryPlugin;\n',
    "entry"
  ),
  rejects(
    "production file rejects structural guard typeof-object and isRecord name",
    PKG,
    fresh("src/app/config/parse.ts"),
    'export function isRecord(value: unknown): boolean { return typeof value === "object"; }\n',
    "structural-guard"
  ),
  rejects(
    "adapter rejects non-whitelisted effect import",
    PKG,
    fresh("src/editorial/domain/daily-ai/adapters/bad.ts"),
    'import { Effect } from "effect";\nexport const eff = Effect;\n',
    "domain-effect"
  ),
  rejects(
    "domain rejects forbidden ambient global",
    PKG,
    fresh("src/editorial/domain/news/news-funnel.ts"),
    "export const pid = process.pid;\n",
    "domain-global"
  ),
  rejects(
    "domain rejects Schema decode call",
    PKG,
    fresh("src/editorial/domain/news/news-funnel.ts"),
    'import { Schema } from "effect";\nexport const decode = Schema.decodeUnknownOption(Schema.String);\n',
    "external-dependency",
    "model-decode"
  ),
  rejects(
    "app-render rejects products, integrations, effect, and node builtins",
    PKG,
    fresh("src/app/render/layouts/bad.ts"),
    [
      'import { readFileSync } from "node:fs";',
      'import { Effect } from "effect";',
      'import { subscriptionEvidenceId } from "../../products/subscriptions/output.js";',
      'import { resetClient } from "../../../integrations/shared/index.js";',
      "export const bad = [readFileSync, Effect, subscriptionEvidenceId, resetClient];"
    ].join("\n"),
    "external-dependency",
    "layer",
    "node-builtin"
  ),
  rejects(
    "app product rejects importing app-rivus and app-cli",
    PKG,
    fresh("src/app/products/news/flow.ts"),
    [
      'import { createCodexResetSchedule } from "../../rivus/codex-reset.js";',
      'import { runRunsCommand } from "../../cli/runs.js";',
      "export const bad = [createCodexResetSchedule, runRunsCommand];"
    ].join("\n"),
    "layer"
  ),
  rejects(
    "extension service rejects direct playwright import",
    PKG,
    fresh("src/integrations/rss/client.ts"),
    'import { chromium } from "playwright";\nexport const bad = chromium;\n',
    "external-dependency",
    "pinned"
  )
];

function rulesOf(violations: Violation[], file?: string): string[] {
  return violations
    .filter((violation) => file === undefined || violation.file === file)
    .map((violation) => violation.rule)
    .sort();
}

function walk(dir: string): string[] {
  const files: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      files.push(...walk(path));
    } else if (name.endsWith(".ts") && !name.endsWith(".d.ts")) {
      files.push(path);
    }
  }
  return files;
}

/** Sibling tests may bypass their layer's rules but not module internals. */
function testGraph(): SourceInput[] {
  return [
    {
      path: "src/kernel/text.test.ts",
      source: [
        'import { readFileSync } from "node:fs";',
        'import { Effect, Layer } from "effect";',
        'import { err } from "./result.js";',
        "export const value = [readFileSync, Effect, Layer, err];"
      ].join("\n")
    },
    {
      path: "src/acquisition/domain/item/item.test.ts",
      source: [
        'import { Effect } from "effect";',
        'import { readConduit } from "../../../integrations/github/index.js";',
        'import { scoreAcquired } from "../../../editorial/index.js";',
        'import { suite } from "../../../../tests/support/search-provider-suite.js";',
        "export const value = [Effect, readConduit, scoreAcquired, suite];"
      ].join("\n")
    }
  ];
}

describe("architecture boundaries", () => {
  const runner = createCaseRunner({ root });
  const results = new Map<string, CaseResult>();

  beforeAll(async () => {
    const ran = await runner.run(boundaryCases);
    for (const result of ran) {
      results.set(result.case.name, result);
    }
  }, 60_000);

  afterAll(() => {
    runner.close();
  });

  it("validates the shared BoundaryManifest and vite.config.ts wiring", () => {
    const { manifestProblems, missingRules } = checkManifestIntegration(viteConfig.lint);
    expect(manifestProblems).toEqual([]);
    expect(missingRules).toEqual([]);
  });

  it("keeps production files free of unparsed unknown-data narrowing", async () => {
    const result = await checkUnknownData({ root });
    expect(result.problems).toEqual([]);
    expect(result.exempted).toBe(0);
  }, 30_000);

  it("keeps src and tests free of local structural, vocabulary, and test-isolation violations", () => {
    const files = [...walk(join(root, "src")), ...walk(join(root, "tests"))].map((path) => ({
      path: relative(root, path).split("\\").join("/"),
      source: readFileSync(path, "utf8")
    }));

    expect(checkLocalBoundaries(files)).toEqual([]);
  });

  it("keeps production src tree free of value-import cycles", () => {
    const files = walk(join(root, "src")).map((path) => ({
      path: relative(root, path).split("\\").join("/"),
      source: readFileSync(path, "utf8")
    }));

    expect(checkValueImportCycles(files)).toEqual([]);
  });

  it("detects value-import cycles while ignoring type-only declarations", () => {
    expect(
      checkValueImportCycles([
        { path: "src/a.ts", source: 'import { b } from "./b.js";\nexport const a = b;\n' },
        { path: "src/b.ts", source: 'import { a } from "./a.js";\nexport const b = a;\n' }
      ])
    ).toEqual([["src/a.ts", "src/b.ts"]]);

    // Under verbatimModuleSyntax, inline `import { type A }` emits `import {} from "./a.js"` at runtime.
    expect(
      checkValueImportCycles([
        { path: "src/a.ts", source: 'import { b } from "./b.js";\nexport type A = typeof b;\n' },
        { path: "src/b.ts", source: 'import { type A } from "./a.js";\nexport const b = 1 as unknown as A;\n' }
      ])
    ).toEqual([["src/a.ts", "src/b.ts"]]);

    expect(
      checkValueImportCycles([
        { path: "src/a.ts", source: 'import type { B } from "./b.js";\nexport type A = { b?: B };\n' },
        { path: "src/b.ts", source: 'import type { A } from "./a.js";\nexport type B = { a?: A };\n' }
      ])
    ).toEqual([]);
  });

  it.each(boundaryCases)("$name", (entry) => {
    const result = results.get(entry.name);
    expect(result?.reported).toEqual([...entry.expected].sort((a, b) => a.localeCompare(b)));
  });

  it("accepts sibling tests using node builtins, Effect, and cross-module index imports", () => {
    expect(rulesOf(checkLocalBoundaries(testGraph()))).toEqual([]);
  });

  it("detects sibling tests reaching into another module's internals", () => {
    const file = "src/kernel/text.test.ts";
    const violations = checkLocalBoundaries([
      {
        path: file,
        source: [
          'import { readFileSync } from "node:fs";',
          'import { Effect } from "effect";',
          'import { collectRssFeeds } from "../acquisition/index.js";',
          'import { budget } from "../acquisition/infra/factories/budgeted-search.js";',
          'import { suite } from "../../tests/support/suite.js";',
          'import { escaped } from "../../../src/acquisition/index.js";',
          'import { gone } from "../../../../outside.js";',
          "export const value = [readFileSync, Effect, collectRssFeeds, budget, suite, escaped, gone];"
        ].join("\n")
      }
    ]);

    expect(violations.map((violation) => `${violation.file} ${violation.rule}`)).toEqual([
      "src/kernel/text.test.ts deep-import",
      "src/kernel/text.test.ts relative-escape",
      "src/kernel/text.test.ts relative-escape"
    ]);
  });

  it("ignores commented or stringified imports in sibling tests while catching dynamic imports", () => {
    const file = "src/kernel/text.test.ts";
    const violations = checkLocalBoundaries([
      {
        path: file,
        source: [
          '// import { hidden } from "../acquisition/infra/factories/budgeted-search.js";',
          '/* export { hidden } from "../acquisition/infra/factories/budgeted-search.js"; */',
          "const snippet = 'import { hidden } from \"../acquisition/infra/factories/budgeted-search.js\"';",
          'const dynamic = () => import("../acquisition/infra/factories/budgeted-search.js");',
          "export const value = [snippet, dynamic];"
        ].join("\n")
      }
    ]);

    expect(violations.map((violation) => `${violation.file} ${violation.rule}`)).toEqual([
      "src/kernel/text.test.ts deep-import"
    ]);
  });

  it("keeps domain concepts cohesive with only adapters and aggregates subdirectories", () => {
    const violations = checkLocalBoundaries([
      {
        path: "src/editorial/domain/orphan.ts",
        source: 'export const provider = "github";\n'
      },
      {
        path: "src/acquisition/domain/item/value-objects/model.ts",
        source: "export const posFolder = true;\n"
      },
      {
        path: "src/editorial/domain/news/projections/model.ts",
        source: "export const nested = true;\n"
      },
      {
        path: "src/editorial/domain/adapters/model.ts",
        source: "export const adapter = true;\n"
      },
      {
        path: "src/editorial/domain/aggregates/unrelated.ts",
        source: "export const agg = true;\n"
      },
      {
        path: "src/editorial/domain/news/aggregates/unrelated.ts",
        source: "export const agg = true;\n"
      },
      {
        path: "src/acquisition/domain/budget/aggregates/nested/deep.ts",
        source: "export const deep = true;\n"
      }
    ]);

    expect(violations.map((violation) => `${violation.file} ${violation.rule}`)).toEqual([
      "src/acquisition/domain/budget/aggregates/nested/deep.ts concept-structure",
      "src/acquisition/domain/item/value-objects/model.ts concept-structure",
      "src/editorial/domain/adapters/model.ts concept-structure",
      "src/editorial/domain/aggregates/unrelated.ts concept-structure",
      "src/editorial/domain/news/aggregates/unrelated.ts concept-structure",
      "src/editorial/domain/news/projections/model.ts concept-structure",
      "src/editorial/domain/orphan.ts concept-structure",
      "src/editorial/domain/orphan.ts source-vocabulary"
    ]);
  });

  it("allows cohesive domain concept files, adapters, aggregates, facades, and tests", () => {
    expect(
      rulesOf(
        checkLocalBoundaries([
          { path: "src/acquisition/domain/budget/index.ts", source: "export {};\n" },
          {
            path: "src/acquisition/domain/item/item.ts",
            source: "export const item = true;\n"
          },
          {
            path: "src/acquisition/domain/budget/aggregates/search-budget.ts",
            source: "export const budget = true;\n"
          },
          {
            path: "src/acquisition/domain/source/adapters/catalog.ts",
            source: "export const adapter = true;\n"
          },
          {
            path: "src/editorial/domain/news/news-funnel.test.ts",
            source: "export const test = true;\n"
          }
        ])
      )
    ).toEqual([]);
  });

  it("keeps the application and infra roots to their agreed entries", () => {
    const violations = checkLocalBoundaries([
      {
        path: "src/acquisition/application/budget-defaults.ts",
        source: "export const defaults = true;\n"
      },
      {
        path: "src/acquisition/application/helpers/budget-defaults.ts",
        source: "export const defaults = true;\n"
      },
      {
        path: "src/acquisition/infra/live.ts",
        source: "export const live = true;\n"
      },
      {
        path: "src/acquisition/infra/wiring/live.ts",
        source: "export const live = true;\n"
      }
    ]);

    expect(violations.map((violation) => `${violation.file} ${violation.rule}`)).toEqual([
      "src/acquisition/application/budget-defaults.ts application-root",
      "src/acquisition/application/helpers/budget-defaults.ts application-root",
      "src/acquisition/infra/live.ts infra-root",
      "src/acquisition/infra/wiring/live.ts infra-root"
    ]);
  });

  it("accepts ports at the application root and factories under infra", () => {
    expect(
      rulesOf(
        checkLocalBoundaries([
          {
            path: "src/acquisition/application/ports.ts",
            source: "export const ports = true;\n"
          },
          {
            path: "src/acquisition/application/ports.test.ts",
            source: "export const portsTest = true;\n"
          },
          {
            path: "src/acquisition/infra/factories/budgeted-search.ts",
            source: "export const live = true;\n"
          },
          {
            path: "src/acquisition/infra/repository/source-catalog-file.ts",
            source: "export const repository = true;\n"
          }
        ])
      )
    ).toEqual([]);
  });

  it("keeps provider names out of module contexts unless the surface is locked", () => {
    const violations = checkLocalBoundaries([
      {
        path: "src/editorial/index.ts",
        source: 'export const note = "github";\n'
      },
      {
        path: "src/acquisition/domain/item/model.ts",
        source: 'export const source = "github";\n'
      },
      {
        path: "src/acquisition/application/services/budget-defaults.ts",
        source: 'export const provider = "github";\n'
      },
      {
        path: "src/reading/lib/notes.ts",
        source: 'export const note = "doubao";\n'
      },
      {
        path: "src/reading/infra/notes.ts",
        source: 'export const note = "doubao";\n'
      },
      // Locked surfaces: the package's own name and the whitelisted files keep
      // their historical wording.
      {
        path: "src/acquisition/application/ports.ts",
        source: 'export class RssFeed extends Context.Service<RssFeed>("rss-summary/acquisition/RssFeed/v1") {}\n'
      },
      {
        path: "src/acquisition/application/services/budget-defaults.ts",
        source: "export const defaults = { grok: { dailyLimit: 4 } };\n"
      }
    ]);

    expect(violations.map((violation) => `${violation.file} ${violation.rule}`)).toEqual([
      "src/acquisition/application/services/budget-defaults.ts source-vocabulary",
      "src/acquisition/domain/item/model.ts source-vocabulary",
      "src/editorial/index.ts source-vocabulary",
      "src/reading/infra/notes.ts source-vocabulary",
      "src/reading/lib/notes.ts source-vocabulary"
    ]);
  });

  it("enforces facade-only integration imports for cross-module and support tests while allowing own-service tests", () => {
    expect(
      rulesOf(
        checkLocalBoundaries([
          {
            path: "src/integrations/glm/search/provider.test.ts",
            source: 'import { parseGlmSearch } from "./mapper.js";\nexport const own = parseGlmSearch;\n'
          },
          {
            path: "src/integrations/glm/search/shared.test.ts",
            source:
              'import { toPlainObject } from "../../shared/json-record.js";\nexport const shared = toPlainObject;\n'
          },
          {
            path: "tests/support/ok-suite.ts",
            source: [
              'import { collectRssFeeds } from "../../src/acquisition/index.js";',
              'import { normalizeProvider } from "../../src/integrations/grok/index.js";',
              'import { omitUndefined } from "../../src/kernel/index.js";',
              "export const suite = [collectRssFeeds, normalizeProvider, omitUndefined];"
            ].join("\n")
          }
        ])
      )
    ).toEqual([]);

    const violations = checkLocalBoundaries([
      {
        path: "src/integrations/glm/search/provider.test.ts",
        source:
          'import { parseGrokStream } from "../../grok/search/mapper.js";\nexport const suite = parseGrokStream;\n'
      },
      {
        path: "src/editorial/domain/news/rank.test.ts",
        source: 'import { pageAudit } from "../../../integrations/grok/audit.js";\nexport const test = pageAudit;\n'
      },
      {
        path: "src/app/products/daily-ai/flow.test.ts",
        source: 'import { generateNewsBrief } from "../news/flow.js";\nexport const bad = generateNewsBrief;\n'
      },
      {
        path: "tests/support/bad-suite.ts",
        source: [
          'import { withBudget } from "../../src/acquisition/application/services/with-budget.js";',
          'import { normalizeProvider } from "../../src/integrations/grok/identity.js";',
          "export const bad = [withBudget, normalizeProvider];"
        ].join("\n")
      }
    ]);

    expect(violations.map((v) => `${v.file} ${v.rule}`)).toEqual([
      "src/app/products/daily-ai/flow.test.ts cross-product-test",
      "src/editorial/domain/news/rank.test.ts deep-import",
      "src/integrations/glm/search/provider.test.ts deep-import",
      "tests/support/bad-suite.ts deep-import",
      "tests/support/bad-suite.ts deep-import"
    ]);
  });

  it("handles regex literals and template literals when scanning sibling-test imports", () => {
    const violations = checkLocalBoundaries([
      {
        path: "src/kernel/regex-quote.test.ts",
        source: [
          "const re = /don't/;",
          'const lazy = () => import("../acquisition/infra/factories/budgeted-search.js");',
          `const end = "'";`,
          "export const value = [re, lazy, end];"
        ].join("\n")
      },
      {
        path: "src/kernel/regex-comment.test.ts",
        source: [
          "const re = /[/*]/;",
          'const lazy = () => import("../acquisition/infra/factories/budgeted-search.js");',
          "export const value = [re, lazy];"
        ].join("\n")
      },
      {
        path: "src/kernel/regex-snippet.test.ts",
        source: [
          "const re = /'/;",
          `const snippet = 'import { x } from "../acquisition/infra/factories/budgeted-search.js"';`,
          "export const value = [re, snippet];"
        ].join("\n")
      },
      {
        path: "src/kernel/template-adjacent.test.ts",
        source: [
          "const from = (s: TemplateStringsArray) => s[0];",
          "const x = from`hello`",
          '"../outside.js";',
          "export const value = x;"
        ].join("\n")
      },
      {
        path: "src/kernel/numeric-division.test.ts",
        source: [
          'const x = format(1 / 2, "a/b");',
          'const lazy = () => import("../acquisition/infra/factories/budgeted-search.js");',
          `const end = '"';`,
          "export const value = [x, lazy, end];"
        ].join("\n")
      },
      {
        path: "src/kernel/template-division.test.ts",
        source: [
          "const label = `${1 / 2}/items`;",
          'const lazy = () => import("../acquisition/infra/factories/budgeted-search.js");',
          "export const value = [label, lazy];"
        ].join("\n")
      },
      {
        path: "src/kernel/template-regex.test.ts",
        source: [
          "const s = `prefix ${/don't/.source}`;",
          'const lazy = () => import("../acquisition/infra/factories/budgeted-search.js");',
          "const end = 'x';",
          "export const value = [s, lazy, end];"
        ].join("\n")
      },
      {
        path: "src/kernel/paren-regex.test.ts",
        source: [
          "declare const ok: boolean; declare const s: string;",
          "if (ok) /don't/.test(s);",
          'const lazy = () => import("../acquisition/infra/factories/budgeted-search.js");',
          `const end = "'";`,
          "export const value = [lazy, end];"
        ].join("\n")
      },
      {
        path: "src/kernel/non-null-division.test.ts",
        source: [
          "declare const value: number | undefined; declare const format: (a: number, b: string) => unknown;",
          'const x = format(value! / 2, "a/b");',
          'const lazy = () => import("../acquisition/infra/factories/budgeted-search.js");',
          `const end = '"';`,
          "export const out = [x, lazy, end];"
        ].join("\n")
      },
      {
        path: "src/kernel/postfix-division.test.ts",
        source: [
          "let count = 1; declare const format: (a: number, b: string) => unknown;",
          'const x = format(count++ / 2, "a/b");',
          'const lazy = () => import("../acquisition/infra/factories/budgeted-search.js");',
          `const end = '"';`,
          "export const out = [x, lazy, end];"
        ].join("\n")
      },
      {
        path: "src/kernel/import-type.test.ts",
        source: ['export type Live = typeof import("../acquisition/infra/factories/budgeted-search.js");'].join("\n")
      }
    ]);

    expect(violations.map((violation) => `${violation.file} ${violation.rule}`)).toEqual([
      "src/kernel/import-type.test.ts deep-import",
      "src/kernel/non-null-division.test.ts deep-import",
      "src/kernel/numeric-division.test.ts deep-import",
      "src/kernel/paren-regex.test.ts deep-import",
      "src/kernel/postfix-division.test.ts deep-import",
      "src/kernel/regex-comment.test.ts deep-import",
      "src/kernel/regex-quote.test.ts deep-import",
      "src/kernel/template-division.test.ts deep-import",
      "src/kernel/template-regex.test.ts deep-import"
    ]);
  });
});
