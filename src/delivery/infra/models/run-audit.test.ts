import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";

import { decodeStoredRunAudit } from "./run-audit.js";

const fixturePath = new URL(
  "../../../../tests/fixtures/state/runs/2026-08-16/subscriptions-040000-00000000.json",
  import.meta.url
);

describe("decodeStoredRunAudit", () => {
  it("decodes the golden archive fixture with identical field order", () => {
    const raw = readFileSync(fixturePath, "utf8");
    const decoded = decodeStoredRunAudit(JSON.parse(raw));
    expect(`${JSON.stringify(decoded, null, 2)}\n`).toBe(raw);
  });

  it("accepts optional editorialSelection and rejects unsupported versions", () => {
    const raw: Record<string, unknown> = {
      ...JSON.parse(readFileSync(fixturePath, "utf8")),
      editorialSelection: {
        selectedCount: 1,
        decisions: [{ ref: "r1", selected: true, reason: "relevant" }]
      }
    };
    const decoded = decodeStoredRunAudit(raw);
    expect(decoded.editorialSelection?.selectedCount).toBe(1);
    expect(() => decodeStoredRunAudit({ ...raw, version: 3 })).toThrow(/version/u);
    expect(() => decodeStoredRunAudit({ ...raw, delivery: undefined })).toThrow(/delivery/u);
  });
});
