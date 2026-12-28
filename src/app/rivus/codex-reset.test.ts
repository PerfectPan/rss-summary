import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { backupPost, backupPreview, latest, preview } from "../../../tests/support/codex-reset.js";
import { createCodexResetSchedule } from "./schedules.js";

const statusUrl = "https://didcodexreset.com/openapi/v1/status";
const recordsUrl = "https://didcodexreset.com/openapi/v1/records?kind=reset_scheduled&pageSize=5";
const fallbackUrl = "https://codex-resets.com/api/v1/status";
const occurrence = "2026-12-28T09:00:00+08:00";
const nextHour = "2026-12-28T10:00:00+08:00";

const status = { ok: true, data: { latestGlobal: latest } };
const emptyPage = { ok: true, data: { items: [] } };
const backup = { data: { latest_reset: backupPost(latest, "thsottiaux"), scheduled_reset: null } };

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "codex-reset-"));
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(root, { force: true, recursive: true });
});

function setup(overrides: NodeJS.ProcessEnv = {}) {
  const env = { CODEX_RESET_ENABLED: "true", RIVUS_DEPLOYMENT_STATE_DIR: root, ...overrides };
  const fetchImpl = vi.fn<typeof fetch>();
  const deliver = vi
    .fn<(_id: string, _text: string) => Promise<{ status: string }>>()
    .mockResolvedValue({ status: "sent" });
  const build = () => createCodexResetSchedule({ env, fetchImpl });
  return { build, fetchImpl, deliver };
}

describe("Codex reset schedule", () => {
  it("defaults to off and never contacts a provider or touches state while disabled", async () => {
    const { build, fetchImpl, deliver } = setup({ CODEX_RESET_ENABLED: undefined });
    await build().run({ occurrence, deliver });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(deliver).not.toHaveBeenCalled();
    expect(readdirSync(root)).toEqual([]);
  });

  it("checks both endpoints hourly and delivers the exact post once across restarts", async () => {
    const { build, fetchImpl, deliver } = setup();
    const schedule = build();
    expect(schedule).toMatchObject({ id: "codex-reset-watch", cron: "0 * * * *", timeZone: "Asia/Shanghai" });
    for (const slot of [occurrence, nextHour]) {
      fetchImpl.mockResolvedValueOnce(Response.json(status)).mockResolvedValueOnce(Response.json(emptyPage));
      await build().run({ occurrence: slot, deliver });
    }
    expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual([statusUrl, recordsUrl, statusUrl, recordsUrl]);
    expect(deliver).toHaveBeenCalledExactlyOnceWith(
      latest.id,
      [
        "跟踪站显示，Codex 额度已重置。",
        "帖号：2137338978378641753",
        "发布时间：2026-12-28 08:04:56 +08:00",
        "适用套餐：Plus",
        `原文：${latest.text}`,
        `原帖：${latest.source.url}`
      ].join("\n")
    );
  });

  it("stays silent and leaves state untouched when neither endpoint has any posts", async () => {
    const { build, fetchImpl, deliver } = setup();
    fetchImpl
      .mockResolvedValueOnce(Response.json({ data: { latestGlobal: null } }))
      .mockResolvedValueOnce(Response.json(emptyPage));
    await build().run({ occurrence, deliver });
    expect(deliver).not.toHaveBeenCalled();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(readdirSync(root)).toEqual([]);
  });

  it("sends pending posts separately, retrying only the post without a sent receipt", async () => {
    const { build, fetchImpl, deliver } = setup();
    const page = { data: { items: [preview, preview] } };
    for (let attempt = 0; attempt < 2; attempt += 1) {
      fetchImpl.mockResolvedValueOnce(Response.json(status)).mockResolvedValueOnce(Response.json(page));
    }
    deliver.mockResolvedValueOnce({ status: "sent" }).mockResolvedValueOnce({ status: "rejected" });
    await expect(build().run({ occurrence, deliver })).rejects.toThrow("not confirmed");
    await build().run({ occurrence: nextHour, deliver });
    expect(deliver.mock.calls.map(([id]) => id)).toEqual([latest.id, preview.id, preview.id]);
    expect(deliver.mock.calls[1]?.[1]).toContain("预告，预计时间为 2026-12-28 08:00:00 +08:00");
    expect(deliver.mock.calls[1]?.[1]).toContain(preview.text);
  });

  it("falls back on timeout, credits the backup and deduplicates when the primary returns", async () => {
    const { build, fetchImpl, deliver } = setup({ CODEX_RESET_FALLBACK_URL: "https://example.com/backup" });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    fetchImpl
      .mockRejectedValueOnce(new DOMException("Timed out", "TimeoutError"))
      .mockResolvedValueOnce(Response.json(backup))
      .mockResolvedValueOnce(Response.json(status))
      .mockResolvedValueOnce(Response.json(emptyPage));
    await build().run({ occurrence, deliver });
    await build().run({ occurrence: nextHour, deliver });
    expect(fetchImpl.mock.calls[1]?.[0]).toBe("https://example.com/backup");
    expect(deliver).toHaveBeenCalledExactlyOnceWith(latest.id, expect.stringContaining("https://codex-resets.com/"));
    expect(deliver.mock.calls[0]?.[1]).toContain("适用套餐：未注明");
  });

  it("logs two failures without notifying and tries again on the next tick", async () => {
    const { build, fetchImpl, deliver } = setup();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    fetchImpl
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ data: {} }))
      .mockResolvedValueOnce(Response.json(status))
      .mockResolvedValueOnce(Response.json(emptyPage));
    const job = build();
    await job.run({ occurrence, deliver });
    expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual([statusUrl, fallbackUrl]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("backup unavailable"));
    expect(deliver).not.toHaveBeenCalled();
    expect(readdirSync(root)).toEqual([]);
    await job.run({ occurrence: nextHour, deliver });
    expect(deliver).toHaveBeenCalledTimes(1);
  });

  const otherReset = { ...latest, id: "42", source: { origin: "x", url: "https://x.com/thsottiaux/status/42" } };
  const mixedBackup = { data: { latest_reset: backupPost(otherReset), scheduled_reset: backupPreview } };
  it.each([
    ["offline", () => Promise.reject(new Error("offline")), [latest.id]],
    ["online", () => Promise.resolve(Response.json(mixedBackup)), [latest.id, preview.id]]
  ])("keeps the primary post and cadence when records fail (backup %s)", async (_, backupReply, expectedIds) => {
    const { build, fetchImpl, deliver } = setup({
      CODEX_RESET_INTERVAL_MINUTES: "90",
      CODEX_RESET_STATUS_URL: "https://example.com/api/status"
    });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    fetchImpl
      .mockResolvedValueOnce(Response.json(status))
      .mockRejectedValueOnce(new Error("offline"))
      .mockImplementationOnce(backupReply);
    const job = build();
    expect(job.cron).toBe("*/30 * * * *");
    await job.run({ occurrence, deliver });
    await job.run({ occurrence: nextHour, deliver });
    expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual([
      "https://example.com/api/status",
      "https://example.com/api/records?kind=reset_scheduled&pageSize=5",
      fallbackUrl
    ]);
    expect(deliver.mock.calls.map(([id]) => id)).toEqual(expectedIds);
  });
});
