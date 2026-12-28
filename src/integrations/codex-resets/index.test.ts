import { expect, it } from "vite-plus/test";

import { preview } from "../../../tests/support/codex-reset.js";
import { backupResets } from "./index.js";

it("keeps a scheduled backup post without treating observations or forecasts as posts", async () => {
  const data = {
    latest_reset: { id: "observed-1", source: { type: "observed" } },
    scheduled_reset: {
      id: preview.id,
      reset_type: "regular",
      status: "scheduled",
      announced_at: preview.announcedAt,
      scheduled_for: preview.effectiveAt,
      text: preview.text,
      source: { type: "x_post", url: preview.source.url }
    },
    active_watch: { id: "prediction" }
  };
  const posts = await backupResets(async () => ({ data }));
  expect(posts).toMatchObject([
    {
      id: preview.id,
      scheduled: true,
      scheduledFor: new Date(preview.effectiveAt),
      credit: "https://codex-resets.com/"
    }
  ]);
});
