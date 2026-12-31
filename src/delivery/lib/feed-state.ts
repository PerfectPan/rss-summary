/**
 * Delivery ledger: what has already been delivered and what has been researched.
 * Rules work on caller-supplied ids and keys so the ledger never needs to know
 * how candidates are shaped (research keys stay with the editorial layer).
 */
export type ResearchRecord = {
  at: string;
  decision?: string;
  reason?: string;
};

export type FeedState = {
  seen: Record<string, string>;
  researched: Record<string, ResearchRecord>;
};

export function createEmptyFeedState(): FeedState {
  return {
    seen: {},
    researched: {}
  };
}

/**
 * Return a new state with the given event ids recorded as delivered at `at`.
 * Existing keys keep their original position; new keys are appended in order,
 * so serializing the result stays byte-identical to the historical format.
 */
export function markDelivered(state: FeedState, ids: readonly string[], at: string): FeedState {
  const seen = { ...state.seen };
  for (const id of ids) {
    if (id) {
      seen[id] = at;
    }
  }
  return { ...state, seen };
}

export function markResearched(state: FeedState, key: string, record: ResearchRecord): FeedState {
  return { ...state, researched: { ...state.researched, [key]: record } };
}

/** Keep items that have at least one event id not yet recorded as delivered. */
export function filterUndelivered<T>(
  items: readonly T[],
  idsOf: (item: T) => readonly string[],
  state: FeedState
): T[] {
  return items.filter((item) => idsOf(item).some((id) => id && !state.seen[id]));
}

export function filterUnresearched<T>(items: readonly T[], keyOf: (item: T) => string, state: FeedState): T[] {
  return items.filter((item) => !state.researched[keyOf(item)]);
}

/**
 * Decode raw parsed JSON into a `FeedState`, byte-compatible with the
 * historical `loadFeedState`: sections that are undefined or null become
 * empty objects, every other parsed value passes through untouched, and
 * unknown top-level fields are dropped. Deliberately no Schema validation —
 * rejecting files the old loader accepted would change CLI behavior; tighten
 * this only as an explicit, separately reviewed change.
 */
export function decodeFeedState(raw: unknown): FeedState {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Deliberately preserves historical pass-through decoding without Schema validation.
  const parsed = raw as Partial<FeedState>;
  return {
    seen: parsed.seen ?? {},
    researched: parsed.researched ?? {}
  };
}
