import { Schema } from "effect";

import { type GetResetJson, postId, postUrl, type ResetPost } from "../shared/reset-post.js";

const fields = {
  id: postId,
  reset_type: Schema.Literals(["regular", "banked"]),
  announced_at: Schema.DateFromString,
  text: Schema.NonEmptyString,
  source: Schema.Struct({ type: Schema.Literal("x_post"), url: postUrl })
};
const reset = Schema.Struct(fields);
const announcement = Schema.Struct({
  ...fields,
  status: Schema.Literal("scheduled"),
  scheduled_for: Schema.NullOr(Schema.DateFromString)
});
const observed = Schema.Struct({ source: Schema.Struct({ type: Schema.Literal("observed") }) });
const decodeStatus = Schema.decodeUnknownSync(
  Schema.Struct({
    data: Schema.Struct({
      latest_reset: Schema.NullOr(Schema.Union([reset, observed])),
      scheduled_reset: Schema.NullOr(announcement)
    })
  })
);

export async function backupResets(
  get: GetResetJson,
  statusUrl = "https://codex-resets.com/api/v1/status"
): Promise<ResetPost[]> {
  const { data } = decodeStatus(await get(statusUrl));
  return [data.latest_reset, data.scheduled_reset].flatMap((record) => {
    if (!record || !("id" in record) || record.reset_type !== "regular") {
      return [];
    }
    return [
      {
        id: record.id,
        announcedAt: record.announced_at,
        scheduled: record === data.scheduled_reset,
        scheduledFor: record === data.scheduled_reset ? (data.scheduled_reset.scheduled_for ?? undefined) : undefined,
        text: record.text,
        url: record.source.url,
        plans: [],
        credit: "https://codex-resets.com/"
      }
    ];
  });
}
