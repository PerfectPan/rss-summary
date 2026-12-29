import { fileURLToPath } from "node:url";

import { checkViteConfigPolicy } from "@perfectpan/lint-config/vite-config-policy";
import { describe, expect, it } from "vite-plus/test";

import { boundaries } from "../../scripts/architecture/boundaries.js";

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
});
