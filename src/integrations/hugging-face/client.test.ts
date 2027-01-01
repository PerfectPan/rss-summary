import { describe, expect, it, vi } from "vite-plus/test";

import { requestUrl } from "../../../tests/support/request-url.js";
import { collectHubModels } from "./client.js";

const start = "2026-08-10T01:00:00.000Z";
const end = "2026-08-11T01:00:00.000Z";
const before = "2026-08-10T00:59:59.999Z";
const row = {
  id: "example-lab/Model_1.0",
  createdAt: start,
  lastModified: "2026-08-10T04:00:00.000Z",
  private: false,
  disabled: false,
  gated: false
};

function collect(fetchImpl: typeof fetch) {
  return collectHubModels(Date.parse(start), Date.parse(end), fetchImpl);
}

describe("Hugging Face model catalog", () => {
  it("makes one bounded request across publishers and distinguishes creation from later edits", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      Response.json([
        { ...row, pipeline_tag: "text-generation", safetensors: { total: 1234 } },
        { ...row, id: "other/Preview", createdAt: before, gated: "manual" },
        { ...row, id: "other/Late", createdAt: end, lastModified: end },
        { ...row, id: "other/Old", createdAt: before, lastModified: before },
        { ...row, id: "other/Boundary", createdAt: before, lastModified: end }
      ])
    );
    const result = await collect(fetchImpl);
    expect(fetchImpl).toHaveBeenCalledOnce();
    const [input, init] = fetchImpl.mock.calls[0]!;
    const url = new URL(requestUrl(input));
    expect(url.origin + url.pathname).toBe("https://huggingface.co/api/models");
    expect(url.searchParams.get("sort")).toBe("trendingScore");
    expect(url.searchParams.get("limit")).toBe("200");
    expect(url.searchParams.has("author")).toBe(false);
    expect(url.searchParams.getAll("expand")).toEqual(
      expect.arrayContaining(["createdAt", "lastModified", "private", "disabled", "gated"])
    );
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(result.audit).toEqual({ status: "ok", fetchedCount: 5, acceptedCount: 2, invalidCount: 0 });
    expect(result.evidence).toMatchObject([
      {
        id: "hf:example-lab/Model_1.0",
        url: "https://huggingface.co/example-lab/Model_1.0",
        publishedAt: start,
        tier: "aggregator",
        title: "example-lab/Model_1.0 模型仓库新建",
        excerpt: expect.stringContaining("text-generation · Safetensors 参数量 1234")
      },
      {
        publishedAt: row.lastModified,
        title: "other/Preview 模型仓库更新",
        excerpt: expect.stringContaining("访问受限")
      }
    ]);
  });

  it("ignores bad links, malformed dates, duplicates and hidden rows without losing valid siblings", async () => {
    const result = await collect(async () =>
      Response.json([
        row,
        row,
        { ...row, id: "hidden/model", private: true },
        { ...row, id: "disabled/model", disabled: true },
        { ...row, id: "owner/../settings" },
        { ...row, id: "owner/model?spoof" },
        { ...row, id: "owner/invalid", createdAt: "invalid" },
        { ...row, id: "owner/ambiguous", lastModified: "2026-08-10T04:00:00" },
        null
      ])
    );
    expect(result.audit).toEqual({ status: "ok", fetchedCount: 9, acceptedCount: 1, invalidCount: 5 });
    expect(result.evidence.map((item) => item.id)).toEqual(["hf:example-lab/Model_1.0"]);
  });

  it("separates an empty list from schema drift and transport errors without echoing response bodies", async () => {
    expect((await collect(async () => Response.json([]))).audit.status).toBe("ok");
    for (const [reply, error] of [
      [async () => new Response("bad response", { status: 503 }), "HTTP 503"],
      [async () => new Response("invalid json"), "Invalid model list"],
      [async () => Response.json({ data: [] }), "Invalid model list"],
      [async () => Response.json([{ id: "example/missing" }]), "No valid model records"],
      [async () => Promise.reject(new Error("connection failed")), "Network error"]
    ] as const) {
      const result = await collect(reply);
      expect(result.evidence).toEqual([]);
      expect(result.audit).toMatchObject({ status: "failed", acceptedCount: 0, error });
    }
  });
});
