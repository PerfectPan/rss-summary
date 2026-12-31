import { describe, expect, it } from "vite-plus/test";

import { DailyAiDraftValidationError } from "./draft-validation-error.js";

describe("DailyAiDraftValidationError", () => {
  it("exposes the stable validation code and preserves all issues", () => {
    const issues = [
      {
        index: 0,
        refs: ["x:1"],
        reason: "unknown-reference" as const,
        message: "unknown evidence reference"
      }
    ];
    const error = new DailyAiDraftValidationError(issues);

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("DailyAiDraftValidationError");
    expect(error.code).toBe("DAILY_AI_DRAFT_VALIDATION_FAILED");
    expect(error.message).toContain("at least one valid item");
    expect(error.issues).toEqual(issues);
  });
});
