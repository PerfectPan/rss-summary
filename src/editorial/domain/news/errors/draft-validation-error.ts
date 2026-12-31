import type { NewsEditorialIssue } from "../value-objects/news.js";

export class NewsDraftValidationError extends Error {
  readonly code = "NEWS_DRAFT_VALIDATION_FAILED";

  constructor(readonly issues: readonly NewsEditorialIssue[]) {
    super("News editorial draft must contain at least one valid item");
    this.name = "NewsDraftValidationError";
  }
}
