import { Layer } from "effect";

import { DiagnosticsFileLive } from "./diagnostics-file.js";
import { FeedStateFileLive } from "./feed-state-file.js";
import { NotifierLive, type NotifierOptions } from "./notifier.js";
import { DiagnosticsStore, FeedStateStore, Notifier, RunArchive } from "./ports.js";
import { RunArchiveFilesLive } from "./run-archive-files.js";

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
