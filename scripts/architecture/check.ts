import { posix } from "node:path";

import { checkManifest, missingBoundaryRules } from "@perfectpan/lint-config/boundaries";
import type { OxlintConfig } from "vite-plus/lint";

import {
  applicationRootDirs,
  applicationRootFiles,
  boundaries,
  domainBuildingBlocks,
  infraRootDirs,
  integrationsModule,
  layeredModules,
  modules,
  sourceVocabulary,
  sourceVocabularyExceptions,
  type AnyModule,
  type ModuleName,
} from "./boundaries.js";

export type SourceInput = {
  path: string;
  source: string;
};

export type Violation = {
  file: string;
  message: string;
  rule: string;
};

type LayerName = "app" | "application" | "domain" | "entry" | "infra" | "integration" | "kernel";

type Location = {
  layer: LayerName;
  module: AnyModule;
  test: boolean;
};

const planned = new Set<string>([...modules, integrationsModule]);
const sourceWord = new RegExp(`\\b(?:${sourceVocabulary.map(escapeRegExp).join("|")})\\b`, "giu");

/**
 * Checks the repository-local invariants that sit outside `@perfectpan/lint-config/boundaries`:
 * directory layout (`concept-structure`, `application-root`, `infra-root`), business-module
 * `source-vocabulary`, and sibling-test cross-module import isolation.
 */
export function checkLocalBoundaries(files: readonly SourceInput[]): Violation[] {
  const violations: Violation[] = [];
  for (const file of files) {
    violations.push(...checkStructure(file.path));
    const location = locate(file.path);
    if (!location) continue;
    if (location.test) {
      violations.push(...checkTestImports(file, location));
    } else {
      violations.push(...checkSourceVocabulary(file, location));
    }
  }
  return violations.sort((left, right) =>
    `${left.file}\0${left.rule}\0${left.message}`.localeCompare(
      `${right.file}\0${right.rule}\0${right.message}`,
    ),
  );
}

/** Validates the shared BoundaryManifest on disk and verifies `vite.config.ts` wires it cleanly. */
export function checkManifestIntegration(lintConfig: OxlintConfig | undefined): {
  manifestProblems: string[];
  missingRules: string[];
} {
  return {
    manifestProblems: checkManifest(boundaries).problems,
    missingRules: missingBoundaryRules(lintConfig, boundaries),
  };
}

/**
 * Layout rules from the agent-kit conventions: a `domain/<concept>/` folder
 * holds only its building-block subdirectories and the `index.ts` facade
 * (loose `*.test.ts` siblings excepted); `application/` keeps only `ports.ts`
 * and `errors.ts` beside its agreed subdirectories; `infra/` keeps no loose
 * files at its root.
 */
function checkStructure(path: string): Violation[] {
  const parts = path.replace(/\\/gu, "/").split("/");
  if (parts[0] !== "src" || parts.length < 3) return [];
  const [, module, layer] = parts;
  if (module === undefined || !(layeredModules as readonly string[]).includes(module)) return [];
  const rest = parts.slice(3);
  if (layer === "domain") {
    const [concept, child] = rest;
    if (!concept || !child || rest.length < 2) return [];
    if (rest.length === 2) {
      const allowed = child === "index.ts" || child.endsWith(".test.ts");
      if (!allowed) {
        return [
          violation(
            path,
            "concept-structure",
            `domain/${concept}/ may contain only building-block directories and index.ts (plus sibling tests)`,
          ),
        ];
      }
      return [];
    }
    if (!(domainBuildingBlocks as readonly string[]).includes(child)) {
      return [
        violation(
          path,
          "concept-structure",
          `domain/${concept}/${child} is not a DDD building block (${domainBuildingBlocks.join(", ")})`,
        ),
      ];
    }
    return [];
  }
  if (layer === "application") {
    if (rest.length === 1) {
      const allowed = (applicationRootFiles as readonly string[]).some(
        (name) => rest[0] === name || rest[0] === name.replace(/\.ts$/u, ".test.ts"),
      );
      if (!allowed) {
        return [
          violation(
            path,
            "application-root",
            `application/ may keep only ${applicationRootFiles.join(", ")} at its root`,
          ),
        ];
      }
      return [];
    }
    if (!(applicationRootDirs as readonly string[]).includes(rest[0]!)) {
      return [
        violation(
          path,
          "application-root",
          `application/${rest[0]} is not an agreed application directory (${applicationRootDirs.join(", ")})`,
        ),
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
        violation(
          path,
          "infra-root",
          `infra/${rest[0]} is not an agreed infra directory (${infraRootDirs.join(", ")})`,
        ),
      ];
    }
    return [];
  }
  return [];
}

/**
 * Business modules may not name a provider in domain, application, infra, or
 * their entry facade: naming a service means depending on it, and the place
 * for that knowledge is src/integrations/. `integrations/` and `app/` are
 * exempt, and the package's own "rss-summary" name never counts.
 */
function checkSourceVocabulary(file: SourceInput, location: Location): Violation[] {
  const vocabularyChecked =
    location.module !== "kernel" &&
    (location.layer === "domain" ||
      location.layer === "application" ||
      location.layer === "infra" ||
      location.layer === "entry");
  if (!vocabularyChecked) return [];
  const words = [
    ...new Set(
      (file.source.replace(/rss-summary/gu, "").match(sourceWord) ?? []).map((word) =>
        word.toLowerCase(),
      ),
    ),
  ]
    .filter((word) => !(sourceVocabularyExceptions[file.path] ?? []).includes(word))
    .sort();
  if (words.length === 0) return [];
  return [violation(file.path, "source-vocabulary", `concept directory contains ${words.join(", ")}`)];
}

/**
 * Sibling tests (`*.test.ts`) are exempt from their layer's dependency rules —
 * they may use `node:*`, Effect, and substitute layers — but they may not reach
 * into another module's internals: cross-module imports go through the module's
 * `index.ts` (any direction, because tests legitimately verify combinations of
 * modules). Shared suites under `tests/support/` are the only files outside
 * `src/` they may import.
 */
function checkTestImports(file: SourceInput, location: Location): Violation[] {
  const violations: Violation[] = [];
  for (const specifier of readImportSpecifiers(file.source)) {
    if (!specifier.startsWith(".")) continue;
    const resolved = resolveRelative(file.path, specifier);
    const targetPath = stripRootEscape(resolved);
    if (targetPath !== undefined && targetPath.startsWith("tests/support/")) continue;
    const target = targetPath === undefined ? undefined : locate(targetPath);
    if (!target) {
      violations.push(violation(file.path, "relative-escape", `${specifier} leaves src/`));
      continue;
    }
    // Integrations are test-visible at file level: sibling tests substitute
    // transports and assert against mapper output, and business-module tests
    // verify combinations against the same anti-corruption layer the app uses.
    if (target.module === integrationsModule) continue;
    if (target.module === location.module) continue;
    if (!isModuleIndex(targetPath!)) {
      violations.push(
        violation(
          file.path,
          "deep-import",
          `tests may import ${target.module} only through index.ts`,
        ),
      );
    }
  }
  return violations;
}

type Token =
  | { kind: "ident"; value: string }
  | { kind: "string"; value: string }
  | { kind: "punct"; value: string }
  | { kind: "literal" };

/**
 * Minimal comment- and string-aware scanner for static/re-export/dynamic import
 * specifiers in TypeScript test files without needing the TS 6 compiler API.
 */
function readImportSpecifiers(source: string): string[] {
  const tokens = tokenize(source);
  const specifiers: string[] = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]!;
    const prev = i > 0 ? tokens[i - 1] : undefined;
    const next = tokens[i + 1];
    if (token.kind !== "ident") continue;
    if (prev?.kind === "punct" && prev.value === ".") continue;
    if (token.value === "from" && next?.kind === "string") {
      specifiers.push(next.value);
      continue;
    }
    if (token.value === "import" && next?.kind === "string") {
      specifiers.push(next.value);
      continue;
    }
    if (
      token.value === "import" &&
      next?.kind === "punct" &&
      next.value === "(" &&
      tokens[i + 2]?.kind === "string"
    ) {
      specifiers.push(tokens[i + 2]!.value);
    }
  }
  return specifiers;
}

const REGEX_PRECEDING_KEYWORDS = new Set([
  "await",
  "case",
  "default",
  "delete",
  "do",
  "else",
  "in",
  "instanceof",
  "new",
  "of",
  "return",
  "throw",
  "typeof",
  "void",
  "yield"
]);

function allowsRegexLiteral(prev: Token | undefined): boolean {
  if (prev === undefined) {
    return true;
  }
  if (prev.kind === "ident") {
    return REGEX_PRECEDING_KEYWORDS.has(prev.value);
  }
  if (prev.kind === "string" || prev.kind === "literal") {
    return false;
  }
  return !")]`0123456789".includes(prev.value);
}

function skipRegexLiteral(source: string, start: number): number {
  let inCharClass = false;
  return scanEscaped(source, start, (ch, i) => {
    if (ch === "\n") {
      return i;
    }
    if (ch === "[") {
      inCharClass = true;
    } else if (ch === "]") {
      inCharClass = false;
    } else if (ch === "/" && !inCharClass) {
      let end = i + 1;
      while (end < source.length && /[A-Za-z]/u.test(source[end]!)) {
        end += 1;
      }
      return end;
    }
    return undefined;
  });
}

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const len = source.length;
  const templateBraceDepths: number[] = [];

  while (i < len) {
    const ch = source[i]!;
    if (/\s/u.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === "/" && source[i + 1] === "/") {
      i += 2;
      while (i < len && source[i] !== "\n") i += 1;
      continue;
    }
    if (ch === "/" && source[i + 1] === "*") {
      i += 2;
      while (i + 1 < len && !(source[i] === "*" && source[i + 1] === "/")) i += 1;
      i += 2;
      continue;
    }
    if (ch === "/" && allowsRegexLiteral(tokens.at(-1))) {
      i = skipRegexLiteral(source, i + 1);
      tokens.push({ kind: "literal" });
      continue;
    }
    if (ch === "'" || ch === '"') {
      const quote = ch;
      i += 1;
      let value = "";
      while (i < len && source[i] !== quote) {
        if (source[i] === "\\" && i + 1 < len) {
          value += source[i + 1]!;
          i += 2;
        } else {
          value += source[i]!;
          i += 1;
        }
      }
      i += 1;
      tokens.push({ kind: "string", value });
      continue;
    }
    if (ch === "`") {
      i = consumeTemplateSegment(source, i + 1, templateBraceDepths, tokens);
      continue;
    }
    if (ch === "{" && templateBraceDepths.length > 0) {
      templateBraceDepths[templateBraceDepths.length - 1]! += 1;
      tokens.push({ kind: "punct", value: ch });
      i += 1;
      continue;
    }
    if (ch === "}" && templateBraceDepths.length > 0) {
      const top = templateBraceDepths[templateBraceDepths.length - 1]!;
      if (top === 0) {
        templateBraceDepths.pop();
        i = consumeTemplateSegment(source, i + 1, templateBraceDepths, tokens);
        continue;
      }
      templateBraceDepths[templateBraceDepths.length - 1] = top - 1;
      tokens.push({ kind: "punct", value: ch });
      i += 1;
      continue;
    }
    if (/[A-Za-z_$]/u.test(ch)) {
      const start = i;
      i += 1;
      while (i < len && /[A-Za-z0-9_$]/u.test(source[i]!)) i += 1;
      tokens.push({ kind: "ident", value: source.slice(start, i) });
      continue;
    }
    tokens.push({ kind: "punct", value: ch });
    i += 1;
  }
  return tokens;
}

function scanEscaped(
  source: string,
  start: number,
  onChar: (ch: string, index: number) => number | undefined
): number {
  let i = start;
  while (i < source.length) {
    const ch = source[i]!;
    if (ch === "\\" && i + 1 < source.length) {
      i += 2;
      continue;
    }
    const stop = onChar(ch, i);
    if (stop !== undefined) {
      return stop;
    }
    i += 1;
  }
  return i;
}

function consumeTemplateSegment(
  source: string,
  start: number,
  templateBraceDepths: number[],
  tokens: Token[]
): number {
  const depthBefore = templateBraceDepths.length;
  const end = scanEscaped(source, start, (ch, i) => {
    if (ch === "`") {
      return i + 1;
    }
    if (ch === "$" && source[i + 1] === "{") {
      templateBraceDepths.push(0);
      return i + 2;
    }
    return undefined;
  });
  tokens.push(
    templateBraceDepths.length > depthBefore ? { kind: "punct", value: "${" } : { kind: "literal" }
  );
  return end;
}

/** Drop leading "../" run when it exactly reaches the repository root. */
function stripRootEscape(path: string): string | undefined {
  let current = path;
  while (current.startsWith("../")) current = current.slice(3);
  return current.startsWith("..") ? undefined : current;
}

function locate(path: string): Location | undefined {
  const normalized = path.replace(/\\/gu, "/").replace(/^\.\//u, "");
  if (!normalized.startsWith("src/")) return undefined;
  const test = normalized.endsWith(".test.ts");
  const parts = normalized.slice("src/".length).split("/");
  const [head, ...rest] = parts;
  if (!head || (rest.length === 0 && !normalized.endsWith(".ts"))) return undefined;
  if (head === integrationsModule) return { layer: "integration", module: integrationsModule, test };
  if (planned.has(head)) return locatePlanned(head as ModuleName, rest, test);
  return undefined;
}

function locatePlanned(moduleName: ModuleName, parts: string[], test: boolean): Location | undefined {
  if (moduleName === "kernel") return { layer: "kernel", module: moduleName, test };
  if (moduleName === "app") return { layer: "app", module: moduleName, test };
  if (parts.length === 1 && parts[0] === "index.ts") return { layer: "entry", module: moduleName, test };
  const [layer] = parts;
  if (layer === "domain" && parts.length > 2) return { layer: "domain", module: moduleName, test };
  if (layer === "application" && parts.length > 1) return { layer: "application", module: moduleName, test };
  if (layer === "infra" && parts.length > 1) return { layer: "infra", module: moduleName, test };
  return undefined;
}

function resolveRelative(file: string, specifier: string): string {
  const target = posix.normalize(posix.join(posix.dirname(file), specifier)).replace(/\.js$/u, "");
  return target.endsWith(".ts") ? target : `${target}.ts`;
}

function isModuleIndex(path: string): boolean {
  return /\/index\.ts$/u.test(path) && path.split("/").length === 3;
}

function violation(file: string, rule: string, message: string): Violation {
  return { file, message, rule };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}
