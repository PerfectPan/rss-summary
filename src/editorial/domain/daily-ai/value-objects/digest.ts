import type { dailyAiCategories } from "../services/daily-ai.js";

export type DailyAiCategory = (typeof dailyAiCategories)[number];

type DailyAiSourceTier = "official" | "authoritative" | "aggregator" | "unverified";

export type DailyAiEvidence = {
  id: string;
  title: string;
  url: string;
  publishedAt: string;
  excerpt: string;
  tier: DailyAiSourceTier;
  sourceName: string;
  topicId?: string;
};

export type DailyAiXPost = {
  readonly id: string;
  readonly author: string;
  readonly title: string;
  readonly url: string;
  readonly publishedAt: string;
  readonly summary: string;
};

export type DailyAiWindow = {
  day: string;
  since: number;
  until: number;
  window: { since: string; until: string };
  windowLabel: string;
};

export type DailyAiEditorialItem = {
  category: DailyAiCategory;
  headline: string;
  refs: string[];
  reason?: string;
};

export type DailyAiDecision = {
  evidenceIds: string[];
  status: "selected" | "filtered" | "merged";
  reason: string;
};

type DailyAiEditorialIssueReason =
  | "invalid-draft"
  | "invalid-item"
  | "invalid-category"
  | "invalid-headline"
  | "unknown-reference";

export type DailyAiEditorialIssue = {
  index: number;
  refs: string[];
  reason: DailyAiEditorialIssueReason;
  message: string;
};

export type DailyAiEditorialValidation = {
  items: DailyAiEditorialItem[];
  issues: DailyAiEditorialIssue[];
};

export type DailyAiDigest = {
  evidence: DailyAiEvidence[];
  items: DailyAiEditorialItem[];
  audit: { decisions: DailyAiDecision[]; editorialIssues: DailyAiEditorialIssue[] };
};
