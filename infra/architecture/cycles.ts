import { posix } from "node:path";

import { parseSync } from "vite-plus";

type SourceInput = {
  path: string;
  source: string;
};

export function resolveRelative(file: string, specifier: string): string {
  const target = posix.normalize(posix.join(posix.dirname(file), specifier)).replace(/\.js$/u, "");
  return target.endsWith(".ts") ? target : `${target}.ts`;
}

/** Return `undefined` whenever a normalized relative path escapes the repository root. */
export function stripRootEscape(path: string): string | undefined {
  return path === ".." || path.startsWith("../") ? undefined : path;
}

export function parseSource(filePath: string, source: string) {
  const parsed = parseSync(filePath, source);
  if (parsed.errors.length > 0) {
    throw new Error(`failed to parse ${filePath}: ${parsed.errors.map((error) => error.message).join("; ")}`);
  }
  return parsed;
}

/**
 * Extracts runtime import and re-export specifiers under `verbatimModuleSyntax`.
 * Inline type specifiers (`import { type T } from "./b.js"`) still emit `import {} from "./b.js"`
 * at runtime, so only `import type` / `export type` declarations are excluded.
 */
function readValueImportSpecifiers(filePath: string, source: string): string[] {
  const parsed = parseSource(filePath, source);
  const specifiers: string[] = [];
  for (const statement of parsed.program.body) {
    if (statement.type === "ImportDeclaration" && statement.importKind !== "type") {
      specifiers.push(statement.source.value);
    } else if (
      statement.type === "ExportNamedDeclaration" &&
      statement.source !== null &&
      statement.exportKind !== "type"
    ) {
      specifiers.push(statement.source.value);
    } else if (statement.type === "ExportAllDeclaration" && statement.exportKind !== "type") {
      specifiers.push(statement.source.value);
    }
  }
  return specifiers;
}

/** Detects value-import cycles (including self-loops) across production source files using Tarjan SCC. */
export function checkValueImportCycles(files: readonly SourceInput[]): string[][] {
  const normalized = files
    .filter((file) => file.path.startsWith("src/") && !file.path.endsWith(".test.ts"))
    .map((file) => ({ path: file.path.replace(/\\/gu, "/").replace(/^\.\//u, ""), source: file.source }));
  const known = new Set(normalized.map((file) => file.path));
  const adjacency = new Map<string, string[]>();
  for (const file of normalized) {
    const edges = new Set<string>();
    for (const specifier of readValueImportSpecifiers(file.path, file.source)) {
      if (!specifier.startsWith(".")) {
        continue;
      }
      const target = stripRootEscape(resolveRelative(file.path, specifier));
      if (target !== undefined && known.has(target)) {
        edges.add(target);
      }
    }
    adjacency.set(file.path, [...edges].sort());
  }

  let nextIndex = 0;
  const indices = new Map<string, number>();
  const lowlinks = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const cycles: string[][] = [];

  function strongConnect(node: string): void {
    const index = nextIndex++;
    indices.set(node, index);
    lowlinks.set(node, index);
    stack.push(node);
    onStack.add(node);

    for (const neighbor of adjacency.get(node) ?? []) {
      if (!indices.has(neighbor)) {
        strongConnect(neighbor);
        lowlinks.set(node, Math.min(lowlinks.get(node)!, lowlinks.get(neighbor)!));
      } else if (onStack.has(neighbor)) {
        lowlinks.set(node, Math.min(lowlinks.get(node)!, indices.get(neighbor)!));
      }
    }

    if (lowlinks.get(node) === indices.get(node)) {
      const component: string[] = [];
      let member: string;
      do {
        member = stack.pop()!;
        onStack.delete(member);
        component.push(member);
      } while (member !== node);
      if (component.length > 1 || (adjacency.get(node) ?? []).includes(node)) {
        cycles.push(component.sort());
      }
    }
  }

  for (const node of [...known].sort()) {
    if (!indices.has(node)) {
      strongConnect(node);
    }
  }
  return cycles.sort((left, right) => left[0]!.localeCompare(right[0]!));
}
