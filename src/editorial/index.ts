export type { CandidateDecision } from "./domain/decision/index.js";
export { buildDailyAiDigest } from "./domain/daily-ai/adapters/digest.js";
/** @internal */
export { validateEditorialDraft } from "./domain/daily-ai/adapters/editorial-draft.js";
export {
  cleanDailyAiTitle,
  dailyAiCategories,
  dailyAiCategoryDefinitions,
  dailyAiReasonMaxLength,
  industryEvidence
} from "./domain/daily-ai/index.js";
export type { DailyAiDigest, DailyAiEditorialItem, DailyAiEvidence } from "./domain/daily-ai/index.js";
export {
  validateSubscriptionResearch,
  validateSubscriptionSelectionDraft
} from "./domain/evidence/adapters/validation.js";
/** @internal */
export { validateSubscriptionEditorialDraft } from "./domain/evidence/adapters/validation.js";
export { assembleSubscriptionEditorial } from "./domain/evidence/adapters/evidence.js";
export { excludeSubscriptionResearchFailures, subscriptionSummaryMaxLength } from "./domain/evidence/index.js";
export type { SubscriptionEvidence } from "./domain/evidence/index.js";
export {
  applyEditorialSelectionToAudit,
  repositoryFactsForCandidate,
  scoreAcquired,
  selectCandidatePresentationSections,
  selectResearchCandidates
} from "./domain/subscription/index.js";
/** @internal */
export { presentationDecisionForCandidate, presentationDepthForCandidate } from "./domain/subscription/index.js";
export type { CandidateProject } from "./domain/subscription/index.js";
export { assembleSubscriptionEvidence, selectedSubscriptionCandidates } from "./domain/evidence/index.js";
export { decideCandidate } from "./domain/decision/index.js";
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
} from "./domain/news/index.js";
export { validateNewsEditorialDraft } from "./domain/news/adapters/editorial-draft.js";
export {
  buildNewsStoriesWithAudit,
  NewsDraftValidationError,
  normalizeNewsSourceName,
  projectNewsHit,
  publicationFitsWindow,
  selectNewsStoriesWithAudit
} from "./domain/news/index.js";
export type { DomainNewsTopic, DomainNewsTopicQuery } from "./domain/news/index.js";
export type { NewsAuditRequest, NewsSourceStatus } from "./domain/news/index.js";
export { buildNewsAudit, summarizeNewsSources } from "./domain/news/index.js";
export type {
  NewsBriefAuditDraft,
  NewsNativeReceipt,
  NewsQueryAuditDraft,
  NewsQueryFailure,
  NewsQueryPage,
  NewsQuerySettlement
} from "./domain/news/index.js";
