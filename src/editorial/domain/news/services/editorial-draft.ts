import { isSameHeadline } from "../../identity/services/title-matching.js";
import type {
  NewsEditorialIssue,
  NewsEditorialItem,
  NewsEditorialValidation,
  NewsEvidence,
  NewsTopic
} from "../value-objects/news.js";
import { foreignScriptPattern } from "./news-quality.js";

const maxNewsDraftItems = 8;
const maxHeadlineLength = 60;
const maxSummaryLength = 120;
const maxSourceNameLength = 24;

// Verified unique Traditional-only CJK characters (no Simplified Chinese false positives).
const traditionalOnlyPattern =
  /[發開軟體積運負載執環網資訊報導顯認為機構萬億點個這與將對於從來進後時間過還會說讓給稱據關門問題見現當實際應該無經濟業產廠國區場數條規則監統計預測評權強動總結備註頁碼專組織臺灣廣東聯優設試佈]/u;

const hanPattern = /\p{Script=Han}/gu;
const asciiWordPattern = /[A-Za-z]+/gu;
const englishClausePattern = /\b[A-Za-z]+(?:\s+[A-Za-z]+){3,}\b/u;

const headlineBoilerplatePattern = /[?？!！]|<\s*文章列表|文章列表|^#\s/u;
const summaryBoilerplatePattern = /^(?:#{1,2}\s)|来源[:：]|举报|浏览数|Last updated:/iu;
const invalidSourceTokenPattern = /[<>]|文章列表|https?:\/\/|\.(?:co\.kr|com|net|org|cn|io)(?:\b|$)/iu;

function countChars(text: string, pattern: RegExp): number {
  return text.match(pattern)?.length ?? 0;
}

function hanWordRatio(text: string): { han: number; ratio: number } {
  const han = countChars(text, hanPattern);
  const asciiWords = countChars(text, asciiWordPattern);
  const total = han + asciiWords;
  return { han, ratio: total === 0 ? 0 : han / total };
}

function checkChineseScript(
  text: string,
  field: "headline" | "summary" | "sourceName",
  minHan: number,
  minRatio: number
): Pick<NewsEditorialIssue, "reason" | "message"> | undefined {
  if (foreignScriptPattern.test(text)) {
    return {
      reason: field === "sourceName" ? "invalid-source-name" : "non-chinese-text",
      message: `${field} contains unsupported non-Chinese script`
    };
  }
  if (traditionalOnlyPattern.test(text)) {
    return {
      reason: field === "sourceName" ? "invalid-source-name" : "traditional-chinese",
      message: `${field} must use Simplified Chinese`
    };
  }
  if (field !== "sourceName" && englishClausePattern.test(text)) {
    return {
      reason: "non-chinese-text",
      message: `${field} contains an untranslated English phrase`
    };
  }
  const { han, ratio } = hanWordRatio(text);
  if (han < minHan || ratio < minRatio) {
    return {
      reason: field === "sourceName" ? "invalid-source-name" : "non-chinese-text",
      message: `${field} must be written in Simplified Chinese`
    };
  }
  return undefined;
}

function codePointLength(value: string): number {
  return Array.from(value).length;
}

function validateTextField(
  text: string,
  options: {
    field: "headline" | "summary";
    maxLength: number;
    lengthReason: "invalid-headline" | "invalid-summary";
    boilerplatePattern: RegExp;
    boilerplateMessage: string;
    minHan: number;
    minRatio: number;
  }
): Pick<NewsEditorialIssue, "reason" | "message"> | undefined {
  const length = codePointLength(text);
  if (length < 1 || length > options.maxLength) {
    return {
      reason: options.lengthReason,
      message: length < 1 ? `${options.field} is required` : `${options.field} exceeds ${options.maxLength} characters`
    };
  }
  if (options.boilerplatePattern.test(text)) {
    return {
      reason: "clickbait-or-boilerplate",
      message: options.boilerplateMessage
    };
  }
  return checkChineseScript(text, options.field, options.minHan, options.minRatio);
}

function validateSourceName(sourceName: string): Pick<NewsEditorialIssue, "reason" | "message"> | undefined {
  const sourceLength = codePointLength(sourceName);
  if (sourceLength < 1 || sourceLength > maxSourceNameLength || invalidSourceTokenPattern.test(sourceName)) {
    return {
      reason: "invalid-source-name",
      message: "sourceName must be a concise Chinese name without URLs, domains, or breadcrumb tokens"
    };
  }
  return checkChineseScript(sourceName, "sourceName", 1, 0);
}

export type DecodedNewsDraftItem =
  | {
      readonly kind: "item";
      readonly topicId?: string;
      readonly headline?: string;
      readonly summary?: string;
      readonly sourceName?: string;
      readonly refs?: readonly string[];
    }
  | { readonly kind: "invalid" };

export type DecodedNewsDraft =
  | { readonly kind: "array"; readonly entries: readonly DecodedNewsDraftItem[] }
  | { readonly kind: "invalid" };

function validateNewsItem(
  entry: DecodedNewsDraftItem,
  index: number,
  knownEvidence: ReadonlySet<string>,
  enabledTopics: ReadonlyMap<string, number>
): { item: NewsEditorialItem } | { issue: NewsEditorialIssue } {
  if (entry.kind !== "item") {
    return { issue: { index, refs: [], reason: "invalid-item", message: "editorial item must be an object" } };
  }
  const topicId = entry.topicId === undefined ? "" : entry.topicId.trim();
  const headline = entry.headline === undefined ? "" : entry.headline.trim();
  const summary = entry.summary === undefined ? "" : entry.summary.trim();
  const sourceName = entry.sourceName === undefined ? "" : entry.sourceName.trim();
  const refs = entry.refs ? [...new Set(entry.refs.filter((ref) => ref.trim() !== ""))] : [];

  if (!enabledTopics.has(topicId)) {
    return { issue: { index, refs, reason: "invalid-topic", message: `invalid or disabled topicId: ${topicId}` } };
  }
  if (refs.length === 0 || refs.some((ref) => !knownEvidence.has(ref))) {
    return { issue: { index, refs, reason: "unknown-reference", message: "unknown or empty reference" } };
  }

  const fieldIssue =
    validateTextField(headline, {
      field: "headline",
      maxLength: maxHeadlineLength,
      lengthReason: "invalid-headline",
      boilerplatePattern: headlineBoilerplatePattern,
      boilerplateMessage: "headline contains clickbait punctuation or listing boilerplate",
      minHan: 4,
      minRatio: 0.45
    }) ??
    validateTextField(summary, {
      field: "summary",
      maxLength: maxSummaryLength,
      lengthReason: "invalid-summary",
      boilerplatePattern: summaryBoilerplatePattern,
      boilerplateMessage: "summary contains scraped markdown or page boilerplate",
      minHan: 8,
      minRatio: 0.5
    }) ??
    validateSourceName(sourceName);
  if (fieldIssue) {
    return { issue: { index, refs, ...fieldIssue } };
  }

  return { item: { topicId, headline, summary, sourceName, refs } };
}

function draftIssue(
  index: number,
  refs: string[],
  reason: NewsEditorialIssue["reason"],
  message: string
): NewsEditorialIssue {
  return { index, refs, reason, message };
}

/** Validate a Simplified-Chinese editorial news draft against collected evidence and topic quotas. */
export function validateNewsEditorialDraftEntries(
  draft: DecodedNewsDraft,
  evidence: readonly NewsEvidence[],
  topics: readonly Pick<NewsTopic, "id" | "maxItems" | "enabled">[]
): NewsEditorialValidation {
  if (draft.kind !== "array") {
    return {
      items: [],
      issues: [draftIssue(-1, [], "invalid-draft", "editorial output must be an array")]
    };
  }

  const knownEvidence = new Set(evidence.map(({ id }) => id));
  const enabledTopics = new Map(topics.filter(({ enabled }) => enabled).map(({ id, maxItems }) => [id, maxItems]));
  const items: NewsEditorialItem[] = [];
  const issues: NewsEditorialIssue[] = [];
  const usedRefs = new Set<string>();
  const topicCounts = new Map<string, number>();

  for (const [index, entry] of draft.entries.entries()) {
    const validated = validateNewsItem(entry, index, knownEvidence, enabledTopics);
    if ("issue" in validated) {
      issues.push(validated.issue);
      continue;
    }
    const { item } = validated;
    const duplicateRef = item.refs.find((ref) => usedRefs.has(ref));
    if (duplicateRef) {
      issues.push({
        index,
        refs: item.refs,
        reason: "duplicate-reference",
        message: `reference already used by another item: ${duplicateRef}`
      });
      continue;
    }
    if (items.some((existing) => isSameHeadline(existing.headline, item.headline))) {
      continue;
    }
    const maxForTopic = enabledTopics.get(item.topicId)!;
    const currentCount = topicCounts.get(item.topicId) ?? 0;
    if (currentCount >= maxForTopic || items.length >= maxNewsDraftItems) {
      issues.push({
        index,
        refs: item.refs,
        reason: "topic-quota-exceeded",
        message:
          items.length >= maxNewsDraftItems
            ? `brief cap of ${maxNewsDraftItems} items exceeded`
            : `topic ${item.topicId} quota of ${maxForTopic} exceeded`
      });
      continue;
    }
    items.push(item);
    topicCounts.set(item.topicId, currentCount + 1);
    for (const ref of item.refs) {
      usedRefs.add(ref);
    }
  }

  return { items, issues };
}
