import { execFile } from "node:child_process";
import { access, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { Effect } from "effect";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { createBudgetedNewsSearch } from "./budgeted-search.js";
import { NewsSearchError, type NewsSearchInput, type SearchUsage } from "../../index.js";
import type { AuditedSearchPage as NewsSearchPage } from "../../../integrations/grok/index.js";

const executeFile = promisify(execFile);
const directories: string[] = [];
const input: NewsSearchInput = {
  query: "TypeScript release",
  count: 5,
  day: "2026-09-29",
  sourcePolicy: "official"
};
const page: NewsSearchPage = {
  resultCount: 1,
  logId: "raw-log",
  results: [{ id: "release", title: "Release", url: "https://example.com/release", rankPosition: 1 }]
};
type Options = Parameters<typeof createBudgetedNewsSearch>[0];

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true })));
});

async function setup(overrides: Partial<Options> = {}) {
  const directory = await mkdtemp(join(tmpdir(), "doubao-budget-"));
  directories.push(directory);
  let instant = new Date("2026-09-29T03:00:00.000Z");
  const providerSearch = vi.fn<() => Promise<NewsSearchPage>>(async (): Promise<NewsSearchPage> =>
    structuredClone(page)
  );
  const options: Options = {
    stateFile: join(directory, "private", "budget.json"),
    dailyLimit: 10,
    monthlyLimit: 20,
    timezoneOffset: "+08:00",
    cacheTtlMs: 0,
    provider: "https://search.example.com/web_search",
    search: providerSearch,
    now: () => instant,
    ...overrides
  };
  return {
    options,
    providerSearch,
    search: createBudgetedNewsSearch(options),
    setNow: (value: string) => (instant = new Date(value))
  };
}

describe("persistent news search budget", () => {
  it("reuses only the same exact window and retains Grok call counts in the cache", async () => {
    const { search, providerSearch } = await setup({
      cacheTtlMs: 3_600_000,
      provider: "grok://cli/v1/default"
    });
    providerSearch.mockResolvedValue({
      ...page,
      provider: "grok",
      grok: {
        nativeTools: ["x_keyword_search"],
        nativeCallCount: 1,
        elapsedMs: 1200,
        rejectedResults: 0
      }
    });
    const noon = {
      ...input,
      window: { since: "2026-09-28T16:00:00Z", until: "2026-09-29T04:30:00Z" }
    };
    const evening = {
      ...input,
      window: { since: "2026-09-29T04:30:00Z", until: "2026-09-29T11:00:00Z" }
    };
    await Effect.runPromise(search(input));
    expect((await Effect.runPromise(search(noon))).searchUsage.source).toBe("network");
    expect((await Effect.runPromise(search(evening))).searchUsage.source).toBe("network");
    const cached = (await Effect.runPromise(search(evening))) as NewsSearchPage & {
      searchUsage: SearchUsage;
    };
    expect(cached.searchUsage.source).toBe("cache");
    expect(cached.grok).toMatchObject({ nativeCallCount: 1, elapsedMs: 1200 });
    expect(providerSearch).toHaveBeenCalledTimes(3);
    await Effect.runPromise(search({ ...evening, window: { ...evening.window, until: "2026-09-29T11:10:00Z" } }));
    expect(providerSearch).toHaveBeenCalledTimes(4);
    expect(() => search({ ...evening, window: { ...evening.window, until: evening.window.since } })).toThrow(
      "Invalid search time window."
    );
    expect(providerSearch).toHaveBeenCalledTimes(4);
  });
  it("persists every reserved attempt and applies the allowance after recreating an instance", async () => {
    const { options, search, providerSearch } = await setup({ dailyLimit: 2 });
    expect((await Effect.runPromise(search(input))).searchUsage).toEqual({
      source: "network",
      fetchedAt: "2026-09-29T03:00:00.000Z",
      dailyUsed: 1,
      monthlyUsed: 1,
      dailyLimit: 2,
      monthlyLimit: 20
    });
    const rebuilt = createBudgetedNewsSearch(options);
    expect((await Effect.runPromise(rebuilt(input))).searchUsage.dailyUsed).toBe(2);
    await expect(Effect.runPromise(rebuilt(input))).rejects.toMatchObject({
      code: "local_budget_exhausted"
    });
    expect(providerSearch).toHaveBeenCalledTimes(2);
    expect(JSON.parse(await readFile(options.stateFile, "utf8")).daily).toEqual({
      "2026-09-29": 2
    });
  });

  it("allows only one of two independent instances to reserve the final slot", async () => {
    const { options, search, providerSearch } = await setup({ dailyLimit: 1 });
    const other = createBudgetedNewsSearch(options);
    const exits = await Effect.runPromise(
      Effect.all([Effect.result(search(input)), Effect.result(other({ ...input, query: "Other release" }))], {
        concurrency: "unbounded"
      })
    );
    const settled = exits.map((exit) =>
      exit._tag === "Success"
        ? { status: "fulfilled" as const, value: exit.success }
        : { status: "rejected" as const, reason: exit.failure }
    );
    expect(settled.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(settled.filter((result) => result.status === "rejected")).toMatchObject([
      { reason: { code: "local_budget_exhausted" } }
    ]);
    expect(providerSearch).toHaveBeenCalledTimes(1);
  });

  it("serializes reservations from separate processes sharing the same state file", async () => {
    const { options } = await setup({ dailyLimit: 1 });
    const moduleUrl = new URL("./budgeted-search.ts", import.meta.url).href;
    const script = `
      import { Effect } from "effect";
      import { createBudgetedNewsSearch } from ${JSON.stringify(moduleUrl)};
      const options = ${JSON.stringify({ ...options, now: undefined, search: undefined })};
      const search = createBudgetedNewsSearch({
        ...options,
        now: () => new Date("2026-09-29T03:00:00.000Z"),
        search: async () => ({ resultCount: 0, results: [] }),
      });
      try {
        await Effect.runPromise(search(${JSON.stringify(input)}));
        process.stdout.write("network");
      } catch (error) {
        process.stdout.write(error.code);
      }
    `;
    const results = await Promise.all(
      [1, 2].map(() => executeFile(process.execPath, ["--import", "tsx", "--input-type=module", "--eval", script]))
    );
    expect(results.map((result) => result.stdout).sort()).toEqual(["local_budget_exhausted", "network"]);
    expect(JSON.parse(await readFile(options.stateFile, "utf8")).daily).toEqual({
      "2026-09-29": 1
    });
  });

  it("keeps failed attempts charged and reserves again for every retry", async () => {
    const { options } = await setup({ dailyLimit: 3 });
    let attempts = 0;
    const providerSearch = vi.fn<() => Promise<NewsSearchPage>>(async (): Promise<NewsSearchPage> => {
      attempts += 1;
      if (attempts <= 2) {
        throw new NewsSearchError("http_429", "rate limit");
      }
      return page;
    });
    const search = createBudgetedNewsSearch({ ...options, search: providerSearch });
    await expect(Effect.runPromise(search(input))).rejects.toMatchObject({ code: "http_429" });
    await expect(Effect.runPromise(search(input))).rejects.toMatchObject({ code: "http_429" });
    expect((await Effect.runPromise(search(input))).searchUsage.dailyUsed).toBe(3);
    await expect(Effect.runPromise(search(input))).rejects.toMatchObject({
      code: "local_budget_exhausted"
    });
    expect(providerSearch).toHaveBeenCalledTimes(3);
  });

  it("releases the reservation lock before waiting for the provider", async () => {
    const { options } = await setup();
    let complete!: (value: NewsSearchPage) => void;
    let started!: () => void;
    const providerStarted = new Promise<void>((resolve) => (started = resolve));
    const search = createBudgetedNewsSearch({
      ...options,
      search: () => {
        started();
        return new Promise<NewsSearchPage>((resolve) => (complete = resolve));
      }
    });
    const first = Effect.runPromise(search(input));
    await providerStarted;
    await expect(access(`${options.stateFile}.lock`)).rejects.toMatchObject({ code: "ENOENT" });
    const independent = createBudgetedNewsSearch(options);
    expect((await Effect.runPromise(independent({ ...input, query: "Second query" }))).searchUsage.dailyUsed).toBe(2);
    complete(page);
    await first;
  });

  it("uses the real clock with the configured timezone and retains consumed days across rollbacks", async () => {
    const { search, setNow, options } = await setup({ dailyLimit: 1, monthlyLimit: 2 });
    setNow("2026-09-29T15:59:00.000Z");
    await Effect.runPromise(search({ ...input, day: "2001-01-01" }));
    setNow("2026-09-29T16:00:00.000Z");
    expect((await Effect.runPromise(search({ ...input, day: "2027-01-01" }))).searchUsage).toMatchObject({
      dailyUsed: 1,
      monthlyUsed: 2
    });
    setNow("2026-09-30T16:00:00.000Z");
    expect((await Effect.runPromise(search(input))).searchUsage).toMatchObject({
      dailyUsed: 1,
      monthlyUsed: 1
    });
    setNow("2026-09-29T03:00:00.000Z");
    await expect(Effect.runPromise(search(input))).rejects.toMatchObject({
      code: "local_budget_exhausted"
    });
    expect(JSON.parse(await readFile(options.stateFile, "utf8")).daily).toEqual({
      "2026-09-29": 1,
      "2026-09-30": 1,
      "2026-10-01": 1
    });
  });

  it("enforces the monthly allowance on a fresh day and resets only in a new month", async () => {
    const { search, setNow } = await setup({ monthlyLimit: 1 });
    await Effect.runPromise(search(input));
    setNow("2026-09-30T03:00:00.000Z");
    await expect(Effect.runPromise(search(input))).rejects.toMatchObject({
      code: "local_budget_exhausted"
    });
    setNow("2026-10-01T03:00:00.000Z");
    expect((await Effect.runPromise(search(input))).searchUsage.monthlyUsed).toBe(1);
  });

  it("writes state and newly created directories with private permissions and no credential", async () => {
    const { options } = await setup({
      provider: "https://user:secret-key@search.example.com/web_search/?key=secret-key"
    });
    const credential = "private-provider-key";
    const search = createBudgetedNewsSearch({
      ...options,
      search: async () => {
        expect(credential).toBe("private-provider-key");
        return page;
      }
    });
    await Effect.runPromise(search(input));
    const contents = await readFile(options.stateFile, "utf8");
    expect(contents).not.toContain("secret-key");
    expect(contents).not.toContain(credential);
    expect(contents).toContain("https://search.example.com/web_search");
    expect((await stat(options.stateFile)).mode & 0o777).toBe(0o600);
    expect((await stat(dirname(options.stateFile))).mode & 0o777).toBe(0o700);
  });

  it.each([
    "not json",
    "{}",
    JSON.stringify({
      version: 1,
      timezoneOffset: "+08:00",
      daily: { "2026-09-29": -1 },
      cache: {}
    }),
    JSON.stringify({
      version: 1,
      timezoneOffset: "+08:00",
      daily: { "invalid-date": 0 },
      cache: {}
    }),
    JSON.stringify({ version: 2, timezoneOffset: "+08:00", daily: {}, cache: {} }),
    JSON.stringify({ version: 1, timezoneOffset: "+08:00", daily: {}, cache: { invalid: {} } }),
    JSON.stringify({
      version: 1,
      timezoneOffset: "+08:00",
      daily: {},
      cache: {},
      extra: true
    })
  ])("fails closed for damaged state without overwriting it (%s)", async (contents) => {
    const { options, search, providerSearch } = await setup();
    await Effect.runPromise(search(input));
    await writeFile(options.stateFile, contents);
    await expect(Effect.runPromise(search(input))).rejects.toMatchObject({
      code: "local_budget_state"
    });
    expect(providerSearch).toHaveBeenCalledTimes(1);
    expect(await readFile(options.stateFile, "utf8")).toBe(contents);
  });

  it("fails closed when the configured timezone differs from persisted counters", async () => {
    const { options, search, providerSearch } = await setup();
    await Effect.runPromise(search(input));
    const changed = createBudgetedNewsSearch({ ...options, timezoneOffset: "-08:00" });
    await expect(Effect.runPromise(changed(input))).rejects.toMatchObject({
      code: "local_budget_state"
    });
    expect(providerSearch).toHaveBeenCalledTimes(1);
  });

  it("fails closed when the lock cannot be acquired and preserves the existing lock", async () => {
    const { options, search, providerSearch } = await setup();
    await Effect.runPromise(search(input));
    await writeFile(`${options.stateFile}.lock`, "owned by another process");
    await expect(Effect.runPromise(search(input))).rejects.toMatchObject({
      code: "local_budget_state"
    });
    expect(await readFile(`${options.stateFile}.lock`, "utf8")).toBe("owned by another process");
    expect(providerSearch).toHaveBeenCalledTimes(1);
  });
});

describe("cached search budget probe", () => {
  it("returns undefined with available budget without reserving an attempt or calling the provider", async () => {
    const { search, providerSearch, options } = await setup({ dailyLimit: 2 });
    expect(await Effect.runPromise(search.cachedSearch(input))).toBeUndefined();
    expect(await Effect.runPromise(search.cachedSearch(input))).toBeUndefined();
    expect(providerSearch).not.toHaveBeenCalled();
    await expect(access(options.stateFile)).rejects.toMatchObject({ code: "ENOENT" });
    await Effect.runPromise(search(input));
    const before = await readFile(options.stateFile, "utf8");
    expect(await Effect.runPromise(search.cachedSearch(input))).toBeUndefined();
    expect(await readFile(options.stateFile, "utf8")).toBe(before);
    expect(providerSearch).toHaveBeenCalledTimes(1);
  });

  it.each([{ dailyLimit: 1 }, { monthlyLimit: 1 }])(
    "rejects after a provider quota failure consumed the last local allowance (%j)",
    async (limit) => {
      const { options } = await setup(limit);
      const providerSearch = vi.fn<() => Promise<NewsSearchPage>>(async (): Promise<NewsSearchPage> => {
        throw new NewsSearchError("10406", "provider quota exhausted");
      });
      const search = createBudgetedNewsSearch({ ...options, search: providerSearch });
      await expect(Effect.runPromise(search(input))).rejects.toMatchObject({ code: "10406" });
      await expect(Effect.runPromise(search.cachedSearch(input))).rejects.toMatchObject({
        code: "local_budget_exhausted"
      });
      expect(providerSearch).toHaveBeenCalledTimes(1);
    }
  );

  it("returns a fresh persisted cache even when both local allowances are exhausted", async () => {
    const { search, providerSearch, options, setNow } = await setup({
      dailyLimit: 1,
      monthlyLimit: 1,
      cacheTtlMs: 60_000
    });
    await Effect.runPromise(search(input));
    const before = await readFile(options.stateFile, "utf8");
    const rebuilt = createBudgetedNewsSearch(options);
    expect((await Effect.runPromise(rebuilt.cachedSearch(input)))?.searchUsage).toMatchObject({
      source: "cache",
      fetchedAt: "2026-09-29T03:00:00.000Z",
      dailyUsed: 1,
      monthlyUsed: 1
    });
    expect(await readFile(options.stateFile, "utf8")).toBe(before);
    await expect(Effect.runPromise(rebuilt.cachedSearch({ ...input, query: "Uncached query" }))).rejects.toMatchObject({
      code: "local_budget_exhausted"
    });
    setNow("2026-09-29T03:01:00.000Z");
    await expect(Effect.runPromise(rebuilt.cachedSearch(input))).rejects.toMatchObject({
      code: "local_budget_exhausted"
    });
    expect(providerSearch).toHaveBeenCalledTimes(1);
  });

  it("fails closed for corrupted state without resetting counters or contacting the provider", async () => {
    const { options, search, providerSearch } = await setup({ cacheTtlMs: 60_000 });
    await Effect.runPromise(search(input));
    await writeFile(options.stateFile, "corrupted-state");
    await expect(Effect.runPromise(search.cachedSearch(input))).rejects.toMatchObject({
      code: "local_budget_state"
    });
    expect(await readFile(options.stateFile, "utf8")).toBe("corrupted-state");
    expect(providerSearch).toHaveBeenCalledTimes(1);
  });
});

describe("raw Doubao response cache", () => {
  it("reuses a persisted cache without spending budget and preserves the original fetch time", async () => {
    const { options, search, setNow, providerSearch } = await setup({
      cacheTtlMs: 60_000,
      dailyLimit: 1
    });
    const result = await Effect.runPromise(search(input));
    result.results[0]!.title = "Mutated by consumer";
    setNow("2026-09-29T03:00:30.000Z");
    const rebuilt = createBudgetedNewsSearch(options);
    const cached = await Effect.runPromise(rebuilt({ ...input, sinceDay: input.day }));
    expect(cached.results).toEqual(page.results);
    expect(cached.searchUsage).toMatchObject({
      source: "cache",
      fetchedAt: "2026-09-29T03:00:00.000Z",
      dailyUsed: 1,
      monthlyUsed: 1
    });
    expect(providerSearch).toHaveBeenCalledTimes(1);
  });

  it("reuses a cache covering the requested dates and rejects incomplete date coverage", async () => {
    const { search, providerSearch } = await setup({ cacheTtlMs: 60_000 });
    await Effect.runPromise(search({ ...input, sinceDay: "2026-09-25", day: "2026-09-30" }));
    expect((await Effect.runPromise(search({ ...input, sinceDay: "2026-09-28" }))).searchUsage.source).toBe("cache");
    expect((await Effect.runPromise(search({ ...input, sinceDay: "2026-09-24" }))).searchUsage.source).toBe("network");
    expect((await Effect.runPromise(search({ ...input, day: "2026-10-01" }))).searchUsage.source).toBe("network");
    expect(providerSearch).toHaveBeenCalledTimes(3);
  });

  it("keeps provider, query, count and source policy in separate cache identities", async () => {
    const { options, search, providerSearch } = await setup({ cacheTtlMs: 60_000 });
    await Effect.runPromise(search(input));
    const otherProvider = createBudgetedNewsSearch({
      ...options,
      provider: "https://other.example.com/web_search"
    });
    await Effect.runPromise(otherProvider(input));
    await Effect.runPromise(search({ ...input, query: "Other release" }));
    await Effect.runPromise(search({ ...input, count: 10 }));
    await Effect.runPromise(search({ ...input, sourcePolicy: "authoritative" }));
    expect(providerSearch).toHaveBeenCalledTimes(5);
    expect((await Effect.runPromise(search(input))).searchUsage.source).toBe("cache");
  });

  it("expires at the TTL boundary and does not accept a fetch time in the future", async () => {
    const { search, setNow, providerSearch } = await setup({ cacheTtlMs: 60_000 });
    await Effect.runPromise(search(input));
    setNow("2026-09-29T03:01:00.000Z");
    expect((await Effect.runPromise(search(input))).searchUsage.source).toBe("network");
    setNow("2026-09-29T03:00:59.000Z");
    expect((await Effect.runPromise(search(input))).searchUsage.source).toBe("network");
    expect(providerSearch).toHaveBeenCalledTimes(3);
  });

  it("shares an in-flight request in one instance without consuming another attempt", async () => {
    const { options } = await setup({ dailyLimit: 1 });
    const providerSearch = vi.fn<() => Promise<NewsSearchPage>>(async () => page);
    const search = createBudgetedNewsSearch({ ...options, search: providerSearch });
    const [first, second] = await Effect.runPromise(
      Effect.all([search(input), search(input)], { concurrency: "unbounded" })
    );
    expect(first).toBe(second);
    expect(first.searchUsage.dailyUsed).toBe(1);
    expect(providerSearch).toHaveBeenCalledTimes(1);
  });

  it.each(["glm", "mixed"] as const)("never caches %s responses", async (provider) => {
    const { options } = await setup({ cacheTtlMs: 60_000 });
    const providerSearch = vi.fn<() => Promise<NewsSearchPage>>(async (): Promise<NewsSearchPage> => ({
      ...page,
      provider
    }));
    const search = createBudgetedNewsSearch({ ...options, search: providerSearch });
    await Effect.runPromise(search(input));
    await Effect.runPromise(search(input));
    expect(providerSearch).toHaveBeenCalledTimes(2);
    expect(JSON.parse(await readFile(options.stateFile, "utf8")).cache).toEqual({});
  });
});

it("isolates Grok cache by model/provider while sharing attempt counters with Doubao", async () => {
  const grokPage: NewsSearchPage = {
    ...page,
    provider: "grok",
    grok: { nativeTools: ["x_keyword_search"], rejectedResults: 1, costUsd: 0.01 }
  };
  const { options, search: doubao } = await setup({ cacheTtlMs: 60_000 });
  await Effect.runPromise(doubao(input));
  const provider = vi.fn<() => Promise<NewsSearchPage>>(async () => grokPage);
  const grok = createBudgetedNewsSearch({
    ...options,
    provider: "grok://cli/v1/default",
    search: provider
  });
  expect((await Effect.runPromise(grok(input))).searchUsage).toMatchObject({
    source: "network",
    dailyUsed: 2
  });
  const reused = (await Effect.runPromise(
    createBudgetedNewsSearch({
      ...options,
      provider: "grok://cli/v1/default",
      search: provider
    })(input)
  )) as NewsSearchPage & { searchUsage: SearchUsage };
  expect(reused.searchUsage).toMatchObject({ source: "cache", dailyUsed: 2 });
  expect(reused.grok).toEqual(grokPage.grok);
  expect(provider).toHaveBeenCalledTimes(1);
  const anotherModel = createBudgetedNewsSearch({
    ...options,
    provider: "grok://cli/v1/custom-model",
    search: provider
  });
  expect((await Effect.runPromise(anotherModel(input))).searchUsage).toMatchObject({
    source: "network",
    dailyUsed: 3
  });
});
