# Architecture

`rss-summary` is a local TypeScript CLI, portable skills, and Rivus integration (`rss-summary/rivus-schedules` for native v2 schedules and `rss-summary/rivus-plugin` for legacy plugin hosts). Scheduling belongs to cron, launchd, systemd, Codex automation, or Rivus; there is no built-in daemon.

## Module Layout & Boundaries

```text
src/
  kernel/         pure TS shared Result, time windows, text helpers
  acquisition/    source-neutral Item, source catalog, SearchBudget, collection/search use cases
  reading/        technical module (lib/ + infra/): Document, URL safety policy, read-original & reader ports
  editorial/      policy module (domain/ + lib/decode.ts; no application/ or infra/): identity,
                  scoring, presentation depth, paper quota, news funnel, Daily AI rules,
                  evidence validation, reasoned decisions
  delivery/       technical module (lib/ + infra/): delivered/researched ledger, Daily AI receipts,
                  notifier, run/diagnostics storage
  integrations/   one ACL per external service (rss, web-page, github, doubao, grok, glm, deepseek,
                  article-http, browser, video, codex-resets, did-codex-reset) + shared/ (HTTP
                  plumbing, sole Playwright lifecycle, JSON helpers, shared activity-card projection)
  app/            product flows (subscriptions, frontier, news, daily-ai, research with shared
                  src/app/products/*/phases.ts helpers), Rivus exports, CLI, View IR & rendering,
                  env config, layer wiring (layers.ts)
infra/
  architecture/   boundaries.ts (manifest), check.ts (vocabulary/test-isolation/cycle checks), cycles.ts
```

Business (`acquisition`) and policy (`editorial`) modules organize `domain/<concept>/` into building-block subdirectories (`value-objects/`, `services/`, `errors/`, `factories/`, `adapters/` — `adapters/` isolates pure `effect/Schema` boundary decoders allowing `Schema`, `SchemaIssue`, `Result` only; no IO or globals), reserving `aggregates/`, `entities/`, and `events/` strictly for `acquisition/domain/budget/`. Internal `domain/<concept>/index.ts` barrels are forbidden (`forbidInternalIndex: true`); intra-context imports target concrete files and cross-context imports go through `src/<context>/index.ts`. `acquisition/application/` keeps `ports.ts`, optional `errors.ts`, `use-cases/`, and `services/`; `acquisition/infra/` keeps `repository/`, `models/`, `factories/`, and `notifier/`. `editorial/lib/` is restricted to `decode.ts`. Technical modules (`reading`, `delivery`) stay flat as `lib/` (pure types, predicates, and `effect/Schema` decoders) + `infra/` (`Context.Service` ports, Effect operations, file stores, notifier, and live layers). Single-capability integrations stay flat (`client.ts`, `dto.ts`, `mapper.ts`, port layer; `rss/client.ts` and `web-page/client.ts` own their feed layers directly); multi-capability services sharing one transport split into capability subdirs (`search/`, `reader/`). See [`CONTEXT.md`](../../CONTEXT.md).

| Module           | Owns                                                                                          | Never does                                |
| ---------------- | --------------------------------------------------------------------------------------------- | ----------------------------------------- |
| **kernel**       | `Result`, time windows, text helpers                                                          | import any module                         |
| **acquisition**  | `Item`, source catalog, `SearchBudget`, collection/search ports & use cases                   | editorial judgments                       |
| **reading**      | `Document`, URL safety, `read-original` & reader ports                                        | credibility or window judgments           |
| **editorial**    | identity/dedup, scoring, presentation depth, quotas, news/Daily AI/evidence validation        | any IO or state                           |
| **delivery**     | seen/researched ledger, receipts, notifier, run/diagnostics storage                           | content judgments                         |
| **integrations** | per-service ACL: transport, DTO decoding, mapping, port layers                                | business rules or sibling-service imports |
| **app**          | cross-module orchestration (`products/`), Rivus/CLI hosts, rendering, env config, `layers.ts` | module business rules                     |

Modules never call each other's use cases, and products under `src/app/products/` never import each other (shared composition lives in `products/shared/`, including `candidates.ts` and `phases.ts`; `frontier/cli.ts` calls the shared industry flow directly). Daily AI composes `collectXAccountPosts` (acquisition) with `buildIndustryDocument` (`app/products/shared/industry.ts`).

## Dependency Rules & Effect Usage

Authoritative rules live in `infra/architecture/boundaries.ts` (four context kinds: `business`, `policy`, `technical`, `extension`), enforced with zero violations by `tests/repo/architecture.test.ts` alongside `@perfectpan/lint-config/boundaries` (including declarative `LayerLayout` and `forbidInternalIndex` via `boundary-layout/path`), `infra/architecture/check.ts`, `infra/architecture/cycles.ts`, and `checkUnknownData` from `@perfectpan/lint-config/unknown-data` (sibling `*.test.ts` may use `node:*`, Effect, and substitute layers, but cross-module imports still go through `index.ts`).

| Scope                                | May import                                                                                    | Never                                                                                                                                                                          |
| ------------------------------------ | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `kernel`                             | nothing                                                                                       | any module                                                                                                                                                                     |
| `acquisition`, `reading`, `delivery` | `kernel`                                                                                      | other modules, `src/integrations/`                                                                                                                                             |
| `editorial`                          | `kernel`; `acquisition` & `reading` (`import type` only)                                      | runtime module imports, `src/integrations/`                                                                                                                                    |
| `app`                                | all modules (via `index.ts` only), `src/integrations/`                                        | module internals                                                                                                                                                               |
| `domain/<concept>/`                  | sibling concept files (no barrel `index.ts`), `kernel`, upstream module types                 | Effect/external packages, `node:*`, IO, implicit clock (`Date.now()`/`new Date()`), source vocabulary (`github`, `rss`, `doubao`, `grok`, `glm`, `deepseek`, `arxiv`, `x.com`) |
| `domain/*/adapters/`, `lib/`         | `domain` (for `adapters`), `lib`, `kernel`, `effect` (`Schema`, `SchemaIssue`, `Result` only) | IO, `node:*`, implicit clock, other Effect APIs, source vocabulary                                                                                                             |
| `application/`                       | own domain/adapters, `kernel`, Effect                                                         | own infra, own lib, `src/integrations/`, `node:*`, `process.env`, `console`                                                                                                    |
| `infra/` (business)                  | own domain/adapters/application/infra, `kernel`, Effect, `node:*`, allow-listed packages      | own lib, `src/integrations/`, other modules' internals                                                                                                                         |
| `infra/` (technical)                 | own lib/infra, `kernel`, Effect, `node:*`, allow-listed packages                              | `src/integrations/`, other modules' internals                                                                                                                                  |
| `integrations/<service>/`            | module `index.ts`, `kernel`, Effect, `node:*`, allow-listed parsers, `integrations/shared/`   | another service, `app`, module internals, `Effect.run*`                                                                                                                        |
| `integrations/shared/`               | module `index.ts`, `kernel`, Effect, `node:*` (`playwright` only in `browser.ts`)             | any concrete service                                                                                                                                                           |

Source vocabulary is banned across all business, policy, and technical module layers except a narrow documented allowlist in `infra/architecture/boundaries.ts` for locked external surfaces (run-audit kinds, receipts, budget keys, persisted literals, reader method names, Daily AI provenance/paper-host rules).

- **`domain/`**: pure TypeScript; failures return kernel `Result` (or `_tag`-bearing `Error` subclasses for fixed validation messages). DTO decoding with `effect/Schema` lives in `domain/*/adapters/`, `lib/`, `integrations/`, and `infra/models/`; `checkUnknownData` and the `structural-guard` syntax rule block ad-hoc `typeof === "object"` / record-guard helpers.
- **`application/` & `infra/`**: use cases return `Effect`; ports are `Context.Service` keyed `rss-summary/<module>/<Port>/v1` implemented as `<Variant><Port>Live` layers. Acquisition HTTP runs over Effect `HttpClient` wrapping injected `fetch` (`integrations/shared/http.ts`); source catalog uses `src/acquisition/infra/repository/source-catalog-file.ts` backed by `@effect/platform-node` `FileSystem`; other state files use `node:fs` inside Effect (`acquireUseRelease` lock + `uninterruptible` writes); Playwright sessions use `acquireRelease` in `integrations/shared/browser.ts`; Grok CLI uses `node:child_process` `execFile` directly and concurrent news queries use `settleSearches` for per-query failure isolation (trade-off rationale in [`technology-decisions.md`](technology-decisions.md)).
- **`app/`**: sole Effect runner — `Effect.run*` is permitted only in `src/app/runtime.ts` (tests excepted): `runPromiseExit` for CLI commands, `ManagedRuntime` over `AppLive` for Rivus executions.

## Product Boundaries & End-to-End Flow

The user's relationship to a source determines the product (GitHub Home is personalized subscriptions; public GitHub Repository Search and Hacker News discovery are intentionally absent):

| Product               | Sources                                                             | State                                                       |
| --------------------- | ------------------------------------------------------------------- | ----------------------------------------------------------- |
| **My subscriptions**  | GitHub Home + `feeds.json` personal blogs                           | `.state/feed-state.json`                                    |
| **Industry frontier** | curated official RSS/Atom + verified pages in `industry-feeds.json` | `.state/industry-state.json`                                |
| **Noon/evening news** | rotating event-intent queries in `news-topics.json`                 | operational search budget + raw cache                       |
| **Daily AI Digest**   | X accounts, Hub models and non-paper `industry-feeds.json` sources  | delivery receipt + local diagnostics + shared search budget |

```mermaid
flowchart LR
  Personal["GitHub Home + personal feeds"] --> Collect["collect with per-source status"]
  Official["official RSS/Atom + verified pages"] --> Collect
  X["X accounts via Grok"] --> Collect
  Models["Hugging Face model catalog"] --> Collect
  Collect --> Window["calendar window"]
  Window --> Rank["rank + explain"]
  Rank --> State["only-new / research state"]
  State --> Depth["link / semantic summary / research"]
  Depth --> Edit["grounded editorial pass"]
  Edit --> View["View IR"]
  View --> Render["Markdown / JSON / Automation presentation"]
  Render --> Delivery["stdout / webhook / Rivus"]
  Delivery --> Audit["run artifact / Rivus trace + ledger"]
```

Every Markdown product builds a **View IR** (`src/app/render/view.ts`) via `app/render/layouts/`, projected to canonical Markdown (`app/render/markdown.ts`) or Automation Presentation (`app/render/automation.ts`; Rivus replies decode back via `app/render/view-decode.ts` first). `--json` serializes product documents directly without the IR.

Output depth (`src/editorial/domain/subscription/services/presentation.ts`) is separate from ranking:

- `link`: ordinary update rendered as one sentence plus link.
- `summary`: RSS articles and PRs always expand; other candidates expand only on explicit interest match or content-level importance marker (major/GA/breaking/deprecation/security) — never on score, release label, or repeated mentions alone.
- `research`: papers stay hidden from direct Markdown until verified by the research workflow.

Subscriptions and frontier share `src/app/render/layouts/candidate.ts`. `selectCandidatePresentationSections` keeps every selected category and caps compact links at 20, expanded summaries at 20 (subscriptions) or 8 (frontier default). `collect` exposes only the candidates that can fit the rendered sections.

## Product Workflows

### Subscriptions (`digest` / `morning-feed-digest`)

1. Load GitHub Home (`.state/github-home-storage.json`, `conduit` first with rendered-browser fallback; `events` REST fallback) and `feeds.json`, fetching each source independently.
2. Apply calendar day or rolling window; enrich GitHub candidates with followed users, repo metadata, and bounded PR details. Repository discoveries aggregate by repository; pull requests and publications keep separate candidate identities shared across grouping, delivery audit, and editorial references.
3. Rank candidates, cap the paper queue, filter delivered event IDs under `--only-new` (research cache never suppresses new subscription events), and assign presentation depth.
4. CLI renders deterministically from source excerpts, delivers, updates seen state only when `--only-new` and non-`--dry-run` succeed (before writing the run audit), and writes the run audit for both live and `--dry-run` runs. Scheduled Rivus runs execute the three-phase `collect` → `select` → `research-article` → `render` protocol (see [Rivus Agent Plugin](../development/rivus-plugin.md)); frontier, news, and Daily AI do not pass through this editor.

### Industry Frontier (`industry` / `daily-industry-brief`)

Collection excludes GitHub Home and personal RSS feeds (the shared env loader `loadEnvConfig` still parses `feeds.json` / `RSS_FEEDS_FILE` if present). Loads `industry-feeds.json` (or `INDUSTRY_SOURCES`), fetches official RSS/Atom and verified pages independently, applies window + ranking, requires paper abstracts to match configured interests capped by `FEED_MAX_PAPERS` (see [configuration.md](../reference/configuration.md)), filters delivered and researched identities via `.state/industry-state.json` under `--only-new`, and withholds unresearched papers from Markdown.

### Daily AI Digest (`daily-ai-digest`)

Independent from `morning-feed-digest`, covering `[occurrence - 24h, occurrence)` without broad news search. It combines three sources. Collection fails when none produces usable evidence. Configuration and programming errors still propagate.

- **Subscribed X accounts**: `DAILY_AI_X_HANDLES` (default list in [configuration.md](../reference/configuration.md)) collected via account-scoped Grok search with author attribution (`@handle 称`), "Grok 整理" provenance, and `unverified` tier (no repetitive `未独立核验` suffix; current posts about old events are not new announcements); shares the news search budget/cache (see [News search budget](../reference/news-search-budget.md)).
- **Official first-party sources** use `industry-feeds.json`, including main-branch commits from `openai/math`. Collection excludes arXiv and sources tagged `Papers` or `Academic`.
- **Model discovery** makes one public [Hub models API](https://huggingface.co/docs/huggingface_hub/en/package_reference/hf_api#huggingface_hub.HfApi.list_models) request for the top 200 repositories by trending score. The list can miss new or less popular models and pre-release pages. Each public, enabled repository contributes at most one `aggregator` item. Use the creation time if it is in the window, otherwise use an in-window modification and identify it as an update. These timestamps describe repository activity. Claims about launch dates, open weights or licensing need separate evidence. A gated repository carries an access warning. Only structured metadata enters the draft.

Evidence normalizes exact UTC-midnight RSS/Atom stamps to `12:00:00Z` (matching web-page date-only handling under the `+08:00` 09:10 window) and merges exact URL/title duplicates. In Rivus `collect` → `render`, the Agent selects, translates/summarizes, and assigns one of seven categories (`概览/要闻`, `额度重置`, `模型发布`, `开发生态`, `产品应用`, `行业动态`, `技术与洞察`) without a fixed item count (omitting version-only releases; prioritizing `@thsottiaux` reset updates while skipping unrelated chit-chat; single-line headline style targeting 20–35 chars within the 90-char limit; an explicit empty array is valid). `render` validates `{category, headline, refs, reason?}` (`reason` max 240 chars, diagnostics-only) per item so a bad entry never discards valid siblings; a nonempty or malformed draft with no valid item returns `DAILY_AI_DRAFT_VALIDATION_FAILED` for bounded retry against the executor's in-memory snapshot (no title fallback or code-side keyword inference; snapshot eviction, restart, or re-rendering after success re-collects). Each event renders one primary inline source badge (`official` > `authoritative` > `aggregator` > `unverified`, then valid URL, then `refs` order) while keeping all cited `refs` in audit and idempotent delivery receipts (committed only after successful delivery).

### Research (`research-article` & `$feed-research-digest`)

CLI `--json --only-new --dry-run` emits candidates for `$feed-research-digest`; Rivus `research-article` fetches selected public URLs through `read-original`, routing video URLs directly to the video reader (captions/audio/key frames; returns on failure without falling back) and applying the `browser → HTTP → optional GLM` fallback chain only to regular articles in `mode: "auto"`, enforcing URL safety and an 80-character body minimum.

### Noon / Evening News (`noon-news-brief` / `evening-news-brief`)

Uses structured event-intent queries (`news-topics.json`) rotating by local day and edition with query rewriting disabled; applies exact window, relevance, authority, topic quotas, and an 8-story cap. Ranking combines within-query position, authority, and freshness (multi-query URL hits earn only a bounded tie-break bonus).

`SearchProvider` is the sole search plugin port (`NEWS_SEARCH_MODE`: `grok` default, `doubao`, `hybrid`, `combined`), composed with `withBudget`, `withRetry`, `withFallback` (`NEWS_SEARCH_FALLBACK=deepseek`), and `mergeSearches` (`NEWS_SEARCH_SUPPLEMENT=deepseek`, auto-enabled in Grok mode when `DEEPSEEK_API_KEY` is non-empty, `NEWS_SEARCH_SUPPLEMENT` is unset, and `NEWS_SEARCH_FALLBACK` is unset or empty; see [News search budget](../reference/news-search-budget.md)). In Rivus, `collect` returns up to 24 ranked `evidence` items plus `editorialContract`, and `render` validates the Agent's Simplified Chinese draft (`NEWS_DRAFT_VALIDATION_FAILED`, or `itemCount: 0` suppressed by the Automation prompt via `RIVUS_AUTOMATION_SUPPRESSED: no news updates`); omitting `phase` preserves the legacy single-phase response with full per-query `audit`.

## State, Audit & Extension Points

CLI `digest` / `industry` runs write paired `.state/runs/YYYY-MM-DD/<subscriptions|frontier>-HHMMSS-<run-id>.{json,md}` artifacts (`FEED_RUN_LOG_DIR`; inspect via `rss-summary runs ...`) recording source health, stage counts, per-candidate decisions, and delivery status. State files round-trip byte-for-byte (`tests/golden/state-roundtrip.test.ts`; no database):

| File                                    | Owner       | Content                                                                                                                                   |
| --------------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `.state/feed-state.json`                | delivery    | subscription seen/researched ledger                                                                                                       |
| `.state/industry-state.json`            | delivery    | frontier delivery/research state                                                                                                          |
| `.state/codex-reset.json`               | delivery    | confirmed [Codex reset notifications](../development/rivus-plugin.md#codex-reset-watch) by post ID                                        |
| `.state/news-search.json`               | acquisition | primary news/X request budget + raw response cache                                                                                        |
| `.state/deepseek-search.json`           | acquisition | independent DeepSeek budget + raw cache (`DEEPSEEK_SEARCH_STATE_FILE`)                                                                    |
| `.state/runs/`                          | delivery    | append-only CLI run audits                                                                                                                |
| `.state/daily-ai/<sha256>-<phase>.json` | delivery    | Daily AI write-only diagnostics snapshots (not read on retries; retries use in-memory cache of up to 8 entries cleared on render success) |
| `.state/video-research/`                | reading     | transcripts, key frames, vision records                                                                                                   |

- **Tests**: sibling `<name>.test.ts` unit tests (`scripts/check-test-layout.mjs`) + `tests/{golden,fixtures,repo,support}/`.
- **Extension points**: personal feeds via `rss-summary feeds add`; frontier RSS/page sources in `industry-feeds.json` (pages require same-origin prefix, explicit dates, policy review, fixtures, live dry-run); scoring/depth in `src/editorial/domain/subscription/services/{scoring,presentation}.ts`; new external service under `src/integrations/<service>/` wired in `app/layers.ts`; new search provider via `SearchProvider`; new channel via View IR + `Notifier`; new host under `src/app/` iterating `products`.
- **Known constraints**: GitHub Home depends on conduit/DOM markup; Node 24+ requires `NODE_USE_ENV_PROXY=1` for `HTTP(S)_PROXY` with native `fetch`; RSS identity dedupe is deterministic, not semantic; zero dated links on a `page` source is audited as parser failure; generic webhooks cannot confirm downstream rendering.
