import type { CredibilityTier, Item, SearchResult } from "../../acquisition/index.js";
import { omitUndefined } from "../../kernel/index.js";

function searchResultExcerpt(result: SearchResult): string | undefined {
  return result.summary ?? result.snippet;
}

export function itemFromSearchResult(
  result: SearchResult,
  options: {
    kind: "publication" | "post";
    excerpt?: string | undefined;
    publishedAt: Item["publishedAt"];
    provenance: Item["provenance"];
    credibility: { tier: CredibilityTier };
    rankScore?: number | undefined;
  }
): Item {
  return {
    id: result.id,
    kind: options.kind,
    subject: {
      key: result.url,
      name: result.siteName ?? result.url,
      url: result.url
    },
    content: omitUndefined({
      title: result.title,
      excerpt: options.excerpt || undefined,
      url: result.url
    }),
    publishedAt: options.publishedAt,
    provenance: options.provenance,
    credibility: options.credibility,
    signals: [],
    rank: omitUndefined({
      position: result.rankPosition,
      score: options.rankScore
    }),
    display: omitUndefined({
      label: result.siteName || undefined,
      reference: result.url,
      facts: []
    })
  };
}

export function itemFromPublication(
  result: SearchResult,
  options: {
    publishedAt: Item["publishedAt"];
    provenance: Item["provenance"];
    credibility: { tier: CredibilityTier };
    rankScore?: number | undefined;
  }
): Item {
  return itemFromSearchResult(result, {
    kind: "publication",
    excerpt: searchResultExcerpt(result),
    publishedAt: options.publishedAt,
    provenance: options.provenance,
    credibility: options.credibility,
    rankScore: options.rankScore
  });
}
