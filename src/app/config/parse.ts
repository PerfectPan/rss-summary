/** Shared JSON and environment validators with the historical error messages. */

import { Option, Schema } from "effect";

const decodeRecord = Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.Unknown));
const decodeString = Schema.decodeUnknownOption(Schema.Union([Schema.String, Schema.instanceOf(String)]));
const decodeBoolean = Schema.decodeUnknownOption(Schema.Union([Schema.Boolean, Schema.instanceOf(Boolean)]));
const decodeFiniteNumber = Schema.decodeUnknownOption(Schema.Finite);
const decodeArray = Schema.decodeUnknownOption(Schema.Array(Schema.Unknown));

function stringValue(value: unknown): string | undefined {
  // Primitive strings and boxed String objects; arrays are not strings.
  const decoded = decodeString(value);
  if (Option.isNone(decoded)) {
    return undefined;
  }
  return decoded.value instanceof String ? String.prototype.valueOf.call(decoded.value) : decoded.value;
}

function isBoxedOrPrimitiveBoolean(value: unknown): value is boolean {
  // Primitive booleans and boxed Boolean objects.
  return Option.isSome(decodeBoolean(value));
}

export function requireRecord(value: unknown, label: string): Record<string, unknown> {
  // Check the tag on the original value because Schema.Record clones non-plain objects into plain records.
  if (Object.prototype.toString.call(value) !== "[object Object]") {
    throw new Error(`${label} must be an object.`);
  }
  const decoded = decodeRecord(value);
  if (Option.isNone(decoded)) {
    throw new Error(`${label} must be an object.`);
  }
  return decoded.value;
}

export function requiredString(value: unknown, label: string): string {
  const text = stringValue(value);
  if (text === undefined || text.trim() === "") {
    throw new Error(`${label} must be a non-empty string.`);
  }
  return text.trim();
}

/** @internal */
export function optionalString(value: unknown, fallback: string, label: string): string {
  if (value === undefined) {
    return fallback;
  }
  return requiredString(value, label);
}

export function optionalBoolean(value: unknown, fallback: boolean, label: string): boolean {
  if (value === undefined) {
    return fallback;
  }
  if (!isBoxedOrPrimitiveBoolean(value)) {
    throw new Error(`${label} must be a boolean.`);
  }
  return value;
}

/** @internal */
export function requireBoundedInteger(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
  label: string
): number {
  if (value === undefined) {
    return fallback;
  }
  // Number.isInteger matches the previous integer check and rejects boxed Number objects.
  if (!Number.isInteger(value) || Number(value) < min || Number(value) > max) {
    throw new Error(`${label} must be an integer between ${min} and ${max}.`);
  }
  return Number(value);
}

/** @internal */
export function requireBoundedNumber(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
  label: string
): number {
  if (value === undefined) {
    return fallback;
  }
  // Only finite primitive numbers; boxed Number and non-finite values are rejected.
  const decoded = decodeFiniteNumber(value);
  if (Option.isNone(decoded) || decoded.value < min || decoded.value > max) {
    throw new Error(`${label} must be a number between ${min} and ${max}.`);
  }
  return decoded.value;
}

export function requirePositiveInteger(value: unknown, fallback: number, label: string): number {
  if (value === undefined) {
    return fallback;
  }
  if (!Number.isInteger(value) || Number(value) <= 0) {
    throw new Error(`${label} must be a positive integer.`);
  }
  return Number(value);
}

function requireArray(value: unknown, label: string): readonly unknown[] {
  const decoded = decodeArray(value);
  if (Option.isNone(decoded)) {
    throw new Error(`${label} must be an array.`);
  }
  return decoded.value;
}

/** @internal */
export function requireStringList(value: unknown, label: string): string[] {
  return requireArray(value, label).map((item, index) => {
    const text = stringValue(item);
    if (text === undefined || text.trim() === "") {
      throw new Error(`${label}[${index}] must be a non-empty string.`);
    }
    return text.trim();
  });
}
