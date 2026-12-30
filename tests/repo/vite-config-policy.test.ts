import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { checkViteConfigPolicy } from "@perfectpan/lint-config/vite-config-policy";
import { describe, expect, it } from "vite-plus/test";

import { boundaries } from "../../infra/architecture/boundaries.js";
import viteConfig from "../../vite.config.js";

const repoRoot = fileURLToPath(new URL("../..", import.meta.url));

describe("vite.config.ts lint/fmt policy", () => {
  it("matches the shared @perfectpan/lint-config policy", async () => {
    const result = await checkViteConfigPolicy({
      root: repoRoot,
      configs: {
        "vite.config.ts": {
          fmt: true,
          lint: { boundaries }
        }
      }
    });
    expect(result.problems).toEqual([]);
    expect(result.configs).toContain("vite.config.ts");
  });

  it("keeps sibling tests runnable and excluded from coverage and the build", () => {
    expect(viteConfig.test?.include).toContain("src/**/*.test.ts");
    expect(viteConfig.test?.include).toContain("tests/**/*.test.ts");
    expect(viteConfig.test?.coverage?.exclude).toContain("src/**/*.test.ts");
    expect(viteConfig.test?.coverage?.thresholds).toEqual({
      statements: 85,
      branches: 75,
      functions: 90,
      lines: 85
    });

    const buildConfig = JSON.parse(readFileSync(new URL("../../tsconfig.build.json", import.meta.url), "utf8")) as {
      exclude?: string[];
    };
    expect(buildConfig.exclude).toContain("src/**/*.test.ts");
  });
});
