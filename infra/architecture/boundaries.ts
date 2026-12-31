/**
 * Authoritative module, layer, product, and integration dependency rules
 * (enforced by `@perfectpan/lint-config/boundaries` via `vite.config.ts`,
 * plus local layout/vocabulary/test-isolation/cycle checks in `infra/architecture/check.ts`).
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
export const layeredModules = ["acquisition", "editorial"] as const;

/** Modules reclassified as technical contexts (`lib/` + `infra/`). */
export const technicalModules = ["reading", "delivery"] as const;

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

const businessContexts = ["acquisition", "editorial"] as const;

const technicalContexts = ["reading", "delivery"] as const;

const moduleContexts = [...businessContexts, ...technicalContexts] as const;

const allContextRefs = [
  ...moduleContexts.map((context) => `context:${context}` as const),
  ...integrationServices.map((service) => `context:integrations/${service}` as const)
] as const;

const productAreaNames = products.map((product) => `app-products-${product}` as const);

const integrationContexts: Record<string, ContextRule> = Object.fromEntries(
  integrationServices.map((service): [string, ContextRule] => [
    `integrations/${service}`,
    {
      kind: "extension",
      entry: "index.ts",
      dependsOn: [...moduleContexts]
    }
  ])
);

const appExternals = [...effectPackages, ...rivusPackages] as const;

const appNonProductAreaDefs = [
  ["app-cli", "src/app/cli"],
  ["app-config", "src/app/config"],
  ["app-rivus", "src/app/rivus"],
  ["app-layers", "src/app/layers.ts"],
  ["app-runtime", "src/app/runtime.ts"],
  ["app-products-index", "src/app/products/index.ts"]
] as const;

const appNonProductAreaNames = appNonProductAreaDefs.map(([name]) => name);

const appNonProductAreas: Record<string, AreaRule> = Object.fromEntries(
  appNonProductAreaDefs.map(([name, path]): [string, AreaRule] => [
    name,
    {
      path,
      imports: [
        "shared",
        "integrations-shared",
        "app-render",
        ...appNonProductAreaNames,
        "app-products-shared",
        ...productAreaNames,
        ...allContextRefs
      ],
      external: appExternals,
      workspace: "none",
      nodeBuiltins: true
    }
  ])
);

const appProductBaseImports = [
  "shared",
  "integrations-shared",
  "app-config",
  "app-render",
  "app-layers",
  "app-runtime",
  "app-products-shared",
  ...allContextRefs
] as const;

const productAreas: Record<string, AreaRule> = {
  "app-products-shared": {
    path: "src/app/products/shared",
    imports: [...appProductBaseImports],
    external: appExternals,
    workspace: "none",
    nodeBuiltins: true
  },
  ...Object.fromEntries(
    products.map((product): [string, AreaRule] => [
      `app-products-${product}`,
      {
        path: `src/app/products/${product}`,
        imports: [...appProductBaseImports, `app-products-${product}`],
        external: appExternals,
        workspace: "none",
        nodeBuiltins: true
      }
    ])
  )
};

// Decoding and judging calls only; `decodeTo`/`encodeTo` combinators and `isInt`-style checks stay legal.
const SCHEMA_DECODE_CALL =
  "CallExpression[callee.object.name=/^(Schema|SchemaParser)$/][callee.property.name=/^((decode|decodeUnknown|encode|encodeUnknown)(Effect|Exit|Option|Promise|Result|Sync)|is|asserts)$/]";
const SCHEMA_ALIAS_IMPORT =
  "ImportDeclaration[source.value='effect'] > ImportSpecifier[imported.name='Schema'][local.name!='Schema'] , ImportDeclaration[source.value='effect'] > ImportSpecifier[imported.name='SchemaParser'][local.name!='SchemaParser']";

const structuralGuardSelectors = [
  "BinaryExpression[operator=/^[!=]==?$/][left.operator='typeof'][right.value='object'] , BinaryExpression[operator=/^[!=]==?$/][right.operator='typeof'][left.value='object']",
  ":matches(FunctionDeclaration, VariableDeclarator)[id.name=/^(isRecord|asRecord|isJsonObject|isObjectRecord)$/] , CallExpression[callee.object.name='Schema'][callee.property.name='is'][arguments.0.callee.object.name='Schema'][arguments.0.callee.property.name='Record'][arguments.0.arguments.0.property.name='String'][arguments.0.arguments.1.property.name='Unknown']"
];

const pureScopes = [{ layers: ["domain", "adapters", "lib"] }, { areas: ["shared", "app-render"] }] as const;
const modelScopes = [{ layers: ["domain"] }, { areas: ["shared", "app-render"] }] as const;
const clockSelectors = [
  "NewExpression[callee.name='Date'][arguments.length=0]",
  "CallExpression[callee.object.name='Date'][callee.property.name='now']"
] as const;

const domainForbiddenGlobals = [
  "Buffer",
  "__dirname",
  "__filename",
  "clearImmediate",
  "clearInterval",
  "clearTimeout",
  "console",
  "fetch",
  "global",
  "localStorage",
  "navigator",
  "performance",
  "process",
  "queueMicrotask",
  "require",
  "sessionStorage",
  "setImmediate",
  "setInterval",
  "setTimeout",
  "WebSocket",
  "Worker",
  "XMLHttpRequest"
] as const;

export const boundaries: BoundaryManifest = {
  root,
  manifestPath: "infra/architecture/boundaries.ts",
  packages: {
    "rss-summary": {
      folder: ".",
      external: [...effectPackages, ...rivusPackages, ...infraPackages, "playwright"],
      dependsOn: [],
      exports: {
        "./rivus-plugin": "value",
        "./rivus-schedules": "value"
      },
      entries: [
        { file: "src/app/cli/main.ts", exportStar: false },
        { file: "src/app/rivus/plugin.ts", exportStar: false },
        { file: "src/app/rivus/schedules.ts", exportStar: false }
      ],
      contexts: {
        acquisition: {
          kind: "business",
          entry: "index.ts",
          dependsOn: []
        },
        reading: {
          kind: "technical",
          entry: "index.ts",
          dependsOn: []
        },
        editorial: {
          kind: "business",
          entry: "index.ts",
          dependsOn: [
            { context: "acquisition", kind: "type" },
            { context: "reading", kind: "type" }
          ]
        },
        delivery: {
          kind: "technical",
          entry: "index.ts",
          dependsOn: []
        },
        ...integrationContexts
      },
      areas: {
        shared: {
          path: "src/kernel",
          imports: ["shared"],
          external: false,
          workspace: "none",
          nodeBuiltins: false
        },
        "integrations-shared": {
          path: "src/integrations/shared",
          imports: ["shared", "integrations-shared", ...moduleContexts.map((c) => `context:${c}` as const)],
          external: [...effectPackages, ...infraPackages, "playwright"],
          workspace: "none",
          nodeBuiltins: true
        },
        "app-render": {
          path: "src/app/render",
          imports: ["shared", "app-render", ...moduleContexts.map((c) => `context:${c}` as const)],
          external: false,
          workspace: "none",
          nodeBuiltins: false
        },
        entry: {
          imports: [
            "shared",
            "integrations-shared",
            "app-render",
            ...appNonProductAreaNames,
            "app-products-shared",
            ...productAreaNames,
            ...allContextRefs
          ],
          external: appExternals,
          workspace: "none",
          nodeBuiltins: true
        },
        ...appNonProductAreas,
        ...productAreas
      }
    }
  },
  layers: {
    domain: {
      path: "domain",
      imports: ["domain", "area:shared"],
      external: false,
      workspace: "none",
      upstream: "type",
      nodeBuiltins: false
    },
    adapters: {
      path: "domain/*/adapters",
      imports: ["domain", "adapters", "lib", "area:shared"],
      external: ["effect"],
      workspace: "none",
      upstream: "type",
      nodeBuiltins: false
    },
    application: {
      path: "application",
      imports: ["domain", "adapters", "application", "area:shared"],
      external: effectPackages,
      workspace: "none",
      upstream: "value",
      nodeBuiltins: false
    },
    infra: {
      path: "infra",
      imports: ["domain", "adapters", "application", "infra", "area:shared"],
      external: [...effectPackages, ...infraPackages],
      workspace: "none",
      upstream: "value",
      nodeBuiltins: true,
      kindGated: false
    },
    "technical-infra": {
      path: "infra",
      imports: ["lib", "technical-infra", "area:shared"],
      external: [...effectPackages, ...infraPackages],
      workspace: "none",
      upstream: "value",
      nodeBuiltins: true,
      kindGated: false
    },
    lib: {
      path: "lib",
      imports: ["lib", "area:shared"],
      external: ["effect"],
      workspace: "none",
      upstream: "type",
      nodeBuiltins: false
    },
    extension: {
      path: ".",
      imports: ["extension", "area:shared", "area:integrations-shared"],
      external: [...effectPackages, ...infraPackages],
      workspace: "none",
      upstream: "value",
      nodeBuiltins: true
    }
  },
  kinds: {
    business: ["domain", "adapters", "application", "infra", "lib"],
    technical: ["lib", "technical-infra"],
    extension: ["extension"]
  },
  pinned: {
    playwright: ["src/integrations/shared/browser.ts"]
  },
  importNames: [
    {
      specifier: "effect",
      allow: ["Schema", "SchemaIssue", "Result"],
      tag: "domain-effect",
      in: { layers: ["adapters", "lib"] }
    }
  ],
  globals: pureScopes.map((scope) => ({ names: domainForbiddenGlobals, tag: "domain-global", in: scope })),
  syntax: [
    {
      tag: "effect-run",
      message: "Effect.run* may only be called in src/app/runtime.ts (test files excepted)",
      selectors: ["CallExpression[callee.object.name='Effect'][callee.property.name=/^run/]"],
      in: { packages: ["rss-summary"], except: ["src/app/runtime.ts"] }
    },
    ...pureScopes.map((scope) => ({
      tag: "clock",
      message: "pure layers may not call Date.now() or new Date() without arguments",
      selectors: clockSelectors,
      in: scope
    })),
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
    },
    ...modelScopes.map((scope) => ({
      tag: "model-decode",
      message: "model and pure layers hold no Schema decode/encode/is/asserts calls; decode in adapters or boundaries",
      selectors: [SCHEMA_DECODE_CALL, SCHEMA_ALIAS_IMPORT],
      in: scope
    })),
    {
      tag: "structural-guard",
      message:
        "decode unknown data at its entry with Effect Schema; avoid typeof-object checks, record-guard names, or Schema.is(Schema.Record(String, Unknown))",
      selectors: structuralGuardSelectors,
      in: { packages: ["rss-summary"] }
    },
    {
      tag: "context-kind",
      message: "extension contexts do not allow infra/ (infra/architecture/boundaries.ts)",
      selectors: ["Program"],
      in: { kinds: ["extension"], files: ["src/integrations/*/infra/**"] }
    },
    {
      tag: "facade-export-star",
      message: "context facades must list re-exported names explicitly instead of export *",
      selectors: ["ExportAllDeclaration"],
      in: { layers: ["public"] }
    },
    {
      tag: "facade-purity",
      message: "context facades may only re-export names from their owners",
      selectors: [
        "Program > :not(ExportNamedDeclaration, ExportAllDeclaration)",
        "ExportNamedDeclaration[source=null]"
      ],
      in: { layers: ["public"] }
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
  "src/acquisition/domain/source/catalog.ts": ["rss"],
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
  "src/reading/infra/read-original.ts": ["glm"],
  // Diagnostics records carry the provider receipt field verbatim.
  "src/delivery/infra/ports.ts": ["grok"],
  // Daily AI editorial policy and evidence rules quote "Grok 整理" provenance
  // and exclude arXiv hosts before fetching.
  "src/editorial/domain/daily-ai/daily-ai.ts": ["arxiv", "grok"],
  // Host/display-name normalization rules for news source quality filtering,
  // not coupling to repository GitHub/X collection services.
  "src/editorial/domain/news/news-quality.ts": ["github", "x.com"]
};

/**
 * Only structural subdirectories allowed inside a business `domain/<concept>/`
 * folder (besides cohesive concept files and `index.ts`):
 * - `adapters/` isolates pure `effect/Schema` boundary decoders;
 * - `aggregates/` isolates true write-side aggregates (`SearchBudget`).
 */
export const domainAllowedSubdirs = ["adapters", "aggregates"] as const;

/** The only loose files `application/` may keep at its root (plus their tests). */
export const applicationRootFiles = ["ports.ts", "errors.ts"] as const;

/** The only subdirectories `application/` may contain at its root. */
export const applicationRootDirs = ["use-cases", "services"] as const;

/** The only subdirectories `infra/` may contain at its root. */
export const infraRootDirs = ["repository", "models", "factories", "notifier"] as const;
