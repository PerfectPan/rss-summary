import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { readFile as readFileAsync, writeFile as writeFileAsync } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { layer as NodeFileSystemLive } from "@effect/platform-node/NodeFileSystem";
import { Cause, Effect, Exit, FileSystem, PlatformError } from "effect";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { SourceCatalogStore } from "../../application/ports.js";
import { SourceCatalogStoreLive } from "./source-catalog-file.js";

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function expectFileMessage(exit: Exit.Exit<unknown, unknown>, message: string): void {
  expect(Exit.isFailure(exit)).toBe(true);
  if (!Exit.isFailure(exit)) {
    return;
  }
  expect(Cause.hasDies(exit.cause)).toBe(false);
  const error = Cause.squash(exit.cause);
  expect(error).toBeInstanceOf(Error);
  expect((error as Error).message).toBe(message);
}

async function nodeMessage(readOrWrite: () => void | Promise<void>): Promise<string> {
  try {
    await readOrWrite();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error("expected the Node filesystem call to fail");
}

function expectTypedNodeCause(exit: Exit.Exit<unknown, unknown>, message: string): void {
  expect(Exit.isFailure(exit)).toBe(true);
  if (!Exit.isFailure(exit)) {
    return;
  }
  expect(Cause.hasDies(exit.cause)).toBe(false);
  const error = Cause.squash(exit.cause);
  expect(PlatformError.isPlatformError(error)).toBe(true);
  if (!PlatformError.isPlatformError(error)) {
    return;
  }
  expect(error.reason.cause).toBeInstanceOf(Error);
  expect((error.reason.cause as Error).message).toBe(message);
}

describe("node file system", () => {
  it("creates, writes, and reads through the FileSystem port", async () => {
    const directory = mkdtempSync(join(tmpdir(), "acq-fs-"));
    directories.push(directory);
    const path = join(directory, "nested", "note.txt");
    const text = await Effect.runPromise(
      Effect.provide(
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          yield* fs.makeDirectory(join(directory, "nested"), { recursive: true });
          yield* fs.writeFileString(path, "hello\n");
          return yield* fs.readFileString(path);
        }),
        NodeFileSystemLive
      )
    );
    expect(text).toBe("hello\n");
  });

  it("fails a directory read as a typed platform error carrying the Node message", async () => {
    const directory = mkdtempSync(join(tmpdir(), "acq-fs-"));
    directories.push(directory);
    const exit = await Effect.runPromise(
      Effect.provide(
        Effect.exit(
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            return yield* fs.readFileString(directory);
          })
        ),
        NodeFileSystemLive
      )
    );
    expectTypedNodeCause(
      exit,
      await nodeMessage(async () => {
        await readFileAsync(directory, "utf8");
      })
    );
  });

  it("fails a directory write as a typed platform error carrying the Node message", async () => {
    const directory = mkdtempSync(join(tmpdir(), "acq-fs-"));
    directories.push(directory);
    const exit = await Effect.runPromise(
      Effect.provide(
        Effect.exit(
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            yield* fs.writeFileString(directory, "nope");
          })
        ),
        NodeFileSystemLive
      )
    );
    expectTypedNodeCause(exit, await nodeMessage(() => writeFileAsync(directory, "nope")));
  });
});

describe("source catalog file", () => {
  it("reads a missing file as an empty list and writes the historical JSON document", async () => {
    const directory = mkdtempSync(join(tmpdir(), "acq-catalog-"));
    directories.push(directory);
    const path = join(directory, "nested", "feeds.json");
    const feeds = [{ name: "Example", url: "https://example.com/feed.xml", tags: ["ai"] }];
    const loaded = await Effect.runPromise(
      Effect.provide(
        Effect.gen(function* () {
          const store = yield* SourceCatalogStore;
          expect(yield* store.loadFeeds(join(directory, "missing.json"))).toEqual([]);
          yield* store.saveFeeds(path, feeds);
          return yield* store.loadFeeds(path);
        }),
        SourceCatalogStoreLive
      )
    );
    expect(loaded).toEqual(feeds);
    expect(readFileSync(path, "utf8")).toBe(`${JSON.stringify(feeds, null, 2)}\n`);
  });

  it("keeps the Node message when reading a directory fails", async () => {
    const directory = mkdtempSync(join(tmpdir(), "acq-catalog-"));
    directories.push(directory);
    const exit = await Effect.runPromise(
      Effect.provide(
        Effect.exit(
          Effect.gen(function* () {
            const store = yield* SourceCatalogStore;
            return yield* store.loadFeeds(directory);
          })
        ),
        SourceCatalogStoreLive
      )
    );
    expectFileMessage(
      exit,
      await nodeMessage(async () => {
        await readFileAsync(directory, "utf8");
      })
    );
  });

  it("keeps the Node message when writing the catalog fails", async () => {
    const directory = mkdtempSync(join(tmpdir(), "acq-catalog-"));
    directories.push(directory);
    const exit = await Effect.runPromise(
      Effect.provide(
        Effect.exit(
          Effect.gen(function* () {
            const store = yield* SourceCatalogStore;
            yield* store.saveFeeds(directory, []);
          })
        ),
        SourceCatalogStoreLive
      )
    );
    expectFileMessage(
      exit,
      await nodeMessage(() => {
        mkdirSync(dirname(directory), { recursive: true });
        writeFileSync(directory, "unused");
      })
    );
  });
});
