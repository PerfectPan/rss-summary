import { describe, expect, it } from "vite-plus/test";

import { applyEditorialSelectionToAudit } from "./candidate.js";

describe("applyEditorialSelectionToAudit", () => {
  it("records selection decisions, updates selected count, and marks rejected or omitted candidates filtered", () => {
    const audit = {
      counts: { fetched: 3, inWindow: 3, ranked: 3, selected: 3, researchPending: 0 },
      candidates: [
        { key: "kept", reason: "selected for one-line delivery", status: "selected" },
        { key: "rejected", reason: "selected for one-line delivery", status: "selected" },
        { key: "omitted", reason: "selected for one-line delivery", status: "selected" }
      ]
    };
    const decisions = [
      { ref: "kept", selected: true, reason: "high impact" },
      { ref: "rejected", selected: false, reason: "low signal" }
    ];

    expect(applyEditorialSelectionToAudit(audit, decisions, 1)).toEqual({
      counts: { fetched: 3, inWindow: 3, ranked: 3, selected: 1, researchPending: 0 },
      candidates: [
        { key: "kept", reason: "selected for one-line delivery", status: "selected" },
        { key: "rejected", reason: "low signal", status: "filtered" },
        { key: "omitted", reason: "AI selection omitted this item", status: "filtered" }
      ],
      editorialSelection: {
        decisions,
        selectedCount: 1
      }
    });
  });
});
