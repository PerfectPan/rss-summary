/**
 * Authoritative module, layer, product, and integration dependency rules
 * (enforced by `@perfectpan/lint-config/boundaries` via `vite.config.ts`,
 * plus local layout/vocabulary/sibling-test checks in `scripts/architecture/check.ts`).
 */
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import type { AreaRule, BoundaryManifest, ContextRule } from "@perfectpan/lint-config/boundaries";

const root = resolve(fileURLToPath(new URL("../..", import.meta.url)));

export const modules = ["kernel", "acquisition", "reading", "editorial", "delivery", "app"] as const;

export type ModuleName = (typeof modules)[number];

export const integrationsModule = "integrations" as const;

export type AnyModule = ModuleName | typeof integrationsModule;

/** Modules that follow the domain/application/infra layout. */
export const layeredModules = ["acquisition", "reading", "editorial", "delivery"] as const;

const integrationServices = [
  "article-http",
  "browser",
  "codex-resets",
  "deepseek",
  "did-codex-reset",
  "doubao",
  "github",
  "glm",
  "grok",
  "rss",
  "video",
  "web-page"
] as const;

const products = ["daily-ai", "frontier", "news", "research", "subscriptions"] as const;

const effectPackages = ["effect", "effect/**", "@effect/platform-node", "@effect/platform-node/**"] as const;

const infraPackages = ["cheerio", "fast-xml-parser", "he"] as const;

const rivusPackages = ["@rivus/agent", "@rivus/agent/**"] as const;

const integrationDependsOn = ["kernel", "acquisition", "reading", "editorial", "delivery"] as const;

const allContextRefs = [
  "context:kernel",
  "context:acquisition",
  "context:reading",
  "context:editorial",
  "context:delivery",
  "context:integrations/shared",
  ...integrationServices.map((service) => `context:integrations/${service}` as const)
] as const;

const productAreaNames = products.map((product) => `app-products-${product}` as const);

const integrationContexts: Record<string, ContextRule> = {
  "integrations/shared": {
    kind: "integration",
    entry: false,
    dependsOn: [...integrationDependsOn]
  },
  ...Object.fromEntries(
    integrationServices.map((service): [string, ContextRule] => [
      `integrations/${service}`,
      {
        kind: "integration",
        entry: false,
        dependsOn: [...integrationDependsOn, "integrations/shared"]
      }
    ])
  )
};

const appExternals = [...effectPackages, ...rivusPackages] as const;

const appNonProductAreaDefs = [
  ["app-cli", "src/app/cli"],
  ["app-config", "src/app/config"],
  ["app-render", "src/app/render"],
  ["app-rivus", "src/app/rivus"],
  ["app-layers", "src/app/layers.ts"],
  ["app-runtime", "src/app/runtime.ts"],
  ["app-products-index", "src/app/products/index.ts"]
] as const;

const appNonProductAreaNames = appNonProductAreaDefs.map(([name]) => name);
const appBaseAreaNames = appNonProductAreaNames.filter((name) => name !== "app-products-index");

const appNonProductAreas: Record<string, AreaRule> = Object.fromEntries(
  appNonProductAreaDefs.map(([name, path]): [string, AreaRule] => [
    name,
    {
      path,
      imports: [...appNonProductAreaNames, "app-products-shared", ...productAreaNames, ...allContextRefs],
      external: appExternals,
      workspace: "none",
      nodeBuiltins: true
    }
  ])
);

const productAreas: Record<string, AreaRule> = {
  "app-products-shared": {
    path: "src/app/products/shared",
    imports: [...appBaseAreaNames, "app-products-shared", ...allContextRefs],
    external: appExternals,
    workspace: "none",
    nodeBuiltins: true
  },
  ...Object.fromEntries(
    products.map((product): [string, AreaRule] => [
      `app-products-${product}`,
      {
        path: `src/app/products/${product}`,
        imports: [...appBaseAreaNames, "app-products-shared", `app-products-${product}`, ...allContextRefs],
        external: appExternals,
        workspace: "none",
        nodeBuiltins: true
      }
    ])
  )
};

export const boundaries: BoundaryManifest = {
  root,
  manifestPath: "infra/architecture/boundaries.ts",
  packages: {
    "rss-summary": {
      folder: ".",
      external: [...effectPackages, ...rivusPackages, ...infraPackages, "playwright"],
      dependsOn: [],
      contexts: {
        kernel: {
          kind: "kernel",
          entry: false,
          dependsOn: []
        },
        acquisition: {
          kind: "module",
          entry: "index.ts",
          dependsOn: ["kernel"]
        },
        reading: {
          kind: "module",
          entry: "index.ts",
          dependsOn: ["kernel"]
        },
        editorial: {
          kind: "module",
          entry: "index.ts",
          dependsOn: ["kernel", { context: "acquisition", kind: "type" }, { context: "reading", kind: "type" }]
        },
        delivery: {
          kind: "module",
          entry: "index.ts",
          dependsOn: ["kernel"]
        },
        ...integrationContexts
      },
      areas: {
        ...appNonProductAreas,
        ...productAreas
      }
    }
  },
  layers: {
    domain: {
      path: "domain",
      imports: ["domain"],
      external: false,
      workspace: "none",
      upstream: "value",
      nodeBuiltins: false,
      kindGated: false
    },
    adapters: {
      path: "domain/*/adapters",
      imports: ["domain", "adapters"],
      external: ["effect"],
      workspace: "none",
      upstream: "type",
      nodeBuiltins: false,
      kindGated: false
    },
    application: {
      path: "application",
      imports: ["domain", "adapters", "application"],
      external: effectPackages,
      workspace: "none",
      upstream: "value",
      nodeBuiltins: false,
      kindGated: false
    },
    infra: {
      path: "infra",
      imports: ["domain", "adapters", "application", "infra"],
      external: [...effectPackages, ...infraPackages],
      workspace: "none",
      upstream: "value",
      nodeBuiltins: true,
      kindGated: false
    },
    kernel: {
      path: ".",
      imports: ["kernel"],
      external: false,
      workspace: "none",
      upstream: "value",
      nodeBuiltins: false,
      kindGated: false
    },
    integration: {
      path: ".",
      imports: ["integration"],
      external: [...effectPackages, ...infraPackages, "playwright"],
      workspace: "none",
      upstream: "value",
      nodeBuiltins: true,
      kindGated: false
    }
  },
  kinds: {
    kernel: ["kernel"],
    module: ["domain", "adapters", "application", "infra"],
    integration: ["integration"]
  },
  pinned: {
    playwright: ["src/integrations/shared/browser.ts"]
  },
  syntax: [
    {
      tag: "effect-run",
      message: "Effect.run* may only be called in src/app/runtime.ts (test files excepted)",
      selectors: ["CallExpression[callee.object.name='Effect'][callee.property.name=/^run/]"],
      in: { packages: ["rss-summary"], except: ["src/app/runtime.ts"] }
    },
    {
      tag: "clock",
      message: "domain/ may not call Date.now() or new Date() without arguments",
      selectors: [
        "NewExpression[callee.name='Date'][arguments.length=0]",
        "CallExpression[callee.object.name='Date'][callee.property.name='now']"
      ],
      in: { layers: ["domain"] }
    },
    {
      tag: "process-env",
      message: "application/ may not read process.env",
      selectors: ["MemberExpression[object.name='process'][property.name='env']"],
      in: { layers: ["application"] }
    },
    {
      tag: "console",
      message: "application/ may not call console",
      selectors: ["MemberExpression[object.name='console'][property.name=/^(?:debug|error|info|log|warn)$/]"],
      in: { layers: ["application"] }
    }
  ]
};

export const sourceVocabulary = ["github", "rss", "doubao", "grok", "glm", "deepseek", "arxiv", "x.com"] as const;

/**
 * Occurrences of the source vocabulary that are part of a locked external
 * surface (CLI messages, JSON field values, persisted identities) rather than
 * hidden service knowledge. Each entry is deliberate: removing the word would
 * change behavior that golden tests or state formats pin down. Everything
 * outside this map stays banned.
 */
export const sourceVocabularyExceptions: Readonly<Record<string, readonly string[]>> = {
  // The feed-catalog rules quote the historical CLI messages ("RSS feed
  // already exists", …) and the feeds.json `type: "rss"` tag; both are the
  // product's own config/output surface, not coupling to the feed service.
  "src/acquisition/domain/source/services/catalog.ts": ["rss"],
  // SourceHealth.kind values ("rss") are part of the run-audit JSON the CLI
  // exposes; the collection use case reports them verbatim.
  "src/acquisition/application/use-cases/collect-sources.ts": ["rss"],
  // The X-account audit's `grok` receipt field and the `grok://cli/v1/`
  // budget identity are locked by the tool's JSON output and the cache keys
  // persisted in news-search.json.
  "src/acquisition/application/use-cases/collect-x-posts.ts": ["grok"],
  // Per-provider budget defaults are keyed by the provider env namespaces;
  // deepseek joins for the fallback's DEEPSEEK_SEARCH_* caps.
  "src/acquisition/application/services/budget-defaults.ts": ["doubao", "grok", "deepseek"],
  // The persisted cache schema names the providers whose pages it can store;
  // the deepseek literal is locked by the cached pages the news fallback
  // writes into news-search.json.
  "src/acquisition/infra/models/news-search.ts": ["doubao", "grok", "deepseek"],
  // The reader fallback chain's "glm" method value and failure message are
  // part of the read-original JSON contract.
  "src/reading/application/use-cases/read-original.ts": ["glm"],
  // Diagnostics records carry the provider receipt field verbatim.
  "src/delivery/application/ports.ts": ["grok"],
  // Host/display-name normalization rules for news source quality filtering,
  // not coupling to repository GitHub/X collection services.
  "src/editorial/domain/news/policies/news-quality.ts": ["github", "x.com"]
};

/**
 * DDD building blocks (agent-kit authoring conventions): the only subdirectories
 * a `domain/<concept>/` folder may contain, besides its `index.ts` facade.
 */
export const domainBuildingBlocks = [
  "aggregates",
  "entities",
  "value-objects",
  "policies",
  "adapters",
  "factories",
  "errors",
  "events",
  "services"
] as const;

/** The only loose files `application/` may keep at its root (plus their tests). */
export const applicationRootFiles = ["ports.ts", "errors.ts"] as const;

/** The only subdirectories `application/` may contain at its root. */
export const applicationRootDirs = ["use-cases", "services"] as const;

/** The only subdirectories `infra/` may contain at its root. */
export const infraRootDirs = ["repository", "models", "factories", "notifier", "platform"] as const;
