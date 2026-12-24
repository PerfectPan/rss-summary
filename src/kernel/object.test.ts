import { describe, expect, it } from "vite-plus/test";

import { omitUndefined } from "./object.js";

describe("omitUndefined", () => {
  it("drops keys whose values are undefined and preserves falsy defined values", () => {
    const out = omitUndefined({
      a: 1,
      b: undefined,
      c: "",
      d: 0,
      e: false,
      f: null
    });

    expect(out).toEqual({ a: 1, c: "", d: 0, e: false, f: null });
    expect("b" in out).toBe(false);
  });
});
