import { expect, it } from "vite-plus/test";

import { backupPreview, preview } from "../../../tests/support/codex-reset.js";
import { backupResets } from "./client.js";

it("keeps a scheduled backup post without treating observations or forecasts as posts", async () => {
  const data = {
    latest_reset: { id: "observed-1", source: { type: "observed" } },
    scheduled_reset: backupPreview,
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
