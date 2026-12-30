import { expect, it } from "vite-plus/test";

import { preview } from "../../../tests/support/codex-reset.js";
import { scheduledResets } from "./client.js";

it("selects pending announcements even when the page also contains historical resets", async () => {
  const items = [
    { ...preview, id: "1", scheduleState: "fulfilled" },
    { ...preview, id: "2", scheduleState: "elapsed" },
    { ...preview, id: "3", scheduleState: "unknown" },
    { ...preview, scope: null, effectiveAt: null }
  ];
  const posts = await scheduledResets(async () => ({ data: { items } }));
  expect(posts).toMatchObject([{ id: preview.id, scheduled: true, scheduledFor: undefined, plans: [] }]);
});
