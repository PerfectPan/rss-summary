/**
 * Delivery module: the delivered/researched ledger, Daily AI receipts, run
 * records, notification, and the repositories persisting them.
 */
export { filterUndelivered, filterUnresearched, markDelivered, type FeedState } from "./lib/feed-state.js";
/** @internal */
export { createEmptyFeedState } from "./lib/feed-state.js";
export { createDailyAiDeliveryReceipt, type DailyAiDeliveryReceipt } from "./lib/daily-ai-receipt.js";
export type { RunAudit, RunSourceResult } from "./lib/run-audit.js";
/** @internal */
export type { RunDelivery } from "./lib/run-audit.js";
export { Notifier, FeedStateStore, RunArchive, DiagnosticsStore } from "./infra/ports.js";
/** @internal */
export type { DailyAiDiagnosticSnapshot } from "./infra/ports.js";
export { deliver } from "./infra/deliver.js";
export { recordResearch } from "./infra/record-research.js";
export { listRuns, listFailedRuns, runArtifactForLabel, readRunArtifact } from "./infra/inspect-runs.js";
/** @internal */
export { NotifierLive } from "./infra/notifier.js";
export { loadFeedState, saveFeedState } from "./infra/feed-state-file.js";
/** @internal */
export { FeedStateFileLive } from "./infra/feed-state-file.js";
/** @internal */
export {
  listRunArtifacts,
  loadRunArtifact,
  runArtifactLabel,
  saveRunArtifact,
  RunArchiveFilesLive
} from "./infra/run-archive-files.js";
export { saveDailyAiDiagnostics } from "./infra/diagnostics-file.js";
export { DeliveryLive, type DeliveryOptions } from "./infra/live.js";
