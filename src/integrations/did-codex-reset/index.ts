import { Option, Schema } from "effect";

import { type GetResetJson, postId, postUrl, type ResetPost } from "../shared/reset-post.js";

const defaultStatus = "https://didcodexreset.com/openapi/v1/status";
const fields = {
  id: postId,
  announcedAt: Schema.DateFromString,
  text: Schema.NonEmptyString,
  source: Schema.Struct({ url: postUrl }),
  scope: Schema.NullOr(Schema.Struct({ plans: Schema.Array(Schema.String) }))
};
const completed = Schema.Struct({ ...fields, kind: Schema.Literal("reset_completed") });
const pending = Schema.Struct({
  ...fields,
  kind: Schema.Literal("reset_scheduled"),
  scheduleState: Schema.Literal("pending"),
  effectiveAt: Schema.NullOr(Schema.DateFromString)
});
const decodeStatus = Schema.decodeUnknownSync(
  Schema.Struct({
    ok: Schema.optionalKey(Schema.Literal(true)),
    data: Schema.Struct({ latestGlobal: Schema.NullOr(completed) })
  })
);
const decodePage = Schema.decodeUnknownSync(
  Schema.Struct({
    ok: Schema.optionalKey(Schema.Literal(true)),
    data: Schema.Struct({ items: Schema.Array(Schema.Unknown) })
  })
);
const decodePending = Schema.decodeUnknownOption(pending);

function toPost(record: typeof completed.Type | typeof pending.Type): ResetPost {
  return {
    id: record.id,
    announcedAt: record.announcedAt,
    scheduled: record.kind === "reset_scheduled",
    scheduledFor: record.kind === "reset_scheduled" ? (record.effectiveAt ?? undefined) : undefined,
    text: record.text,
    url: record.source.url,
    plans: record.scope?.plans ?? [],
    credit: undefined
  };
}

export async function latestGlobal(get: GetResetJson, statusUrl = defaultStatus): Promise<ResetPost[]> {
  const { data } = decodeStatus(await get(statusUrl));
  return data.latestGlobal ? [toPost(data.latestGlobal)] : [];
}

export async function scheduledResets(get: GetResetJson, statusUrl = defaultStatus): Promise<ResetPost[]> {
  const url = new URL("records?kind=reset_scheduled&pageSize=5", statusUrl);
  const { data } = decodePage(await get(url.href));
  return data.items.flatMap((item) => {
    const record = decodePending(item);
    return Option.isSome(record) ? [toPost(record.value)] : [];
  });
}
