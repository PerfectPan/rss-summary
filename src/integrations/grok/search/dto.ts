import { Option, Schema } from "effect";

import { instantSchema as instantWithTimezoneSchema } from "../../../acquisition/index.js";
import { isPlainObject } from "../../shared/json-record.js";

const handleSchema = Schema.String.check(Schema.isPattern(/^[a-zA-Z0-9_]{1,15}$/u));

/** One native-search post as the CLI contract requires it. */
export const postSchema = Schema.Struct({
  url: Schema.String,
  author: Schema.String,
  title: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(300)),
  summary: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(2000)),
  publishedAt: Schema.String
});
const responseSchema = Schema.Struct({
  posts: Schema.Array(Schema.Unknown).check(Schema.isMaxLength(50))
});
const accountHandleSchema = Schema.Struct({
  handle: Schema.String
});
const accountEntrySchema = Schema.Struct({
  handle: Schema.String.check(Schema.isMinLength(1)),
  status: Schema.optional(Schema.Literals(["ok", "failed"])),
  error: Schema.optional(Schema.String),
  posts: Schema.optional(Schema.Array(Schema.Unknown).check(Schema.isMaxLength(50)))
});
const accountsResponseSchema = Schema.Struct({
  accounts: Schema.Array(Schema.Unknown).check(Schema.isMaxLength(100))
});
const nativeToolNames = new Set(["x_keyword_search", "x_semantic_search", "x_thread_fetch"]);

export const grokRequestSchema = Schema.Struct({
  instruction: Schema.String.check(Schema.isMinLength(1)),
  count: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 50 })),
  since: instantWithTimezoneSchema,
  until: instantWithTimezoneSchema,
  handle: Schema.optional(handleSchema)
});

export const grokAccountsRequestSchema = Schema.Struct({
  handles: Schema.Array(handleSchema).check(Schema.isMinLength(1), Schema.isMaxLength(50)),
  instruction: Schema.String.check(Schema.isMinLength(1)),
  count: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 50 })),
  since: instantWithTimezoneSchema,
  until: instantWithTimezoneSchema
});

export type GrokRequest = typeof grokRequestSchema.Type;

export { accountEntrySchema, accountHandleSchema, accountsResponseSchema, responseSchema };

const decodeString = Schema.decodeUnknownOption(Schema.String);

export function isNativeCall(
  event: Record<string, unknown>
): event is Record<string, unknown> & { toolCallId: string } {
  return (
    event.type === "tool_call" &&
    isPlainObject(event.rawInput) &&
    event.rawInput.variant === "XSearch" &&
    event.rawInput.backend === true &&
    Option.isSome(decodeString(event.toolCallId))
  );
}

/** @internal */
export function isNativeReceipt(
  event: Record<string, unknown>,
  calls: Set<string>
): event is Record<string, unknown> & { rawOutput: { name: string } } {
  const toolCallId = decodeString(event.toolCallId);
  if (
    event.type !== "tool_call_update" ||
    Option.isNone(toolCallId) ||
    !calls.has(toolCallId.value) ||
    event.status !== "completed" ||
    !isPlainObject(event.rawOutput)
  ) {
    return false;
  }
  const name = decodeString(event.rawOutput.name);
  return Option.isSome(name) && nativeToolNames.has(name.value);
}

export function isNativeUpdate(event: Record<string, unknown>, calls: Set<string>): boolean {
  const toolCallId = decodeString(event.toolCallId);
  return event.type === "tool_call_update" && Option.isSome(toolCallId) && calls.has(toolCallId.value);
}

/**
 * The native-search bookkeeping one stream event contributes: its call id, and the tool name of a completed native
 * receipt, which the stream readers reset their text buffer on.
 */
export function trackNativeSearchEvent(event: Record<string, unknown>, calls: Set<string>): string | undefined {
  if (isNativeCall(event)) {
    calls.add(event.toolCallId);
  }
  if (isNativeReceipt(event, calls)) {
    return event.rawOutput.name;
  }
  return undefined;
}
