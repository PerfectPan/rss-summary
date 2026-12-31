import { checkManifest, missingBoundaryRules } from "@perfectpan/lint-config/boundaries";
import { Visitor } from "vite-plus";
import type { OxlintConfig } from "vite-plus/lint";

import {
  applicationRootDirs,
  applicationRootFiles,
  boundaries,
  domainAllowedSubdirs,
  infraRootDirs,
  integrationsModule,
  layeredModules,
  modules,
  sourceVocabulary,
  sourceVocabularyExceptions,
  technicalModules,
  type AnyModule,
  type ModuleName
} from "./boundaries.js";
import { parseSource, resolveRelative, stripRootEscape } from "./cycles.js";

export type SourceInput = {
  path: string;
  source: string;
};

export type Violation = {
  file: string;
  message: string;
  rule: string;
};

type LayerName = "app" | "application" | "domain" | "entry" | "infra" | "integration" | "kernel" | "lib";

type Location = {
  layer: LayerName;
  module: AnyModule;
  test: boolean;
};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

function violation(file: string, rule: string, message: string): Violation {
  return { file, message, rule };
}

function isModuleIndex(path: string): boolean {
  const parts = path.split("/");
  return path.endsWith("/index.ts") && (parts.length === 3 || (parts[1] === integrationsModule && parts.length === 4));
}

function integrationServiceOf(path: string): string | undefined {
  const parts = path.replace(/\\/gu, "/").split("/");
  if (parts[0] === "src" && parts[1] === integrationsModule && parts.length >= 3) {
    return parts[2];
  }
  return undefined;
}

function appProductOf(path: string): string | undefined {
  const parts = path.replace(/\\/gu, "/").split("/");
  if (parts[0] === "src" && parts[1] === "app" && parts[2] === "products" && parts.length >= 5) {
    const product = parts[3];
    if (product && product !== "shared") {
      return product;
    }
  }
  return undefined;
}

function isModuleName(value: string): value is ModuleName {
  return modules.some((name) => name === value);
}

function locatePlanned(moduleName: ModuleName, parts: string[], test: boolean): Location | undefined {
  if (moduleName === "kernel") {
    return { layer: "kernel", module: moduleName, test };
  }
  if (moduleName === "app") {
    return { layer: "app", module: moduleName, test };
  }
  if (parts.length === 1 && parts[0] === "index.ts") {
    return { layer: "entry", module: moduleName, test };
  }
  const [layer] = parts;
  if (layer === "lib" && parts.length > 1) {
    return { layer: "lib", module: moduleName, test };
  }
  if (layer === "infra" && parts.length > 1) {
    return { layer: "infra", module: moduleName, test };
  }
  if ((technicalModules as readonly string[]).includes(moduleName)) {
    return undefined;
  }
  if (layer === "domain" && parts.length > 1) {
    return { layer: "domain", module: moduleName, test };
  }
  if (layer === "application" && parts.length > 1) {
    return { layer: "application", module: moduleName, test };
  }
  return undefined;
}

function locate(path: string): Location | undefined {
  const normalized = path.replace(/\\/gu, "/").replace(/^\.\//u, "");
  if (!normalized.startsWith("src/")) {
    return undefined;
  }
  const test = normalized.endsWith(".test.ts");
  const parts = normalized.slice("src/".length).split("/");
  const [head, ...rest] = parts;
  if (!head || (rest.length === 0 && !normalized.endsWith(".ts"))) {
    return undefined;
  }
  if (head === integrationsModule) {
    return { layer: "integration", module: integrationsModule, test };
  }
  if (isModuleName(head)) {
    return locatePlanned(head, rest, test);
  }
  return undefined;
}

/** Extracts static, re-export, dynamic, require, and type-level import specifiers via vite-plus's Oxc parser. */
function readImportSpecifiers(filePath: string, source: string): string[] {
  const parsed = parseSource(filePath, source);
  const specifiers: string[] = [];
  for (const entry of parsed.module.staticImports) {
    specifiers.push(entry.moduleRequest.value);
  }
  for (const entry of parsed.module.staticExports) {
    const seen = new Set<string>();
    for (const item of entry.entries) {
      if (item.moduleRequest !== null && !seen.has(item.moduleRequest.value)) {
        seen.add(item.moduleRequest.value);
        specifiers.push(item.moduleRequest.value);
      }
    }
  }
  new Visitor({
    ImportExpression(node) {
      if (node.source.type === "Literal" && typeof node.source.value === "string") {
        specifiers.push(node.source.value);
      } else if (
        node.source.type === "TemplateLiteral" &&
        node.source.expressions.length === 0 &&
        node.source.quasis.length === 1 &&
        typeof node.source.quasis[0]?.value.cooked === "string"
      ) {
        specifiers.push(node.source.quasis[0].value.cooked);
      }
    },
    CallExpression(node) {
      if (
        node.callee.type === "Identifier" &&
        node.callee.name === "require" &&
        node.arguments[0]?.type === "Literal" &&
        typeof node.arguments[0].value === "string"
      ) {
        specifiers.push(node.arguments[0].value);
      }
    },
    TSImportType(node) {
      if (typeof node.source.value === "string") {
        specifiers.push(node.source.value);
      }
    },
    TSExternalModuleReference(node) {
      if (typeof node.expression.value === "string") {
        specifiers.push(node.expression.value);
      }
    }
  }).visit(parsed.program);
  return specifiers;
}

const sourceWord = new RegExp(`\\b(?:${sourceVocabulary.map(escapeRegExp).join("|")})\\b`, "giu");

/**
 * Layout rules for business (`layeredModules`) contexts: a `domain/<concept>/`
 * folder keeps cohesive concept files and `index.ts` directly at its root,
 * with only `adapters/` (pure `effect/Schema` decoders) and `aggregates/`
 * (true write-side aggregates) allowed as subdirectories. `application/` keeps
 * only `ports.ts` and `errors.ts` beside its agreed subdirectories; `infra/`
 * keeps no loose files at its root. Technical contexts (`lib/` + `infra/`) are
 * governed directly by `@perfectpan/lint-config/boundaries`.
 */
function checkDomainStructure(path: string, module: string, rest: string[]): Violation[] {
  const [concept, child] = rest;
  if (!concept) {
    return [];
  }
  if (rest.length === 1) {
    return [
      violation(path, "concept-structure", "domain/ files must live inside a concept directory domain/<concept>/")
    ];
  }
  if ((domainAllowedSubdirs as readonly string[]).includes(concept)) {
    const message =
      concept === "aggregates"
        ? "aggregates/ is reserved for the SearchBudget aggregate under acquisition/domain/budget/"
        : `${concept}/ is reserved for domain/<concept>/${concept}/, not a top-level domain directory`;
    return [violation(path, "concept-structure", message)];
  }
  if (!child || rest.length === 2) {
    return [];
  }
  if (!(domainAllowedSubdirs as readonly string[]).includes(child)) {
    return [
      violation(
        path,
        "concept-structure",
        `domain/${concept}/${child} is not an allowed domain subdirectory (${domainAllowedSubdirs.join(", ")}); place cohesive concept files directly under domain/${concept}/`
      )
    ];
  }
  if (child === "aggregates" && !(module === "acquisition" && concept === "budget")) {
    return [
      violation(
        path,
        "concept-structure",
        "aggregates/ is reserved for the SearchBudget aggregate under acquisition/domain/budget/"
      )
    ];
  }
  if (rest.length > 3) {
    return [violation(path, "concept-structure", `domain/${concept}/${child}/ may not contain nested subdirectories`)];
  }
  return [];
}

function checkStructure(path: string): Violation[] {
  const parts = path.replace(/\\/gu, "/").split("/");
  if (parts[0] !== "src" || parts.length < 3) {
    return [];
  }
  const [, module, layer] = parts;
  if (!module || !(layeredModules as readonly string[]).includes(module)) {
    return [];
  }
  const rest = parts.slice(3);
  if (layer === "domain") {
    return checkDomainStructure(path, module, rest);
  }
  if (layer === "application") {
    if (rest.length === 1) {
      const allowed = (applicationRootFiles as readonly string[]).some(
        (name) => rest[0] === name || rest[0] === name.replace(/\.ts$/u, ".test.ts")
      );
      if (!allowed) {
        return [
          violation(
            path,
            "application-root",
            `application/ may keep only ${applicationRootFiles.join(", ")} at its root`
          )
        ];
      }
      return [];
    }
    if (!(applicationRootDirs as readonly string[]).includes(rest[0]!)) {
      return [
        violation(
          path,
          "application-root",
          `application/${rest[0]} is not an agreed application directory (${applicationRootDirs.join(", ")})`
        )
      ];
    }
    return [];
  }
  if (layer === "infra") {
    if (rest.length === 1) {
      return [violation(path, "infra-root", "infra/ may not keep loose files at its root")];
    }
    if (!(infraRootDirs as readonly string[]).includes(rest[0]!)) {
      return [
        violation(path, "infra-root", `infra/${rest[0]} is not an agreed infra directory (${infraRootDirs.join(", ")})`)
      ];
    }
    return [];
  }
  return [];
}

/**
 * Module contexts (business and technical) may not name a provider in domain,
 * lib, application, infra, or their entry facade: naming a service means
 * depending on it, and the place for that knowledge is src/integrations/.
 * `integrations/` and `app/` are exempt, and the package's own "rss-summary"
 * name never counts.
 */
function checkSourceVocabulary(file: SourceInput, location: Location): Violation[] {
  const vocabularyChecked =
    location.module !== "kernel" &&
    (location.layer === "domain" ||
      location.layer === "lib" ||
      location.layer === "application" ||
      location.layer === "infra" ||
      location.layer === "entry");
  if (!vocabularyChecked) {
    return [];
  }
  const words = [
    ...new Set((file.source.replace(/rss-summary/gu, "").match(sourceWord) ?? []).map((word) => word.toLowerCase()))
  ]
    .filter((word) => !(sourceVocabularyExceptions[file.path] ?? []).includes(word))
    .sort();
  if (words.length === 0) {
    return [];
  }
  return [violation(file.path, "source-vocabulary", `concept directory contains ${words.join(", ")}`)];
}

/**
 * Sibling tests (`*.test.ts`) are exempt from their layer's dependency rules —
 * they may use `node:*`, Effect, and substitute layers — but they may not reach
 * into another module's internals: cross-module imports go through the module's
 * `index.ts` (any direction, because tests legitimately verify combinations of
 * modules). Product tests may not import another product's files, and
 * cross-module tests importing `integrations/<service>` must go through its
 * `index.ts` facade. `tests/support/` helpers are likewise restricted to
 * facades (except `src/kernel` and `src/integrations/shared/index.ts`).
 */
function checkSupportImport(filePath: string, target: Location, targetPath: string): Violation | undefined {
  if (target.module === "kernel" || isModuleIndex(targetPath)) {
    return undefined;
  }
  const label =
    target.module === integrationsModule ? `integrations/${integrationServiceOf(targetPath) ?? ""}` : target.module;
  return violation(filePath, "deep-import", `tests/support may import ${label} only through index.ts`);
}

function checkIntegrationTestImport(
  filePath: string,
  location: Location,
  sourceService: string | undefined,
  targetPath: string
): Violation | undefined {
  const targetService = integrationServiceOf(targetPath);
  if (
    location.module === integrationsModule &&
    (targetService === "shared" || (sourceService !== undefined && targetService === sourceService))
  ) {
    return undefined;
  }
  if (isModuleIndex(targetPath)) {
    return undefined;
  }
  return violation(
    filePath,
    "deep-import",
    `tests may import integrations/${targetService ?? ""} only through index.ts`
  );
}

function checkSingleTestImport(
  filePath: string,
  location: Location | undefined,
  specifier: string
): Violation | undefined {
  if (!specifier.startsWith(".")) {
    return undefined;
  }
  const targetPath = stripRootEscape(resolveRelative(filePath, specifier));
  if (targetPath !== undefined && targetPath.startsWith("tests/support/")) {
    return undefined;
  }
  const target = targetPath === undefined ? undefined : locate(targetPath);
  if (!target || targetPath === undefined) {
    return violation(filePath, "relative-escape", `${specifier} leaves src/`);
  }
  if (!location) {
    return checkSupportImport(filePath, target, targetPath);
  }
  if (target.module === integrationsModule) {
    return checkIntegrationTestImport(filePath, location, integrationServiceOf(filePath), targetPath);
  }
  const sourceProduct = appProductOf(filePath);
  if (target.module === "app" && sourceProduct !== undefined) {
    const targetProduct = appProductOf(targetPath);
    if (targetProduct !== undefined && targetProduct !== sourceProduct) {
      return violation(
        filePath,
        "cross-product-test",
        `product test (${sourceProduct}) may not import another product (${targetProduct})`
      );
    }
    return undefined;
  }
  if (target.module === location.module || isModuleIndex(targetPath)) {
    return undefined;
  }
  return violation(filePath, "deep-import", `tests may import ${target.module} only through index.ts`);
}

function checkTestImports(file: SourceInput, location: Location | undefined): Violation[] {
  const violations: Violation[] = [];
  for (const specifier of readImportSpecifiers(file.path, file.source)) {
    const issue = checkSingleTestImport(file.path, location, specifier);
    if (issue) {
      violations.push(issue);
    }
  }
  return violations;
}

/**
 * Checks the repository-local invariants that sit outside `@perfectpan/lint-config/boundaries`:
 * directory layout (`concept-structure`, `application-root`, `infra-root`), module-context
 * `source-vocabulary`, sibling-test cross-module/cross-product isolation, and `tests/support/`
 * facade-only imports.
 */
export function checkLocalBoundaries(files: readonly SourceInput[]): Violation[] {
  const violations: Violation[] = [];
  for (const file of files) {
    violations.push(...checkStructure(file.path));
    if (file.path.startsWith("tests/support/")) {
      violations.push(...checkTestImports(file, undefined));
      continue;
    }
    const location = locate(file.path);
    if (!location) {
      continue;
    }
    if (location.test) {
      violations.push(...checkTestImports(file, location));
    } else {
      violations.push(...checkSourceVocabulary(file, location));
    }
  }
  return violations.sort((left, right) =>
    `${left.file}\0${left.rule}\0${left.message}`.localeCompare(`${right.file}\0${right.rule}\0${right.message}`)
  );
}

export { checkValueImportCycles } from "./cycles.js";

/** Validates the shared BoundaryManifest on disk and verifies `vite.config.ts` wires it cleanly. */
export function checkManifestIntegration(lintConfig: OxlintConfig | undefined): {
  manifestProblems: string[];
  missingRules: string[];
} {
  return {
    manifestProblems: checkManifest(boundaries).problems,
    missingRules: missingBoundaryRules(lintConfig, boundaries)
  };
}
