import { Result, Schema } from "effect";

const rawArraySchema = Schema.Array(Schema.Unknown);

export function decodeOptionalString(value: unknown): string | undefined {
  return Result.getOrUndefined(Schema.decodeUnknownResult(Schema.String)(value));
}

export function decodeOptionalBoolean(value: unknown): boolean | undefined {
  return Result.getOrUndefined(Schema.decodeUnknownResult(Schema.Boolean)(value));
}

export function decodeStringItems(value: unknown): string[] {
  const array = Schema.decodeUnknownResult(rawArraySchema)(value);
  if (Result.isFailure(array)) {
    return [];
  }
  return array.success.flatMap((item) => {
    const text = decodeOptionalString(item);
    return text === undefined ? [] : [text];
  });
}

export function decodeArrayWith<T>(
  value: unknown,
  decodeEntry: (item: unknown) => T
): { readonly kind: "array"; readonly entries: readonly T[] } | { readonly kind: "invalid" } {
  const decoded = Schema.decodeUnknownResult(rawArraySchema)(value);
  if (Result.isFailure(decoded)) {
    return { kind: "invalid" };
  }
  return { kind: "array", entries: decoded.success.map(decodeEntry) };
}

export function decodeEntryWith<Fields, Out>(
  schema: Schema.Decoder<Fields>,
  value: unknown,
  map: (fields: Fields) => Out
): Out | { readonly kind: "invalid" } {
  const decoded = Schema.decodeUnknownResult(schema)(value);
  return Result.isSuccess(decoded) ? map(decoded.success) : { kind: "invalid" };
}
