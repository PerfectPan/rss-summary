# CONTEXT — Glossary

Domain vocabulary used across the code base. Where a term is overloaded, the "Same name, different meaning" notes specify which file owns each sense.

## Integrations

- **Integration**: one external service's complete anti-corruption layer (ACL) under `src/integrations/<service>/` — transport (`client.ts`), response schemas/decoding (`dto.ts`), field-semantics mapping (`mapper.ts`), and the `Layer` implementing the owning module's port. Grouping by service (a deliberate departure from agent-kit's per-concept `adapters/` split) keeps transport and format knowledge in one place; no `adapters/` directories remain anywhere (module-local plumbing uses purposeful names like `infra/notifier/` and `infra/platform/`, and "adapter" appears only in this glossary and `tests/support/` suite names).
- **ACL (anti-corruption layer)**: edge boundary decoding external DTOs so only the mapper interprets service-specific fields (e.g., mapping authority levels to `CredibilityTier`).
- **Port**: a module's `Context.Service` plug socket in `application/ports.ts` keyed `rss-summary/<module>/<Port>/v1`. Modules and tests depend only on ports; `app/layers.ts` wires implementations.
- **Driven adapter**: the hexagonal role an integration plays — the application calls outward through a port and the integration answers, so integrations may import module facades while business modules never import integrations.

## Acquisition

- **Item**: source-neutral model of one piece of information (`src/acquisition/domain/item/value-objects/item.ts`), carrying `kind` (`publication` / `paper` / `release` / `change` / `project` / `post`), `subject`, `content`, `publishedAt`, `provenance`, `credibility`, `signals`, and presentation-only `display`. Editorial consumes `Item` types only.
- **SignalType**: source-free closed vocabulary of why an Item exists (`endorsed`, `recommended-trending`, `published-paper`, `change-merged`, …); integrations emit signals, editorial scores them.
- **Credibility**: `CredibilityTier` (`official` / `authoritative` / `aggregator` / `unrated`) + `CredibilityMethod` (`configured-domain` / `article-read`), mapped by search integrations and consumed by editorial's news funnel.
- **Acquired**: `{ item, card }` returned by collection use cases (`src/acquisition/domain/item/value-objects/activity-card.ts` and `src/integrations/shared/activity-card.ts`). `card` is the `ActivityCardDto` projection retained for ranking, `--json` output, and skills.
- **SearchBudget**: persisted aggregate over paid search requests (`src/acquisition/domain/budget/aggregates/search-budget.ts`) holding daily/monthly counters, non-refundable per-request reservations, and sha256-keyed raw response cache in `.state/news-search.json` (shared by news and Daily AI X collection).

## Editorial

- **Evidence**: bounded, source-grounded projection shown to the Agent (`SubscriptionEvidence` with `summaryPolicy`, and `DailyAiEvidence`). Same name, different meaning:

| Term                                                    | Owner                                                                           | Meaning                                                                                                   |
| ------------------------------------------------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `SubscriptionEvidence` / `DailyAiEvidence`              | editorial                                                                       | Agent-facing records above                                                                                |
| `transcriptEvidence` / `videoVisualEvidence`            | reading / video (`src/integrations/video/evidence.ts`)                          | text built from captions, audio transcripts, and key-frame analysis                                       |
| `presentationEvidence` on `CandidateDecision`           | editorial (`src/editorial/domain/decision/value-objects/candidate-decision.ts`) | matched interest term or importance phrase that expanded an item to `summary` depth, stored in run audits |
| `ActivityCardDto` (aliased `ActivityCard` in editorial) | acquisition                                                                     | not evidence: JSON activity card exposed by CLI `--json` and consumed by skills                           |

- **Decision**: reasoned editorial/funnel record per candidate or item (never recomputed from rendered Markdown). Actual observable locations by product:

| Type                                    | Product                  | Where observable                                                                                                                                                                                |
| --------------------------------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CandidateDecision`                     | subscriptions / frontier | CLI `.state/runs/YYYY-MM-DD/*.json` and Rivus `generate-industry-brief` / single-phase `generate-digest` `audit.candidates` (Rivus subscriptions `render` also adds `audit.editorialSelection`) |
| `NewsHitDecision` / `NewsStoryDecision` | noon / evening news      | aggregated in single-phase `audit.queries[].rejected` and `audit.counts`; `scoreBreakdown` lives on `stories[]`; two-phase `render` returns `editorialIssues` + `stories[]`                     |
| `DailyAiDecision`                       | Daily AI                 | local diagnostics snapshot (`result.audit.decisions`); Rivus `render` returns only `audit.editorialIssues`                                                                                      |

- **Edition**: scheduled news slot `NewsBriefEdition = "noon" | "evening"` (`src/editorial/domain/news/value-objects/news.ts`) selecting query rotation and labels (not a software version or output document). The run timestamp is its `occurrence`.

## Delivery

- **Ledger**: delivered/researched memory in `.state/feed-state.json` and `.state/industry-state.json` (`seen` event IDs, `researched` keys, only-new filters). Distinct from Rivus's own card-delivery ledger; this repo's Rivus Tools never write business seen state.
- **`RunPresentationDepth` / `RunPresentationReasonCode`** (`src/delivery/domain/run-audit/index.ts`): deliberate literal-union storage mirrors of editorial's presentation types so persisted run records do not drift when editorial refines its types.

## App / Rendering

- **View IR**: channel-independent structured document (`src/app/render/view.ts`) built by `src/app/render/layouts/` before Markdown (`app/render/markdown.ts`) or Automation Presentation (`app/render/automation.ts`) projection. Because Rivus passes only reply text to the presentation hook, `src/app/render/view-decode.ts` decodes canonical Markdown back into a View IR first. `--json` serializes product documents directly without the IR.
- **Product**: one of the five assembled outputs (`subscriptions`, `frontier`, `news`, `daily-ai`, `research`) registered in `src/app/products/index.ts` and iterated by hosts (CLI, Rivus).
- **Automation presentation**: Rivus-facing projection of the View IR (`src/app/render/automation.ts`) turned into channel cards by Rivus's Renderer (not Feishu CardKit JSON).
