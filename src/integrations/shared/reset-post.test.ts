import { expect, it, vi } from "vite-plus/test";

import { resetClient } from "./reset-post.js";

it("propagates host cancellation through the timed request", async () => {
  const controller = new AbortController();
  const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json({}));
  await resetClient(request, controller.signal)("https://example.com/status");
  const signal = request.mock.calls[0]?.[1]?.signal;
  expect(signal?.aborted).toBe(false);
  controller.abort();
  expect(signal?.aborted).toBe(true);
});
