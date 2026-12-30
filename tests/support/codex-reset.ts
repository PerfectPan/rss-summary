import { omitUndefined } from "../../src/kernel/index.js";

export const latest = {
  id: "2137338978378641753",
  kind: "reset_completed",
  announcedAt: "2026-12-28T00:04:56.000Z",
  text: "At 4pm PST today, something was pressed. It takes 10-15 minutes for the world to notice.",
  scope: { plans: ["plus"] },
  source: { origin: "x", url: "https://x.com/thsottiaux/status/2137338978378641753" }
};
export const preview = {
  id: "2136995950824673692",
  kind: "reset_scheduled",
  announcedAt: "2026-12-27T01:21:52.000Z",
  effectiveAt: "2026-12-28T00:00:00.000Z",
  scheduleState: "pending",
  text: "Plus reset got a bit stuck, but done now. Tomorrow there is another one to celebrate the holidays. Lands by 4pm PST.",
  scope: { plans: ["plus"] },
  source: { origin: "x", url: "https://x.com/thsottiaux/status/2136995950824673692" }
};

export const backupPost = (post: typeof latest, author?: string) => ({
  id: post.id,
  reset_type: "regular",
  announced_at: post.announcedAt,
  text: post.text,
  source: omitUndefined({ type: "x_post", author: author || undefined, url: post.source.url })
});
export const backupPreview = { ...backupPost(preview), status: "scheduled", scheduled_for: preview.effectiveAt };
