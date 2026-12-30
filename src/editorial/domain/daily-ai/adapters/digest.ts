import { buildDailyAiDigestFromDraft } from "../services/digest.js";
import type { DailyAiDigest, DailyAiEvidence } from "../value-objects/daily-ai.js";
import { decodeDailyAiDraft } from "./editorial-draft.js";

export function buildDailyAiDigest(inputEvidence: DailyAiEvidence[], options: { draft?: unknown } = {}): DailyAiDigest {
  return buildDailyAiDigestFromDraft(inputEvidence, {
    draft: options.draft === undefined ? undefined : decodeDailyAiDraft(options.draft)
  });
}
