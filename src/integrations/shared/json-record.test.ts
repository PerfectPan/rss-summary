import { describe, expect, it } from "vite-plus/test";

import { asRecord, chooseLongerText, text } from "./json-record.js";

describe("json records", () => {
  it("keeps plain objects and drops arrays", () => {
    expect(asRecord({ ok: true })).toEqual({ ok: true });
    expect(asRecord(["slide"])).toEqual({});
    expect(asRecord(null)).toEqual({});
  });

  it("trims text and drops empty strings", () => {
    expect(text("  caption  ")).toBe("caption");
    expect(text("   ")).toBeUndefined();
    expect(text(12)).toBe("12");
  });

  it("keeps the longer optional text and prefers the first on ties", () => {
    expect(chooseLongerText(undefined, "second")).toBe("second");
    expect(chooseLongerText("first", undefined)).toBe("first");
    expect(chooseLongerText("short", "much longer")).toBe("much longer");
    expect(chooseLongerText("same1", "same2")).toBe("same1");
  });
});
