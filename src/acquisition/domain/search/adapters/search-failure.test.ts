import { describe, expect, it } from "vite-plus/test";

import { NewsSearchError } from "../errors/search-failure.js";
import { isSearchFailure } from "./search-failure.js";

describe("isSearchFailure", () => {
  it("accepts NewsSearchError instances and plain tagged failure objects", () => {
    expect(isSearchFailure(new NewsSearchError("http_429", "limited", { retryAfterMs: 1200 }))).toBe(true);
    expect(isSearchFailure(Object.assign(new Error("boom"), { _tag: "SearchFailure", code: "timeout" }))).toBe(true);
    expect(isSearchFailure({ _tag: "SearchFailure", code: "rate_limit_exceeded" })).toBe(true);
  });

  it("rejects primitives, null, arrays, and untagged or malformed objects", () => {
    expect(isSearchFailure(null)).toBe(false);
    expect(isSearchFailure(undefined)).toBe(false);
    expect(isSearchFailure("SearchFailure")).toBe(false);
    expect(isSearchFailure(42)).toBe(false);
    expect(isSearchFailure([])).toBe(false);
    expect(isSearchFailure({})).toBe(false);
    expect(isSearchFailure({ _tag: "Other", code: "http_429" })).toBe(false);
    expect(isSearchFailure({ _tag: "SearchFailure", code: 429 })).toBe(false);
    expect(isSearchFailure(new Error("plain error"))).toBe(false);
  });
});
