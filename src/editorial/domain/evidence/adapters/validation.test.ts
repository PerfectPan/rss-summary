import { describe, expect, it } from "vite-plus/test";

import type { SubscriptionEvidence } from "../value-objects/evidence.js";
import {
  decodeSubscriptionEditorialDraft,
  decodeSubscriptionResearch,
  decodeSubscriptionSelectionDraft,
  validateSubscriptionEditorialDraft,
  validateSubscriptionResearch,
  validateSubscriptionSelectionDraft
} from "./validation.js";

const evidence: SubscriptionEvidence[] = [
  {
    facts: [],
    id: "publication:https://example.com/post",
    kind: "article",
    rawText: "A post about runtime updates.",
    sourceName: "Example",
    summaryPolicy: "required",
    title: "Post",
    url: "https://example.com/post"
  }
];

describe("subscription evidence validation adapters", () => {
  it("distinguishes absent, invalid, and array inputs", () => {
    expect(decodeSubscriptionEditorialDraft(undefined)).toEqual({ kind: "absent" });
    expect(decodeSubscriptionEditorialDraft("bad")).toEqual({ kind: "invalid" });
    expect(decodeSubscriptionResearch(undefined)).toEqual({ kind: "absent" });
    expect(decodeSubscriptionResearch("bad")).toEqual({ kind: "invalid" });
    expect(decodeSubscriptionSelectionDraft("bad")).toEqual({ kind: "invalid" });

    expect(() => validateSubscriptionEditorialDraft("bad", evidence)).toThrow("editorial output must be an array");
    expect(() => validateSubscriptionEditorialDraft([null], evidence)).toThrow("editorial item must be an object");
    expect(validateSubscriptionResearch(undefined, evidence)).toEqual([]);
    expect(() => validateSubscriptionResearch("bad", evidence)).toThrow("research output must be an array");
    expect(() => validateSubscriptionResearch([null], evidence)).toThrow("research item must be an object");
    expect(() => validateSubscriptionSelectionDraft("bad", evidence)).toThrow("selection output must be an array");
    expect(() => validateSubscriptionSelectionDraft([null], evidence)).toThrow("selection item must be an object");
  });

  it("drops non-string and non-boolean fields so policy errors stay authoritative", () => {
    const ref = evidence[0]!.id;
    expect(() => validateSubscriptionEditorialDraft([{ ref, summary: 123 }], evidence)).toThrow(
      "summary must be a string"
    );
    expect(() =>
      validateSubscriptionSelectionDraft([{ ref, selected: "yes", reason: "valid reason" }], evidence)
    ).toThrow(`selection must specify selected: ${ref}`);
    expect(() => validateSubscriptionSelectionDraft([{ ref, selected: true, reason: 123 }], evidence)).toThrow(
      "selection reason must be a string"
    );
  });
});
