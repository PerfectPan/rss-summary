import { Option, Schema } from "effect";

import { isWithinDailyAiWindow, type DailyAiEvidence } from "../../editorial/index.js";
import { timeoutFetch } from "../shared/http.js";

const modelsUrl =
  "https://huggingface.co/api/models?sort=trendingScore&limit=200" +
  "&expand=createdAt&expand=lastModified&expand=private&expand=disabled&expand=gated&expand=pipeline_tag&expand=safetensors";

const decodeRows = Schema.decodeUnknownOption(Schema.Array(Schema.Unknown));
const timestamp = Schema.String.check(Schema.isPattern(/T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u)).pipe(
  Schema.decodeTo(Schema.DateFromString)
);
const model = Schema.Struct({
  id: Schema.String.check(Schema.isPattern(/^[\w-]{1,96}\/[\w-][\w.-]{0,95}$/u)),
  createdAt: timestamp,
  lastModified: timestamp,
  private: Schema.Boolean,
  disabled: Schema.Boolean,
  gated: Schema.Union([Schema.Boolean, Schema.Literals(["auto", "manual"])]),
  pipeline_tag: Schema.optionalKey(Schema.String.check(Schema.isPattern(/^[\w-]{1,80}$/u))),
  safetensors: Schema.optionalKey(Schema.Struct({ total: Schema.Int.check(Schema.isGreaterThan(0)) }))
});
const decodeModel = Schema.decodeUnknownOption(model);

export type HubModelCollection = {
  evidence: DailyAiEvidence[];
  audit: {
    status: "ok" | "failed";
    fetchedCount: number;
    acceptedCount: number;
    invalidCount: number;
    error?: string;
  };
};

function unavailable(error: string, invalidCount = 0): HubModelCollection {
  return {
    evidence: [],
    audit: { status: "failed", fetchedCount: invalidCount, acceptedCount: 0, invalidCount, error }
  };
}

function modelEvidence(row: typeof model.Type, since: number, until: number): DailyAiEvidence | undefined {
  if (row.private || row.disabled || row.createdAt.getTime() >= until) {
    return undefined;
  }
  // The Hub exposes repository timestamps, not the instant a model first became public.
  const created = isWithinDailyAiWindow(row.createdAt.getTime(), since, until);
  const event = created ? row.createdAt : row.lastModified;
  if (!isWithinDailyAiWindow(event.getTime(), since, until)) {
    return undefined;
  }
  const title = `${row.id} 模型仓库${created ? "新建" : "更新"}`;
  const details = [
    title,
    row.pipeline_tag,
    row.safetensors && `Safetensors 参数量 ${row.safetensors.total}`,
    row.gated && "访问受限"
  ];
  return {
    id: `hf:${row.id}`,
    title,
    url: `https://huggingface.co/${row.id}`,
    publishedAt: event.toISOString(),
    excerpt: details.filter(Boolean).join(" · "),
    tier: "aggregator",
    sourceName: "Hugging Face"
  };
}

export async function collectHubModels(
  since: number,
  until: number,
  fetchImpl: typeof fetch = fetch
): Promise<HubModelCollection> {
  const request = timeoutFetch(fetchImpl, 12_000);
  const response = await request(modelsUrl, { headers: { accept: "application/json" } }).catch(() => undefined);
  if (!response?.ok) {
    return unavailable(response ? `HTTP ${response.status}` : "Network error");
  }
  const rows = decodeRows(await response.json().catch(() => undefined));
  if (Option.isNone(rows)) {
    return unavailable("Invalid model list");
  }
  const items = new Map<string, DailyAiEvidence>();
  let invalidCount = 0;
  for (const raw of rows.value) {
    const parsed = decodeModel(raw);
    if (Option.isNone(parsed)) {
      invalidCount++;
      continue;
    }
    const item = modelEvidence(parsed.value, since, until);
    if (item) {
      items.set(item.id, item);
    }
  }
  const fetchedCount = rows.value.length;
  if (fetchedCount > 0 && invalidCount === fetchedCount) {
    return unavailable("No valid model records", invalidCount);
  }
  return {
    evidence: [...items.values()],
    audit: { status: "ok", fetchedCount, acceptedCount: items.size, invalidCount }
  };
}
