import { describe, expect, it } from "vite-plus/test";

import { candidateIdentity } from "../../../../integrations/shared/index.js";
import type { CandidateProject } from "../../../index.js";
import {
  applyEditorialSelectionToAudit,
  auditReasonWhenFiltered,
  decideCandidate,
  runAuditCounts
} from "./candidate-decision.js";

function candidate(repo: string, score: number, matchedInterests: string[] = []): CandidateProject {
  return {
    repo,
    source: "rss",
    category: "article",
    score,
    actors: ["Example"],
    eventTypes: ["article"],
    reasons: [],
    matchedInterests,
    events: []
  };
}

describe("run audit candidate decisions", () => {
  it("records selected output depth and explicit filter reasons", () => {
    const selected = candidate("selected", 70, ["agent"]);
    const filtered = candidate("filtered", 20);

    expect(decideCandidate(selected, [selected], () => "unused", candidateIdentity)).toMatchObject({
      status: "selected",
      depth: "summary",
      presentationReasonCode: "interest-match",
      presentationEvidence: "agent",
      reason: "selected for expanded summary: interest-match (agent)"
    });
    expect(
      decideCandidate(filtered, [selected], () => "already delivered", candidateIdentity, {
        semanticSummaries: true
      })
    ).toMatchObject({
      status: "filtered",
      depth: "summary",
      presentationReasonCode: "semantic-summary",
      reason: "already delivered"
    });
  });

  it("counts selected and research-pending candidates", () => {
    const candidates = [
      candidate("a", 10),
      { ...candidate("b", 20), category: "paper" as const },
      { ...candidate("c", 30), category: "paper" as const }
    ];
    expect(runAuditCounts({ fetched: 9, inWindow: 3, ranked: 7, candidates })).toEqual({
      fetched: 9,
      inWindow: 3,
      ranked: 7,
      selected: 1,
      researchPending: 2
    });
  });

  it("binds the shared filtered reason for papers outside research and delegates the rest", () => {
    const researched = { ...candidate("researched", 10), category: "paper" as const };
    const pending = { ...candidate("pending", 10), category: "paper" as const };
    const excluded = { ...candidate("excluded", 10), category: "paper" as const };
    const reason = auditReasonWhenFiltered(new Set([researched, pending]), (value) =>
      value === researched ? "candidate was already researched" : undefined
    );

    expect(reason(excluded)).toBe("paper abstract did not pass interest or quota");
    expect(reason(pending)).toBe("not selected");
    expect(reason(researched)).toBe("candidate was already researched");
  });
});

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
