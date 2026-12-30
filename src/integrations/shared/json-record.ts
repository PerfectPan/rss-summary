import { Option, Schema } from "effect";

const objectCtorString = Function.prototype.toString.call(Object);
const decodeObject = Schema.decodeUnknownOption(Schema.ObjectKeyword);
const decodeFinite = Schema.decodeUnknownOption(Schema.Finite);
// Accept cross-realm boxed String objects via tag check so node:vm strings decode cleanly.
const boxedStringSchema = Schema.declare(
  (value): value is string => Object.prototype.toString.call(value) === "[object String]"
);
const decodeStringOrFinite = Schema.decodeUnknownOption(
  Schema.Union([Schema.String, boxedStringSchema, Schema.Finite])
);

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  // Equivalent plain-object check: `[object Object]`, then a null prototype or a prototype whose constructor is Object.
  const obj = decodeObject(value);
  if (Option.isNone(obj)) {
    return false;
  }
  if (Object.prototype.toString.call(obj.value) !== "[object Object]") {
    return false;
  }
  const proto: object | null = Object.getPrototypeOf(obj.value);
  if (proto === null) {
    return true;
  }
  const ctor = Object.prototype.hasOwnProperty.call(proto, "constructor") && proto.constructor;
  return (
    typeof ctor === "function" && ctor instanceof ctor && Function.prototype.toString.call(ctor) === objectCtorString
  );
}

export function toPlainObject(value: unknown): Record<string, unknown> {
  if (!isPlainObject(value)) {
    return {};
  }
  return value;
}

export function toPlainObjectOrNull(value: unknown): Record<string, unknown> | null {
  return isPlainObject(value) ? value : null;
}

export function number(value: unknown): number | undefined {
  return Option.getOrUndefined(decodeFinite(value));
}

function finiteNumberText(value: number): string {
  // Keep the sign of -0; String(-0) is "0".
  return Object.is(value, -0) ? "-0" : String(value);
}

export function text(value: unknown): string | undefined {
  const decoded = decodeStringOrFinite(value);
  if (Option.isNone(decoded)) {
    return undefined;
  }
  if (typeof decoded.value === "number") {
    return finiteNumberText(decoded.value);
  }
  const normalized = String.prototype.valueOf.call(decoded.value).trim();
  return normalized === "" ? undefined : normalized;
}

/** Keeps the longer of two optional non-empty strings, preferring `first` on a tie. */
export function chooseLongerText(first: string | undefined, second: string | undefined): string | undefined {
  if (!first) {
    return second;
  }
  if (!second) {
    return first;
  }
  return second.length > first.length ? second : first;
}
