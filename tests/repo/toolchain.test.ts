import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vite-plus/test";

/** The installed vite-plus manifest is the source of truth for the toolchain versions. */
type VitePlusManifest = {
  dependencies?: Record<string, string>;
  version?: string;
};

function catalogMismatches(catalog: Readonly<Record<string, string>>, vitePlus: VitePlusManifest): string[] {
  const mismatches: string[] = [];
  const version = vitePlus.version ?? "(unknown)";
  // vite-plus 0.2.7 has no `vite` dependency of its own; it ships the unified
  // core under `@voidzero-dev/vite-plus-core`, which the catalog aliases as vite.
  const core = vitePlus.dependencies?.["@voidzero-dev/vite-plus-core"] ?? "(none)";
  const expectedVite = `npm:@voidzero-dev/vite-plus-core@${core}`;
  const vite = catalog.vite ?? "(missing)";
  if (vite !== expectedVite) {
    mismatches.push(
      `pnpm-workspace.yaml catalog entry vite is "${vite}", but the installed vite-plus ${version} ` +
        `depends on @voidzero-dev/vite-plus-core "${core}"; set the catalog entry to "${expectedVite}" and run pnpm install`
    );
  }
  const vitest = vitePlus.dependencies?.vitest ?? "(none)";
  const pinnedVitest = catalog.vitest ?? "(missing)";
  if (pinnedVitest !== vitest) {
    mismatches.push(
      `pnpm-workspace.yaml catalog entry vitest is "${pinnedVitest}", but the installed vite-plus ${version} ` +
        `depends on vitest "${vitest}"; set the catalog entry to "${vitest}" and run pnpm install`
    );
  }
  // vite-plus 0.2.7 does not depend on the coverage provider itself; the
  // repository pins it in lockstep with the catalog's vitest because the v8
  // provider must match the vitest version exactly.
  const coverage = catalog["@vitest/coverage-v8"] ?? "(missing)";
  if (coverage !== pinnedVitest) {
    mismatches.push(
      `pnpm-workspace.yaml catalog entry @vitest/coverage-v8 is "${coverage}", but the catalog's vitest entry is ` +
        `"${pinnedVitest}"; set the catalog entry to "${pinnedVitest}" and run pnpm install`
    );
  }
  return mismatches;
}

describe("vite-plus toolchain", () => {
  it("keeps the catalog's vite, vitest and @vitest/coverage-v8 aligned with the installed vite-plus", () => {
    const root = fileURLToPath(new URL("../../", import.meta.url));
    const catalog = JSON.parse(
      execFileSync("pnpm", ["config", "get", "catalog", "--json"], { cwd: root, encoding: "utf8" })
    ) as Record<string, string>;
    const manifest = createRequire(import.meta.url).resolve("vite-plus/package.json");
    const vitePlus = JSON.parse(readFileSync(manifest, "utf8")) as VitePlusManifest;
    const version = vitePlus.version ?? "(unknown)";
    if ((catalog["vite-plus"] ?? "(missing)") !== version) {
      throw new Error(
        `Installed vite-plus ${version} does not match pnpm-workspace.yaml catalog vite-plus ` +
          `"${catalog["vite-plus"] ?? "(missing)"}"; run pnpm install`
      );
    }
    expect(catalogMismatches(catalog, vitePlus)).toEqual([]);
  });
});
