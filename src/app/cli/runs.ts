import { existsSync } from "node:fs";
import { isAbsolute, join } from "node:path";

import type { Effect } from "effect";

import { listFailedRuns, listRuns, readRunArtifact, runArtifactForLabel, RunArchive } from "../../delivery/index.js";
import { errorMessage } from "../../kernel/index.js";
import { writeUsage, type Writable } from "../products/shared/cli.js";
import { runPluginEffect } from "../runtime.js";

function run<A, E>(effect: Effect.Effect<A, E, RunArchive>): Promise<A> {
  return runPluginEffect(effect);
}

function valueFor(argv: string[], flag: string): string | undefined {
  const index = argv.indexOf(flag);
  const value = index >= 0 ? argv[index + 1] : undefined;
  return value && !value.startsWith("--") ? value : undefined;
}

const runsUsage = [
  "rss-summary runs list [--dir .state/runs]",
  "rss-summary runs failures [--dir .state/runs]",
  "rss-summary runs show <artifact-path-or-label> [--dir .state/runs]"
];

async function runRunsList(command: "list" | "failures", root: string, stdout: Writable): Promise<number> {
  const artifacts = await run((command === "failures" ? listFailedRuns : listRuns)(root));
  if (artifacts.length === 0) {
    stdout.write(command === "failures" ? "No failed runs.\n" : "No run artifacts.\n");
    return 0;
  }
  for (const { path, run: entry } of artifacts) {
    const sourceFailures = entry.sources.filter((source) => source.status === "failed").length;
    stdout.write(
      `${entry.generatedAt}  ${entry.product}  ${entry.delivery.status}  ${entry.counts.selected} selected  ${sourceFailures} source failures  state:${entry.delivery.stateStatus}  ${path}\n`
    );
  }
  return 0;
}

async function runRunsShow(requested: string | undefined, root: string, stdout: Writable): Promise<number> {
  if (!requested || requested.startsWith("--")) {
    throw new Error("runs show requires an artifact path or run label.");
  }
  const directPath = isAbsolute(requested) || existsSync(requested) ? requested : join(root, requested);
  const path = directPath.endsWith(".json") ? directPath : await run(runArtifactForLabel(root, requested));
  if (!path) {
    throw new Error(`Run artifact not found: ${requested}`);
  }
  const stored = await run(readRunArtifact(path));
  stdout.write(`${JSON.stringify(stored, null, 2)}\n`);
  return 0;
}

function isHelpFlag(command: string): boolean {
  return command === "help" || command === "--help" || command === "-h";
}

export async function runRunsCommand(
  argv: string[],
  deps: { stdout?: Writable; stderr?: Writable; env?: NodeJS.ProcessEnv } = {}
): Promise<number> {
  const stdout = deps.stdout ?? process.stdout;
  const stderr = deps.stderr ?? process.stderr;
  const env = deps.env ?? process.env;
  const command = argv[0] ?? "list";
  const root = valueFor(argv, "--dir") ?? env.FEED_RUN_LOG_DIR ?? ".state/runs";

  try {
    if (command === "list" || command === "failures") {
      return await runRunsList(command, root, stdout);
    }
    if (command === "show") {
      return await runRunsShow(argv[1], root, stdout);
    }
    writeUsage(stdout, runsUsage);
    return isHelpFlag(command) ? 0 : 1;
  } catch (error) {
    stderr.write(`${errorMessage(error)}\n`);
    return 1;
  }
}
