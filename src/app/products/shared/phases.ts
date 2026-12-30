import { Option, Schema } from "effect";

const maxCachedCollections = 8;

const decodeInputRecord = Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.Unknown));
const decodeString = Schema.decodeUnknownOption(Schema.String);

export function cacheKey(request: Record<string, unknown>): string {
  return JSON.stringify(
    Object.fromEntries(Object.entries(request).sort(([left], [right]) => left.localeCompare(right)))
  );
}

function trimCache<T>(cache: Map<string, T>): void {
  while (cache.size > maxCachedCollections) {
    cache.delete(cache.keys().next().value!);
  }
}

export async function resolveCachedCollection<T>(
  cache: Map<string, T>,
  key: string,
  refresh: boolean,
  collect: () => Promise<T>,
  onCollected?: (collected: T) => Promise<void>
): Promise<T> {
  let collected = cache.get(key);
  if (refresh || !collected) {
    collected = await collect();
    cache.set(key, collected);
    trimCache(cache);
    if (onCollected) {
      await onCollected(collected);
    }
  }
  return collected;
}

export function parsePhaseInput<const Phase extends string>(
  value: unknown,
  label: string,
  allowedPhases: readonly Phase[],
  requireOccurrence: boolean
): {
  phase: Phase | undefined;
  request: Record<string, unknown>;
  record: Record<string, unknown>;
} {
  const decoded = decodeInputRecord(value);
  if (Option.isNone(decoded)) {
    throw new Error(`${label} input must be an object.`);
  }
  const record = decoded.value;
  const rawPhase = record.phase;
  const phase = rawPhase === undefined ? undefined : allowedPhases.find((candidate) => candidate === rawPhase);
  if (rawPhase !== undefined && phase === undefined) {
    throw new Error(`phase must be ${allowedPhases.join(", ")}.`);
  }
  if (requireOccurrence && phase && Option.isNone(decodeString(record.occurrence))) {
    throw new Error("multi-phase subscription execution requires occurrence.");
  }
  const { draft: _draft, phase: _phase, research: _research, selection: _selection, ...request } = record;
  return { phase, request, record };
}
