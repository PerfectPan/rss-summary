import type { DailyAiEditorialIssue } from "../value-objects/digest.js";

export class DailyAiDraftValidationError extends Error {
  readonly code = "DAILY_AI_DRAFT_VALIDATION_FAILED";

  constructor(readonly issues: readonly DailyAiEditorialIssue[]) {
    super("Daily AI editorial draft must contain at least one valid item");
    this.name = "DailyAiDraftValidationError";
  }
}
