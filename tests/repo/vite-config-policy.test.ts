import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { defineLint, fmt } from "@perfectpan/lint-config/vite-plus";
import { resolveConfigFromFile } from "vite-plus";
import { describe, expect, it } from "vite-plus/test";

// Snapshot the shared config before resolving vite.config.ts so in-place mutation cannot mask drift.
const baselineFmt = structuredClone(fmt);
const baselineLint = structuredClone(defineLint());

const repoRoot = fileURLToPath(new URL("../..", import.meta.url));
const forbiddenRootConfigs =
  /^(?:\.oxlintrc(?:\.jsonc?)?|oxlint\.config\.[cm]?[jt]s|\.oxfmtrc(?:\.jsonc?)?|oxfmt\.config\.[cm]?[jt]s|\.eslintignore|\.prettierignore|vite\.config\.(?:[cm]?js|[cm]ts))$/;

const expectedFmtIgnores = [
  "dist/**",
  "coverage/**",
  "node_modules/**",
  "docs/**",
  "tests/fixtures/**",
  "feeds.json",
  "industry-feeds.json",
  "news-topics.json",
  "pnpm-lock.yaml",
  "package.json",
  "scripts/**"
];

const expectedLintIgnores = ["dist/**", "coverage/**", "node_modules/**", "scripts/**"];

const expectedLintRules = {
  ...baselineLint.rules,
  "no-console": ["error", { allow: ["error", "warn"] }],
  "vitest/expect-expect": [
    "error",
    {
      assertFunctionNames: ["expect", "expectFileMessage", "expectTypedNodeCause", "matchSnapshot", "matchDoubao"]
    }
  ],
  "vite-plus/prefer-vite-plus-imports": "error"
};

const expectedJsPlugins = [
  ...(baselineLint.jsPlugins ?? []),
  {
    name: "vite-plus",
    specifier: "vite-plus/oxlint-plugin"
  }
];

describe("vite.config.ts lint/fmt policy", () => {
  it("preserves the shared @perfectpan/lint-config/vite-plus baseline without relaxing rules", async () => {
    const resolved = await resolveConfigFromFile(path.join(repoRoot, "vite.config.ts"));
    expect(resolved).toBeDefined();

    expect(resolved.fmt).toStrictEqual({
      ...baselineFmt,
      ignorePatterns: [...baselineFmt.ignorePatterns, ...expectedFmtIgnores]
    });

    expect(resolved.lint).toStrictEqual({
      ...baselineLint,
      ignorePatterns: expectedLintIgnores,
      rules: expectedLintRules,
      jsPlugins: expectedJsPlugins
    });
  });

  it("forbids standalone lint/fmt configs and alternate vite config files at the repository root", () => {
    const violations = readdirSync(repoRoot).filter((entry) => forbiddenRootConfigs.test(entry));
    expect(violations).toEqual([]);
  });
});
