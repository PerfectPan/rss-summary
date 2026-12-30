import { readFileSync } from "node:fs";

import { Option, Schema } from "effect";

import type { NewsQueryIntent, NewsSourcePolicy } from "../../../editorial/index.js";
import type { NewsTopic, NewsTopicQuery } from "./output.js";
import { defaultNewsTopicsFile } from "../../config/assets.js";
import { optionalBoolean, requiredString, requirePositiveInteger, requireRecord } from "../../config/parse.js";
import { omitUndefined } from "../../../kernel/index.js";
const topicIdPattern = /^[a-z][a-z0-9-]*$/u;
const queryIdPattern = /^[a-z][a-z0-9-]*$/u;
const maxSearchQueryLength = 100;
const queryIntents = [
  "model-release",
  "developer-change",
  "service-incident",
  "security-advisory",
  "policy-action",
  "capital-event"
] as const satisfies readonly NewsQueryIntent[];
const newsTopicLimits = {
  maxItemsPerTopic: 10,
  maxQueriesPerTopic: 8,
  maxTopics: 8,
  maxTotalQueries: 32
} as const;

const decodeArray = Schema.decodeUnknownOption(Schema.Array(Schema.Unknown));

/** Keywords for the parallel supplement search; one request per keyword. */
function parseDeepSeekQuery(value: unknown, context: string): { queries: string[] } {
  const record = requireRecord(value, `${context} deepseek`);
  const queries = decodeArray(record.queries);
  if (Option.isNone(queries) || queries.value.length < 1 || queries.value.length > 4) {
    throw new Error(`${context} deepseek queries must contain 1 to 4 keywords.`);
  }
  return {
    queries: queries.value.map((item, index) => {
      const keyword = requiredString(item, `${context} deepseek query ${index + 1}`);
      if (keyword.length > 100) {
        throw new Error(`${context} deepseek query must not exceed 100 characters.`);
      }
      return keyword;
    })
  };
}

function parseQueryIntent(value: unknown, id: string): NewsQueryIntent {
  const matched = queryIntents.find((intent) => intent === value);
  if (matched) {
    return matched;
  }
  throw new Error(`News query ${id} has an unsupported intent.`);
}

function parseTerms(value: unknown, context: string, required: boolean): string[] {
  const terms = decodeArray(value);
  if (Option.isNone(terms) || (required && terms.value.length === 0)) {
    throw new Error(`${context} must be ${required ? "a non-empty" : "an"} array.`);
  }
  if (terms.value.length > 32) {
    throw new Error(`${context} supports at most 32 terms.`);
  }
  return terms.value.map((term, index) => requiredString(term, `${context} term ${index + 1}`));
}

function parseSourcePolicy(value: unknown, id: string): NewsSourcePolicy {
  if (value === "authoritative" || value === "official" || value === "news") {
    return value;
  }
  throw new Error(`News topic ${id} sourcePolicy must be news, authoritative or official.`);
}

function parseGlmQuery(value: unknown, context: string): NonNullable<NewsTopicQuery["glm"]> {
  const record = requireRecord(value, `${context} glm`);
  const query = requiredString(record.query, `${context} glm query`);
  if (query.length > 70) {
    throw new Error(`${context} glm query must not exceed 70 characters.`);
  }
  const rawDomains = decodeArray(record.domains);
  if (Option.isNone(rawDomains) || rawDomains.value.length < 1 || rawDomains.value.length > 8) {
    throw new Error(`${context} glm domains must contain 1 to 8 hostnames.`);
  }
  const domains = rawDomains.value.map((value) => {
    const domain = requiredString(value, `${context} glm domain`).toLowerCase();
    if (
      !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/u.test(domain) ||
      /\.(?:local|internal|test|invalid)$/u.test(domain)
    ) {
      throw new Error(`${context} glm domain must be a public hostname.`);
    }
    return domain;
  });
  let sourceQueries: Record<string, string> | undefined;
  if (record.sourceQueries !== undefined) {
    const entries = requireRecord(record.sourceQueries, `${context} glm sourceQueries`);
    sourceQueries = {};
    for (const [domain, value] of Object.entries(entries)) {
      if (!domains.includes(domain)) {
        throw new Error(`${context} source query must use a configured domain.`);
      }
      const text = requiredString(value, `${context} source query`);
      if (text.length > 70) {
        throw new Error(`${context} source query must not exceed 70 characters.`);
      }
      sourceQueries[domain] = text;
    }
  }
  return omitUndefined({ query, domains: [...new Set(domains)], sourceQueries });
}

function parseQuery(value: unknown, topicId: string, queryIndex: number, queryIds: Set<string>): NewsTopicQuery {
  const context = `news topic ${topicId} query ${queryIndex + 1}`;
  const record = requireRecord(value, context);
  const id = requiredString(record.id, `${context} id`);
  if (!queryIdPattern.test(id)) {
    throw new Error(`News query id must use kebab-case: ${id}`);
  }
  if (queryIds.has(id)) {
    throw new Error(`Duplicate news query id: ${id}`);
  }
  queryIds.add(id);
  const text = requiredString(record.text, `${context} text`);
  if (text.length > maxSearchQueryLength) {
    throw new Error(`${context} text must not exceed ${maxSearchQueryLength} characters.`);
  }
  const intent = parseQueryIntent(record.intent, id);
  return omitUndefined({
    id,
    text,
    intent,
    glm: record.glm === undefined ? undefined : parseGlmQuery(record.glm, context),
    deepseek: record.deepseek === undefined ? undefined : parseDeepSeekQuery(record.deepseek, context),
    subjectAny: parseTerms(record.subjectAny, `${context} subjectAny`, true),
    eventAny: parseTerms(record.eventAny, `${context} eventAny`, true),
    excludedAny: parseTerms(record.excludedAny, `${context} excludedAny`, false)
  });
}

/** @internal */
export function parseNewsTopics(value: string): NewsTopic[] {
  const raw: unknown = JSON.parse(value);
  const parsed = decodeArray(raw);
  if (Option.isNone(parsed)) {
    throw new Error("News topic configuration must be a JSON array.");
  }
  if (parsed.value.length > newsTopicLimits.maxTopics) {
    throw new Error(`News topic configuration supports at most ${newsTopicLimits.maxTopics} topics.`);
  }

  const ids = new Set<string>();
  const queryIds = new Set<string>();
  const topics = parsed.value.map((item, index) => {
    const record = requireRecord(item, `news topic ${index + 1}`);
    const id = requiredString(record.id, `news topic ${index + 1} id`);
    if (!topicIdPattern.test(id)) {
      throw new Error(`News topic id must use kebab-case: ${id}`);
    }
    if (ids.has(id)) {
      throw new Error(`Duplicate news topic id: ${id}`);
    }
    ids.add(id);

    const label = requiredString(record.label, `news topic ${id} label`);
    const icon = requiredString(record.icon ?? "📰", `news topic ${id} icon`);
    const enabled = optionalBoolean(record.enabled, true, `news topic ${id} enabled`);
    const sourcePolicy = parseSourcePolicy(record.sourcePolicy, id);
    const maxItems = requirePositiveInteger(record.maxItems, 5, `news topic ${id} maxItems`);
    if (maxItems > newsTopicLimits.maxItemsPerTopic) {
      throw new Error(`News topic ${id} maxItems must not exceed ${newsTopicLimits.maxItemsPerTopic}.`);
    }
    const rawQueries = decodeArray(record.queries);
    if (Option.isNone(rawQueries) || rawQueries.value.length === 0) {
      throw new Error(`News topic ${id} must define at least one query.`);
    }
    if (rawQueries.value.length > newsTopicLimits.maxQueriesPerTopic) {
      throw new Error(`News topic ${id} supports at most ${newsTopicLimits.maxQueriesPerTopic} queries.`);
    }
    const queries = rawQueries.value.map((query, queryIndex) => parseQuery(query, id, queryIndex, queryIds));

    return { id, label, icon, enabled, sourcePolicy, maxItems, queries };
  });
  const totalQueries = topics.reduce((total, topic) => total + topic.queries.length, 0);
  if (totalQueries > newsTopicLimits.maxTotalQueries) {
    throw new Error(`News topic configuration supports at most ${newsTopicLimits.maxTotalQueries} queries.`);
  }
  return topics;
}

export function loadNewsTopics(filePath = defaultNewsTopicsFile()): NewsTopic[] {
  return parseNewsTopics(readFileSync(filePath, "utf8"));
}
