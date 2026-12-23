export { NewsDraftValidationError } from "./errors/news-draft.js";
export { projectNewsHit } from "./factories/news-hit.js";
export { validateNewsEditorialDraft } from "./policies/editorial-draft.js";
export {
  buildNewsStoriesWithAudit,
  publicationFitsWindow,
  selectNewsStoriesWithAudit
} from "./policies/news-funnel.js";
export { normalizeNewsSourceName } from "./policies/news-quality.js";
export { buildNewsAudit, summarizeNewsSources } from "./services/news-audit.js";
export type {
  NewsAuditRequest,
  NewsBriefAuditDraft,
  NewsNativeReceipt,
  NewsQueryAuditDraft,
  NewsQueryFailure,
  NewsQueryPage,
  NewsQuerySettlement,
  NewsSourceStatus
} from "./value-objects/news-audit.js";
export type {
  NewsBriefEdition,
  NewsEditorialIssue,
  NewsEvidence,
  NewsHitDecision,
  NewsQueryIntent,
  NewsSearchHit,
  NewsSourcePolicy,
  NewsStory,
  NewsStoryDecision,
  NewsTimeWindow,
  SelectedNewsStory
} from "./value-objects/news.js";
export type { NewsTopic as DomainNewsTopic, NewsTopicQuery as DomainNewsTopicQuery } from "./value-objects/news.js";
