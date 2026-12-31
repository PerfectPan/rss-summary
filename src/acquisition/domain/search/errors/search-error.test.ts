import { expect, it } from "vite-plus/test";

import { DoubaoSearchError } from "../../../../integrations/doubao/index.js";
import { NewsSearchError } from "./search-error.js";

it("preserves provider retry metadata across the common search error boundary", () => {
  const error = new DoubaoSearchError("http_429", "limited", { retryAfterMs: 1200 });
  expect(error).toBeInstanceOf(NewsSearchError);
  expect(error).toMatchObject({ code: "http_429", retryAfterMs: 1200, name: "DoubaoSearchError" });
});
