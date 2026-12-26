# RFC: Source-grounded Daily AI Digest

Status: implemented

## Decision

`generate-digest` remains the scheduled and on-demand **My subscriptions** product. The existing
`morning-feed-digest` ID continues to invoke it. Daily AI Digest uses the independent
`daily-ai-digest` automation for the rolling 24 hours before each occurrence, so enabling it cannot
silently remove subscription delivery. Noon and evening news keep their time windows and delivery IDs.

The daily product excludes arXiv and sources tagged `Papers` or `Academic` before collection,
because paper candidates are not publishable in this product. Official research announcements
remain eligible; standalone industry collection and the shared source list are unchanged.
It combines the remaining curated first-party sources from `industry-feeds.json` with subscribed
X accounts (`DAILY_AI_X_HANDLES`; default list in [Runtime Configuration Reference](../reference/configuration.md)) for its complete rolling window. Broad news search remains a
separate product. The reusable account collector accepts caller-owned windows and shares native
Grok transport, request budgets and caching with news; see [X collection](../reference/grok-x-search.md).
Every publishable item is backed by public
evidence (`id`, normalized title, canonical URL, published time, cleaned excerpt and
source tier). The Agent owns semantic selection, translation or summarization, and category choice.
Code validates only the structured contract, declared categories, known references, public URLs,
length and duplicates.

The Rivus Tool uses a two-phase contract. `collect` returns normalized evidence but no
deliverable Markdown. The agent edits only structured `{category, headline, refs, reason?}` data
from that evidence, then calls `render`. The optional `reason` field (at most 240 characters) records
why the agent chose that category in local diagnostics snapshots and is omitted from rendered Markdown. The second phase resolves the original cached
evidence, validates each draft item independently and is the only phase allowed to produce final
Markdown. One malformed item cannot discard valid siblings. An explicit empty array is a valid editorial decision when no evidence merits delivery. When a
nonempty or malformed draft contains no valid item, the Tool returns `DAILY_AI_DRAFT_VALIDATION_FAILED` and keeps the evidence snapshot for a
bounded retry. The collect message retains every normalized evidence item and full excerpt, plus
source health and counts; it omits per-candidate audit details. The render message contains only
final Markdown, item count, validation issues, warnings, window metadata and delivery receipt.
Full collect/render evidence and audit snapshots are stored locally for recovery, separately from
model messages and business delivery state. This reduces repeated input without imposing an item
quota or discarding source content.

## Safety and quality invariants

- Categories are: 概览/要闻, 额度重置, 模型发布, 开发生态, 产品应用, 行业动态, 技术与洞察.
  Each category carries explicit, criteria-based inclusion and exclusion boundaries (`dailyAiCategoryDefinitions`), embedded in `dailyAiEditorialPolicy` and `collect`'s `editorialContract.selectionPolicy` alongside concrete negative examples:
  - `额度重置` covers usage/quota reset, limit-clear, and reset schedule/progress announcements for AI models, coding agents, or subscriptions (including brief reset and second-reset updates from product leads such as OpenAI Codex lead `@thsottiaux`), while excluding routine subscription plans, permanent pricing changes, or general platform quota rules. Editorial guidance prioritizes `@thsottiaux` reset updates even when Grok summaries omit "Codex" or "quota", while still skipping greetings and non-reset chit-chat from the same account and never fabricating facts absent from evidence.
  - `模型发布` covers new models, new versions/checkpoints, open-weight releases, and first-time new-model previews regardless of announcement channel (official blog, client release notes, or third-party platform announcement), with previews labeled explicitly. Headlines must center on the model itself (capabilities, specs, context, pricing, positioning) rather than framing client defaults or platform rollouts as the subject; mixed release notes containing a new model and client updates merge into one `模型发布` item focused on the model.
  - `开发生态` covers developer-facing toolchains, platforms, APIs, cloud/CI infrastructure, and client default or platform rollout updates involving already-existing models (excluding quota-reset announcements); `产品应用` covers end-user or enterprise application updates and routine subscription plans (excluding quota-reset announcements); `行业动态` covers commercial, strategic, and governance events; `技术与洞察` covers research, benchmarks, safety/alignment disclosures, and technical insights; `概览/要闻` features the day's 1–3 highest-impact headline developments (important new model releases, core product capabilities from major labs, major safety/alignment assessments, or industry-wide events) and is left empty only when no standout headline events exist (never as a fallback for ordinary updates).
  - Category choice and release-note merging remain model-owned rather than enforced by brittle keyword guardrails in code; code validates only the structured contract (`category` enum, `headline` length, known `refs`, optional `reason` capped to 240 characters, and exact-headline deduplication).
- The Agent decides which evidence represents a meaningful event and writes a concise Chinese
  headline without introducing unsupported facts.
- Evidence with the same canonical URL or exact normalized title is merged and cites every
  supporting source; semantic deduplication remains Agent-owned.
- RSS boilerplate, navigation and subscription promotion are removed before editorial use.
  Date-only RSS/Atom timestamps stamped at exact UTC midnight (`00:00:00 GMT/UTC/Z/+0000`) are
  normalized to `12:00:00Z` (matching web-page date-only normalization) so same-day official
  announcements are not dropped by the `+08:00` 09:10 rolling window boundary.
- Select and order events by user impact without a fixed item count;
  combine versions and changes from the same tool into one event. Version/build-only releases,
  including alpha, beta, preview, rc and nightly builds, are omitted. A prerelease is worth
  including only when evidence supports an important feature, security fix or breaking change;
  explicitly label it as a prerelease. When AI model, product, research, and safety candidates
  are sufficient, skip unrelated pure cloud infrastructure, WAF/network rules, or single
  secret-scanner detector DevOps changelogs to protect signal-to-noise ratio. Headlines follow a
  concise single-line `主语 + 做了什么 + 一个关键数字或影响` style targeting 20–35 characters (within
  the 90-character hard limit), avoiding secondary clauses joined by `并`/`同时` and omitting
  implementation details, internal API names/fields, or minor parameters. They explain the
  concrete change and impact, never infer features from version numbers. The Tool returns these
  instructions with collect evidence.
- Model/editor output is data, never directly deliverable prose. Code does not infer categories or
  semantic validity from title keyword lists, and it never substitutes a source title as fallback.
- Local audit snapshots record public evidence and decisions but never cookies, tokens or private HTML.
- X account failures remain in per-account source audit while official collection continues;
  official-source failures retain their source-status warning. The aggregate fails only when no
  collector yields usable evidence. X posts remain model-relayed evidence with visible author
  attribution (such as `@handle 称`) and source labels; headlines do not append repetitive
  `未独立核验` / `未经独立核验` suffixes, and a current post about an old event is not a new
  announcement.
- Each event renders one primary inline source badge (preferring higher-tier evidence: `official` >
  `authoritative` > `aggregator` > `unverified`, then valid URL, then the draft's `refs` order),
  omitting additional refs from rendered output while keeping all cited `refs` in audit and delivery
  receipts, with no repeated trailing source list.

## Delivery state

Generation returns an idempotent receipt containing the occurrence and selected evidence
IDs. A receipt is committed only after successful delivery; repeated commits are no-ops,
and failed delivery leaves delivery state unchanged. This boundary is independently testable and
keeps generation retries from changing business delivery state or sending messages. X account collection
can still reserve request attempts and update its operational response cache; a repeated collection
is subject to the same shared budget.
