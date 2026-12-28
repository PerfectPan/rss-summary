import { Schema } from "effect";

import { timeoutFetch } from "./http.js";

export type ResetPost = {
  id: string;
  announcedAt: Date;
  scheduled: boolean;
  scheduledFor: Date | undefined;
  text: string;
  url: string;
  plans: readonly string[];
  credit: string | undefined;
};

export const postId = Schema.String.check(Schema.isPattern(/^\d+$/u));
export const postUrl = Schema.String.check(Schema.isPattern(/^https:\/\/(?:x|twitter)\.com\/\w+\/status\/\d+\b/u));

export type GetResetJson = (url: string) => Promise<unknown>;

export function resetClient(fetchImpl: typeof fetch, signal: AbortSignal | undefined): GetResetJson {
  const request = timeoutFetch(fetchImpl, 10_000);
  return async (url) => {
    const response = await request(url, { signal: signal ?? null });
    if (!response.ok) {
      throw new Error(`Reset API HTTP ${response.status}`);
    }
    return response.json();
  };
}
