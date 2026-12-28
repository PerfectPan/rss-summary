import { join } from "node:path";

/**
 * State-directory policy. Defaults are the literal relative `.state/…` paths,
 * independent of the working directory. `RIVUS_DEPLOYMENT_STATE_DIR` redirects
 * Rivus-owned state only, leaving CLI feed and industry ledgers alone.
 */
const defaultStateDir = ".state";

export const defaultStateFile = `${defaultStateDir}/feed-state.json`;
export const defaultIndustryStateFile = `${defaultStateDir}/industry-state.json`;
export const defaultRunLogDir = `${defaultStateDir}/runs`;
export const defaultGithubHomeStorageState = `${defaultStateDir}/github-home-storage.json`;

/** Root for Rivus-deployment-owned state; undefined when the override is unset.
 * @internal
 */
export function deploymentStateRoot(env: NodeJS.ProcessEnv): string | undefined {
  return env.RIVUS_DEPLOYMENT_STATE_DIR || undefined;
}

function rivusStateDir(env: NodeJS.ProcessEnv): string {
  const root = deploymentStateRoot(env);
  return root ? join(root, "rss-summary") : defaultStateDir;
}

export function codexResetStateFile(env: NodeJS.ProcessEnv): string {
  return join(rivusStateDir(env), "codex-reset.json");
}

/** Diagnostics directory for the Daily AI tool, matching delivery's layout.
 * @internal
 */
export function dailyAiDiagnosticsDir(env: NodeJS.ProcessEnv): string {
  return join(rivusStateDir(env), "daily-ai");
}
