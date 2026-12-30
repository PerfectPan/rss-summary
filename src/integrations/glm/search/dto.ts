import { Option, Schema } from "effect";

import { asRecord } from "../../shared/json-record.js";

const decodeUnknownArray = Schema.decodeUnknownOption(Schema.Array(Schema.Unknown));
const decodeString = Schema.decodeUnknownOption(Schema.String);

/** The search tool returns an array of `{ title, link, content }` records. */
export function glmResultList(value: unknown): Record<string, unknown>[] {
  const decoded = decodeUnknownArray(value);
  if (Option.isNone(decoded)) {
    throw new Error("GLM search returned an invalid result list.");
  }
  return decoded.value.map(asRecord);
}

export function text(value: unknown): string {
  return Option.getOrElse(decodeString(value), () => "");
}
