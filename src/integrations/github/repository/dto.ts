import { Option, Schema } from "effect";

import type { PullRequestDetails, RepositoryMetadata } from "../../../acquisition/index.js";

import { decodeSchema } from "../../shared/decode.js";
import { toPlainObject } from "../../shared/json-record.js";

const nullable = Schema.NullOr(Schema.Unknown);
const repositorySchema = Schema.Struct({
  full_name: Schema.optional(nullable),
  html_url: Schema.optional(nullable),
  description: Schema.optional(nullable),
  language: Schema.optional(nullable),
  stargazers_count: Schema.optional(nullable),
  topics: Schema.optional(nullable),
  pushed_at: Schema.optional(nullable)
});

const pullRequestSchema = Schema.Struct({
  title: Schema.optional(nullable),
  html_url: Schema.optional(nullable),
  body: Schema.optional(nullable)
});

const accountSchema = Schema.Struct({
  login: Schema.optional(nullable)
});

const decodeString = Schema.decodeUnknownOption(Schema.String);
const decodeNumber = Schema.decodeUnknownOption(Schema.Number);
const decodeUnknownArray = Schema.decodeUnknownOption(Schema.Array(Schema.Unknown));

function stringOrNull(value: unknown): string | null {
  return Option.getOrNull(decodeString(value));
}

function asNullableString(value: unknown): string | undefined {
  return Option.getOrUndefined(decodeString(value));
}

/** Repository metadata, soft-casting fields the schema rejects. */
export function repositoryMetadata(input: unknown): RepositoryMetadata {
  const decoded = decodeSchema(repositorySchema, input);
  const raw = decoded._tag === "Ok" ? decoded.value : toPlainObject(input);
  const topics = Option.getOrElse(decodeUnknownArray(raw.topics), () => []).flatMap((topic) => {
    const decodedTopic = decodeString(topic);
    return Option.isSome(decodedTopic) ? [decodedTopic.value] : [];
  });
  return {
    fullName: asNullableString(raw.full_name) ?? "",
    htmlUrl: asNullableString(raw.html_url) ?? "",
    description: stringOrNull(raw.description),
    language: stringOrNull(raw.language),
    stargazersCount: Option.getOrElse(decodeNumber(raw.stargazers_count), () => 0),
    topics,
    pushedAt: stringOrNull(raw.pushed_at)
  };
}

export function pullRequestDetails(input: unknown): PullRequestDetails {
  const decoded = decodeSchema(pullRequestSchema, input);
  const raw = decoded._tag === "Ok" ? decoded.value : toPlainObject(input);
  return {
    title: asNullableString(raw.title) ?? "",
    htmlUrl: asNullableString(raw.html_url) ?? "",
    body: stringOrNull(raw.body)
  };
}

export function followingLogins(input: unknown): string[] {
  const decoded = decodeSchema(Schema.Array(accountSchema), input);
  const rows =
    decoded._tag === "Ok" ? decoded.value : Option.getOrElse(decodeUnknownArray(input), () => []).map(toPlainObject);
  return rows.flatMap((row) => {
    const login = decodeString(toPlainObject(row).login);
    return Option.isSome(login) && login.value.length > 0 ? [login.value] : [];
  });
}
