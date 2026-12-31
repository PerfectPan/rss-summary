type ItemId = string;

type SubjectKey = string;

export type ItemKind = "publication" | "paper" | "release" | "change" | "project" | "post";

/**
 * One signal per row of the existing base score table. Names describe the
 * signal, not the source that produced it.
 */
export type SignalType =
  | "endorsed"
  | "recommended-trending"
  | "recommended-personal"
  | "announced"
  | "released"
  | "forked"
  | "created"
  | "relationship"
  | "published-article"
  | "published-paper"
  | "change-merged"
  | "change-opened"
  | "change-closed"
  | "change-other";

export type CredibilityTier = "official" | "authoritative" | "aggregator" | "unrated";

export type CredibilityMethod = "configured-domain" | "article-read";

type TimePrecision = "instant" | "date";

export type Item = {
  id: ItemId;
  kind: ItemKind;
  subject: {
    key: SubjectKey;
    name: string;
    url?: string;
    profile?: {
      description?: string;
      keywords: string[];
      popularity?: number;
      lastActiveAt?: string;
    };
  };
  content: { title?: string; excerpt?: string; url?: string; keywords?: string[] };
  publishedAt: { value: string; precision: TimePrecision };
  provenance: {
    origin: string;
    actor?: { name: string; followed: boolean };
    note?: string;
  };
  credibility: { tier: CredibilityTier; method?: CredibilityMethod };
  signals: ReadonlyArray<{ type: SignalType; label: string }>;
  rank?: { position: number; score?: number };
  display: { label?: string; reference?: string; facts: string[] };
  /**
   * Opaque grouping and pass-through values written by adapters.
   * Editorial compares and copies them; it does not parse them.
   */
  routing?: ItemRouting;
};

export type ItemRouting = {
  groupKey: string;
  channel: string;
  channelRank: number;
  contentResearch: boolean;
  feedPrefix: string;
  sitePrefix: string;
  catalogResearchKey: string;
  role: "publication" | "change" | "other";
  titleLabel?: string;
  prSuffix?: string;
  strippedRepo: string;
  directUrl?: string;
  description?: string;
  fallbackUrl: string;
  /** Pass-through repository record. Key order is the adapter's. */
  record?: {
    fullName: string;
    htmlUrl: string;
    description: string | null;
    language: string | null;
    stargazersCount: number;
    topics: string[];
    pushedAt: string | null;
  };
};

/**
 * The historical activity card: the CLI `--json` output exposes it and the
 * ranking/identity schemes still read its fields, so the shape lives beside
 * the Item model. Source services spell the `source` values; this type keeps
 * the field open instead of naming any provider.
 */
export type ActivityCardDto = {
  id: string;
  type: ActivityType;
  source?: string;
  actor: string;
  repo: string;
  createdAt: string;
  action?: string;
  prNumber?: number;
  detailUrl?: string;
  htmlUrl?: string;
  title?: string;
  summary?: string;
  sourceName?: string;
  sourceUrl?: string;
  tags?: string[];
};

/**
 * Which source family produced the card. Historically a closed set of
 * provider names; the integrations own those spellings now, so the card keeps
 * the field open and consumers compare values, not literals.
 */
export type ActivitySource = string;

export type ActivityType =
  | "watch"
  | "pull_request"
  | "release"
  | "fork"
  | "create"
  | "trending"
  | "recommendation"
  | "follow"
  | "announcement"
  | "article"
  | "paper"
  | "other";

export type RepositoryMetadata = {
  fullName: string;
  htmlUrl: string;
  description: string | null;
  language: string | null;
  stargazersCount: number;
  topics: string[];
  pushedAt: string | null;
};

export type PullRequestDetails = {
  title: string;
  htmlUrl: string;
  body: string | null;
};

export type Acquired = {
  item: Item;
  card: ActivityCardDto;
};
