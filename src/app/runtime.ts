import { Cause, Effect, Exit, Layer, ManagedRuntime } from "effect";

import { errorMessage } from "../kernel/index.js";
import { AppLiveFromEnv, type AppServices } from "./layers.js";

type Stderr = {
  write(chunk: string): unknown;
};

export async function runPluginEffectWith<A, E, R>(effect: Effect.Effect<A, E, R>, layer: Layer.Layer<R>): Promise<A> {
  const runtime = ManagedRuntime.make(layer);
  try {
    return await runtime.runPromise(effect);
  } finally {
    await runtime.dispose();
  }
}

export function runPluginEffect<A, E>(effect: Effect.Effect<A, E, AppServices>): Promise<A> {
  return runPluginEffectWith(effect, AppLiveFromEnv);
}

export async function runCliEffect<A>(
  effect: Effect.Effect<A, Error, AppServices>,
  options: { stderr: Stderr; layer?: Layer.Layer<AppServices, Error> }
): Promise<number> {
  const program = Effect.provide(effect, options.layer ?? AppLiveFromEnv);
  const exit = await Effect.runPromiseExit(program);
  if (Exit.isSuccess(exit)) {
    return 0;
  }
  options.stderr.write(`${errorMessage(Cause.squash(exit.cause))}\n`);
  return 1;
}
