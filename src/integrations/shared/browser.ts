import { Effect } from "effect";

import { omitUndefined } from "../../kernel/index.js";

/**
 * Playwright lives here and nowhere else: every service that needs a real
 * browser (GitHub Home's rendered feed and login, the article reader) launches
 * Chromium through this module so channel fallback, context options, and page
 * lifecycle stay in one place. The launch helpers return scoped resources —
 * pair them with `Effect.scoped` at the call site.
 */
export type BrowserLaunchOptions = {
  browserChannel?: string;
  headless: boolean;
};

async function launchChromium(
  playwright: typeof import("playwright"),
  options: BrowserLaunchOptions
): Promise<Awaited<ReturnType<(typeof import("playwright"))["chromium"]["launch"]>>> {
  try {
    return await playwright.chromium.launch({
      channel: options.browserChannel,
      headless: options.headless
    });
  } catch (error) {
    if (!options.browserChannel) {
      throw error;
    }
    return playwright.chromium.launch({ headless: options.headless });
  }
}

function asBrowserError(cause: unknown): Error {
  return cause instanceof Error ? cause : new Error(String(cause));
}

function loadPlaywright() {
  return Effect.promise(() => import("playwright"));
}

export function launchBrowser(options: BrowserLaunchOptions) {
  return Effect.gen(function* () {
    const playwright = yield* loadPlaywright();
    return yield* Effect.acquireRelease(
      Effect.tryPromise({
        try: () => launchChromium(playwright, options),
        catch: asBrowserError
      }),
      (launched) => Effect.promise(() => launched.close())
    );
  });
}

export function openPage(options: { browserChannel?: string; headless: boolean; context?: Record<string, unknown> }) {
  return Effect.gen(function* () {
    const browser = yield* launchBrowser(options);
    const context = yield* Effect.acquireRelease(
      Effect.tryPromise({
        try: () => browser.newContext(options.context ?? {}),
        catch: asBrowserError
      }),
      (context) => Effect.promise(() => context.close())
    );
    return yield* Effect.acquireRelease(
      Effect.tryPromise({
        try: () => context.newPage(),
        catch: asBrowserError
      }),
      (page) => Effect.promise(() => page.close())
    );
  });
}

export function openRequestContext(options: {
  baseURL: string;
  storageState?: string;
  extraHTTPHeaders?: Record<string, string>;
}) {
  return Effect.gen(function* () {
    const playwright = yield* loadPlaywright();
    return yield* Effect.acquireRelease(
      Effect.tryPromise({
        try: () =>
          playwright.request.newContext(
            omitUndefined({
              baseURL: options.baseURL,
              storageState: options.storageState || undefined,
              extraHTTPHeaders: options.extraHTTPHeaders ?? {}
            })
          ),
        catch: asBrowserError
      }),
      (context) => Effect.promise(() => context.dispose())
    );
  });
}

export type RenderedPage = { html: string; url: string };

export type RenderPageOptions = {
  browserChannel?: string;
  headless: boolean;
  timeoutMs: number;
  url: string;
  waitForSelector?: string;
  userAgent?: string;
};

export function renderPage(input: RenderPageOptions): Effect.Effect<RenderedPage, unknown> {
  return Effect.scoped(
    Effect.gen(function* () {
      const page = yield* openPage({
        browserChannel: input.browserChannel,
        headless: input.headless,
        context: omitUndefined({ userAgent: input.userAgent || undefined })
      });
      yield* Effect.tryPromise({
        try: () => page.goto(input.url, { timeout: input.timeoutMs, waitUntil: "commit" }),
        catch: (cause) => cause
      });
      const selector = input.waitForSelector;
      if (selector) {
        yield* Effect.tryPromise({
          try: () => page.waitForSelector(selector, { timeout: input.timeoutMs }).catch(() => undefined),
          catch: (cause) => cause
        });
      }
      yield* Effect.tryPromise({
        try: () =>
          page.waitForLoadState("networkidle", { timeout: Math.min(input.timeoutMs, 5_000) }).catch(() => undefined),
        catch: (cause) => cause
      });
      const html = yield* Effect.tryPromise({
        try: () => page.content(),
        catch: (cause) => cause
      });
      return { html, url: page.url() };
    })
  );
}
