import { Schema } from "effect";
import { describe, expect, it } from "vite-plus/test";

import {
  decodeArrayWith,
  decodeEntryWith,
  decodeOptionalBoolean,
  decodeOptionalString,
  decodeStringItems
} from "./decode.js";

describe("editorial draft decode helpers", () => {
  it("decodes optional primitives and filters string arrays", () => {
    expect(decodeOptionalString("ok")).toBe("ok");
    expect(decodeOptionalString(123)).toBeUndefined();
    expect(decodeOptionalBoolean(true)).toBe(true);
    expect(decodeOptionalBoolean("true")).toBeUndefined();
    expect(decodeStringItems(["a", 1, null, "b"])).toEqual(["a", "b"]);
    expect(decodeStringItems("not-array")).toEqual([]);
  });

  it("decodes arrays and struct entries with invalid markers", () => {
    const schema = Schema.Struct({ name: Schema.String });
    expect(decodeArrayWith("bad", (item) => item)).toEqual({ kind: "invalid" });
    expect(decodeArrayWith([1, 2], (item) => item)).toEqual({ kind: "array", entries: [1, 2] });
    expect(decodeEntryWith(schema, { name: "x" }, (fields) => ({ kind: "ok" as const, ...fields }))).toEqual({
      kind: "ok",
      name: "x"
    });
    expect(decodeEntryWith(schema, null, (fields) => ({ kind: "ok" as const, ...fields }))).toEqual({
      kind: "invalid"
    });
  });
});
