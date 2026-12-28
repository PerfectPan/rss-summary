import { loadFeedState, markDelivered, saveFeedState } from "../../delivery/index.js";
import { backupResets } from "../../integrations/codex-resets/index.js";
import { latestGlobal, scheduledResets } from "../../integrations/did-codex-reset/index.js";
import { resetClient, type ResetPost } from "../../integrations/shared/reset-post.js";
import { boundedInteger, parseOffsetMilliseconds } from "../../kernel/index.js";
import { codexResetStateFile } from "../config/state-root.js";

type ResetTick = {
  occurrence: string;
  signal?: AbortSignal;
  deliver: (postId: string, text: string) => Promise<{ status: string }>;
};

const offset = parseOffsetMilliseconds("+08:00");

function localTime(date: Date): string {
  return new Date(date.getTime() + offset).toISOString().slice(0, 19).replace("T", " ") + " +08:00";
}

function notification(post: ResetPost): string {
  const plans = post.plans.map((plan) => (plan === "all" ? "全部套餐" : plan.charAt(0).toUpperCase() + plan.slice(1)));
  const scheduledTime = post.scheduledFor ? `，预计时间为 ${localTime(post.scheduledFor)}` : "";
  return [
    post.scheduled ? `Codex 额度重置已有预告${scheduledTime}。` : "跟踪站显示，Codex 额度已重置。",
    `帖号：${post.id}`,
    `发布时间：${localTime(post.announcedAt)}`,
    `适用套餐：${plans.join("、") || "未注明"}`,
    `原文：${post.text}`,
    `原帖：${post.url}`,
    ...(post.credit ? [`数据来源：${post.credit}`] : [])
  ].join("\n");
}

async function collect(env: NodeJS.ProcessEnv, fetchImpl: typeof fetch, signal: AbortSignal | undefined) {
  const get = resetClient(fetchImpl, signal);
  const statusUrl = env.CODEX_RESET_STATUS_URL?.trim() || undefined;
  let latest: ResetPost[] | undefined;
  try {
    latest = await latestGlobal(get, statusUrl);
    return [...latest, ...(await scheduledResets(get, statusUrl))];
  } catch {
    signal?.throwIfAborted();
    console.warn(`Codex reset ${latest ? "records" : "status"} unavailable; trying backup.`);
  }
  try {
    const backup = await backupResets(get, env.CODEX_RESET_FALLBACK_URL?.trim() || undefined);
    return latest ? [...latest, ...backup.filter((post) => post.scheduled)] : backup;
  } catch {
    signal?.throwIfAborted();
    console.warn("Codex reset backup unavailable; retrying at the next check.");
    return latest ?? [];
  }
}

// Use the coarsest minute tick that can hit every slot, including intervals such as 90 minutes.
function cronFor(interval: number): string {
  if (interval === 1440) {
    return "0 0 * * *";
  }
  if (interval > 60 && interval % 60 === 0 && 1440 % interval === 0) {
    return `0 */${interval / 60} * * *`;
  }
  let step = 60;
  while (60 % step || interval % step) {
    step -= 1;
  }
  return step === 60 ? "0 * * * *" : `*/${step} * * * *`;
}

/** Register as a Rivus handler. The digest sender must key delivery by post ID and return its receipt. */
export function createCodexResetSchedule(options: { env?: NodeJS.ProcessEnv; fetchImpl?: typeof fetch } = {}) {
  const env = options.env ?? process.env;
  const enabled = env.CODEX_RESET_ENABLED === "true" || env.CODEX_RESET_ENABLED === "1";
  const interval = enabled ? boundedInteger(env.CODEX_RESET_INTERVAL_MINUTES, 60, 2, 1440) : 60;
  const file = codexResetStateFile(env);
  return {
    id: "codex-reset-watch",
    cron: cronFor(interval),
    timeZone: "Asia/Shanghai",
    async run({ occurrence, signal, deliver }: ResetTick) {
      if (!enabled || Math.floor((Date.parse(occurrence) + offset) / 60_000) % interval !== 0) {
        return;
      }
      signal?.throwIfAborted();
      const posts = await collect(env, options.fetchImpl ?? fetch, signal);
      if (posts.length === 0) {
        return;
      }
      let state = loadFeedState(file);
      for (const post of posts) {
        if (state.seen[post.id]) {
          continue;
        }
        signal?.throwIfAborted();
        const receipt = await deliver(post.id, notification(post));
        if (receipt.status !== "sent") {
          throw new Error(`Codex reset delivery not confirmed for post ${post.id}`);
        }
        state = markDelivered(state, [post.id], occurrence);
        saveFeedState(file, state);
      }
    }
  };
}
