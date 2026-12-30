import { describe, expect, it, vi } from "vite-plus/test";

import { cacheKey, parsePhaseInput, resolveCachedCollection } from "./phases.js";

describe("shared multi-phase helpers", () => {
  it("normalizes cache keys independent of property insertion order", () => {
    expect(cacheKey({ b: 2, a: 1 })).toBe(cacheKey({ a: 1, b: 2 }));
  });

  it("reuses cached collections, refreshes on demand, and caps cache size at 8 entries", async () => {
    const cache = new Map<string, number>();
    const onCollected = vi.fn<(_collected: number) => Promise<void>>(async () => {});
    const collect = vi.fn<() => Promise<number>>(async () => 42);

    expect(await resolveCachedCollection(cache, "k", false, collect, onCollected)).toBe(42);
    expect(await resolveCachedCollection(cache, "k", false, collect, onCollected)).toBe(42);
    expect(collect).toHaveBeenCalledTimes(1);
    expect(onCollected).toHaveBeenCalledTimes(1);

    expect(await resolveCachedCollection(cache, "k", true, collect, onCollected)).toBe(42);
    expect(collect).toHaveBeenCalledTimes(2);
    expect(onCollected).toHaveBeenCalledTimes(2);

    for (let index = 0; index < 10; index += 1) {
      await resolveCachedCollection(cache, `entry-${index}`, false, async () => index);
    }
    expect(cache.size).toBe(8);
    expect(cache.has("k")).toBe(false);
    expect(cache.has("entry-9")).toBe(true);
  });

  it("parses phase input, strips phase/draft/research/selection, and validates errors", () => {
    expect(() => parsePhaseInput(null, "Demo Tool", ["collect", "render"], false)).toThrow(
      "Demo Tool input must be an object."
    );
    expect(() => parsePhaseInput({ phase: "bad" }, "Demo Tool", ["collect", "render"], false)).toThrow(
      "phase must be collect, render."
    );
    expect(() => parsePhaseInput({ phase: "collect" }, "Demo Tool", ["collect", "render"], true)).toThrow(
      "multi-phase subscription execution requires occurrence."
    );

    const parsed = parsePhaseInput(
      {
        occurrence: "2026-08-16T01:00:00Z",
        phase: "render",
        draft: [],
        research: [],
        selection: [],
        onlyNew: true
      },
      "Demo Tool",
      ["collect", "render"],
      true
    );
    expect(parsed.phase).toBe("render");
    expect(parsed.request).toEqual({
      occurrence: "2026-08-16T01:00:00Z",
      onlyNew: true
    });

    const legacy = parsePhaseInput({ onlyNew: false }, "Demo Tool", ["collect", "render"], true);
    expect(legacy.phase).toBeUndefined();
    expect(legacy.request).toEqual({ onlyNew: false });
  });
});
