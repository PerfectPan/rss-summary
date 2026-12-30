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

/** Drop leading "../" run when it exactly reaches the repository root. */
export function stripRootEscape(path: string): string | undefined {
  let current = path;
  while (current.startsWith("../")) {
    current = current.slice(3);
  }
  return current.startsWith("..") ? undefined : current;
}

export function parseSource(filePath: string, source: string) {
  const parsed = parseSync(filePath, source);
  if (parsed.errors.length > 0) {
    throw new Error(`failed to parse ${filePath}: ${parsed.errors.map((error) => error.message).join("; ")}`);
  }
  return parsed;
}

/** Extracts static value-import and value re-export specifiers (excluding type-only declarations/specifiers). */
function readValueImportSpecifiers(filePath: string, source: string): string[] {
  const parsed = parseSource(filePath, source);
  const specifiers: string[] = [];
  for (const entry of parsed.module.staticImports) {
    if (entry.entries.length === 0) {
      // Side-effect import (`import "./polyfill.js"`) is a value edge.
      specifiers.push(entry.moduleRequest.value);
      continue;
    }
    if (entry.entries.some((item) => !item.isType)) {
      specifiers.push(entry.moduleRequest.value);
    }
  }
  for (const entry of parsed.module.staticExports) {
    const seen = new Set<string>();
    for (const item of entry.entries) {
      if (item.moduleRequest !== null && !item.isType && !seen.has(item.moduleRequest.value)) {
        seen.add(item.moduleRequest.value);
        specifiers.push(item.moduleRequest.value);
      }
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
