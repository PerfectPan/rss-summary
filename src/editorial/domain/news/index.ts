export {
  buildNewsAudit,
  summarizeNewsSources,
  type NewsAuditRequest,
  type NewsBriefAuditDraft,
  type NewsNativeReceipt,
  type NewsQueryAuditDraft,
  type NewsQueryFailure,
  type NewsQueryPage,
  type NewsQuerySettlement,
  type NewsSourceStatus
} from "./news-audit.js";
export { buildNewsStoriesWithAudit, publicationFitsWindow, selectNewsStoriesWithAudit } from "./news-funnel.js";
export { newsEditorialPolicy } from "./news-quality.js";
export {
  NewsDraftValidationError,
  projectNewsEvidencePool,
  projectNewsHit,
  resolveNewsBriefWindow,
  validateNewsCatchUpWindow,
  type NewsBriefEdition,
  type NewsEditorialIssue,
  type NewsEvidence,
  type NewsHitDecision,
  type NewsQueryIntent,
  type NewsSearchHit,
  type NewsSourcePolicy,
  type NewsStory,
  type NewsStoryDecision,
  type NewsTimeWindow,
  type NewsTopic as DomainNewsTopic,
  type NewsTopicQuery as DomainNewsTopicQuery,
  type SelectedNewsStory
} from "./news.js";
/** @internal */
export { resolveNewsEditionWindow } from "./news.js";
