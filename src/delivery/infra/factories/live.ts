import { Layer } from "effect";

import { DiagnosticsStore, FeedStateStore, Notifier, RunArchive } from "../../application/ports.js";
import { NotifierLive, type NotifierOptions } from "../notifier/notifier.js";
import { DiagnosticsFileLive } from "../repository/diagnostics-file.js";
import { FeedStateFileLive } from "../repository/feed-state-file.js";
import { RunArchiveFilesLive } from "../repository/run-archive-files.js";

export type DeliveryOptions = NotifierOptions & {
  /** Environment used to resolve the diagnostics directory. */
  readonly env?: NodeJS.ProcessEnv;
};

export const DeliveryLive = (
  options: DeliveryOptions = {}
): Layer.Layer<Notifier | FeedStateStore | RunArchive | DiagnosticsStore> =>
  Layer.mergeAll(
    NotifierLive(options),
    FeedStateFileLive,
    RunArchiveFilesLive,
    DiagnosticsFileLive(options.env ?? process.env)
  );
