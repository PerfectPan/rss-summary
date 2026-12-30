import { Schema } from "effect";

import type { NewsSearchError } from "../errors/search-failure.js";

const searchFailureSchema = Schema.Struct({
  _tag: Schema.Literal("SearchFailure"),
  code: Schema.String
});

const isSearchFailureShape = Schema.is(searchFailureSchema);

/** Matches `NewsSearchError` instances and plain tagged failure objects across boundaries. */
export function isSearchFailure(value: unknown): value is NewsSearchError {
  return isSearchFailureShape(value);
}
