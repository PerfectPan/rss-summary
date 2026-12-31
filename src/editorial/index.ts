export type { CandidateDecision } from "./domain/decision/services/candidate-decision.js";
export { buildDailyAiDigest } from "./domain/daily-ai/adapters/editorial-draft.js";
/** @internal */
export { validateEditorialDraft } from "./domain/daily-ai/adapters/editorial-draft.js";
export {
  dailyAiCategories,
  dailyAiEditorialPolicy,
  dailyAiReasonMaxLength,
  isDailyAiPaperSource,
  isWithinDailyAiWindow,
  resolveDailyAiWindow,
  xPostEvidence
} from "./domain/daily-ai/services/daily-ai.js";
export { industryEvidence } from "./domain/daily-ai/services/digest.js";
/** @internal */
export { dailyAiCategoryDefinitions } from "./domain/daily-ai/services/daily-ai.js";
export type { DailyAiDigest, DailyAiEditorialItem, DailyAiEvidence } from "./domain/daily-ai/value-objects/digest.js";
export {
  assembleSubscriptionEditorial,
  validateSubscriptionResearch,
  validateSubscriptionSelectionDraft
} from "./domain/evidence/adapters/validation.js";
/** @internal */
export { validateSubscriptionEditorialDraft } from "./domain/evidence/adapters/validation.js";
export { excludeUnverifiedSubscriptionResearch } from "./domain/evidence/services/evidence.js";
export { subscriptionSummaryMaxLength } from "./domain/evidence/services/validation.js";
export type { SubscriptionEvidence } from "./domain/evidence/services/evidence.js";
export { applyEditorialSelectionToAudit } from "./domain/decision/services/candidate-decision.js";
export {
  repositoryFactsForCandidate,
  selectCandidatePresentationSections
} from "./domain/subscription/services/presentation.js";
export { scoreAcquired, selectResearchCandidates } from "./domain/subscription/services/scoring.js";
/** @internal */
export {
  presentationDecisionForCandidate,
  presentationDepthForCandidate
} from "./domain/subscription/services/presentation.js";
export type { CandidateProject } from "./domain/subscription/value-objects/candidate.js";
export { assembleSubscriptionEvidence, selectedSubscriptionCandidates } from "./domain/evidence/services/evidence.js";
export {
  auditReasonWhenFiltered,
  decideCandidate,
  runAuditCounts
} from "./domain/decision/services/candidate-decision.js";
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
} from "./domain/news/value-objects/news.js";
export { validateNewsEditorialDraft } from "./domain/news/adapters/editorial-draft.js";
export { NewsDraftValidationError } from "./domain/news/errors/draft-validation-error.js";
export {
  buildNewsStoriesWithAudit,
  publicationFitsWindow,
  selectNewsStoriesWithAudit
} from "./domain/news/services/news-funnel.js";
export { newsEditorialPolicy } from "./domain/news/services/news-quality.js";
export {
  projectNewsEvidencePool,
  projectNewsHit,
  resolveNewsBriefWindow,
  validateNewsCatchUpWindow
} from "./domain/news/services/news.js";
/** @internal */
export { resolveNewsEditionWindow } from "./domain/news/services/news.js";
export type {
  NewsTopic as DomainNewsTopic,
  NewsTopicQuery as DomainNewsTopicQuery
} from "./domain/news/value-objects/news.js";
export type { NewsAuditRequest, NewsSourceStatus } from "./domain/news/services/news-audit.js";
export { buildNewsAudit, summarizeNewsSources } from "./domain/news/services/news-audit.js";
export type {
  NewsBriefAuditDraft,
  NewsNativeReceipt,
  NewsQueryAuditDraft,
  NewsQueryFailure,
  NewsQueryPage,
  NewsQuerySettlement
} from "./domain/news/services/news-audit.js";
