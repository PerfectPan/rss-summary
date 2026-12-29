type OmitUndefined<T extends Record<string, unknown>> = {
  [K in keyof T as undefined extends T[K] ? never : K]: T[K];
} & {
  [K in keyof T as undefined extends T[K] ? K : never]?: Exclude<T[K], undefined>;
};

/**
 * Returns a shallow copy of `record` without keys whose value is `undefined`.
 * Use at serialized/external boundaries where omitted keys differ from explicit `undefined`.
 */
export function omitUndefined<T extends Record<string, unknown>>(record: T): OmitUndefined<T> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (value !== undefined) {
      result[key] = value;
    }
  }
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- TypeScript cannot prove a filtered Object.entries copy matches the conditional OmitUndefined<T> mapped type.
  return result as OmitUndefined<T>;
}
