import { describe, expect, it } from "vite-plus/test";

import { NewsDraftValidationError } from "./draft-validation-error.js";

describe("NewsDraftValidationError", () => {
  it("exposes the stable validation code and preserves all issues", () => {
    const issues = [
      {
        index: 0,
        refs: ["ev-1"],
        reason: "non-chinese-text" as const,
        message: "headline must be written in Simplified Chinese"
      }
    ];
    const error = new NewsDraftValidationError(issues);

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("NewsDraftValidationError");
    expect(error.code).toBe("NEWS_DRAFT_VALIDATION_FAILED");
    expect(error.message).toContain("at least one valid item");
    expect(error.issues).toEqual(issues);
  });
});
