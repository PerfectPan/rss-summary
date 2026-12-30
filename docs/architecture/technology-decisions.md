# Technology Decisions

Status: current
Scope: what the repository uses, why, and when to revisit.

## Runtime & Toolchain

| Decision        | Choice                                                                                             | Rationale                                                                                                                                                                                                                                                          |
| --------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Language        | TypeScript, `strict`, ES2022, NodeNext ESM                                                         | Local CLI + portable skills + Rivus exports; ESM keeps `import.meta.url` asset resolution straightforward.                                                                                                                                                         |
| Node version    | Dev/CI `^26.13.1` (`.node-version` `26`, `devEngines.runtime`); runtime `^24.11.0 \|\| ^26.13.1`   | Supports Node 24 LTS and Node 26; native `fetch`, `AbortSignal.timeout`, and `URL` are baseline.                                                                                                                                                                   |
| Package manager | pnpm 11.7 (`packageManager`)                                                                       | Single-package workspace with frozen lockfile and content-addressed installs.                                                                                                                                                                                      |
| Build           | `tsc` (`tsconfig.json` `noEmit` + `tsconfig.build.json` declarations excluding `src/**/*.test.ts`) | Ships plain `dist/` for CLI bin and `rss-summary/rivus-{plugin,schedules}` exports.                                                                                                                                                                                |
| Toolchain       | **Vite+** (`vp`)                                                                                   | Unified format/lint/typecheck/test (Oxlint, Oxfmt, Vitest) extending `@perfectpan/lint-config`. Import direction is enforced by `tests/repo/architecture.test.ts`, not lint rules; CI gates are in [`CONTRIBUTING.md`](../../CONTRIBUTING.md#ci-execution-policy). |

## Libraries

| Library                                 | Where                                                                     | Why                                                                                                                                                                                                                                              | Revisit when                                                                                    |
| --------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| `effect` (`4.0.0` exact)                | `application/`, `infra/`, `integrations/`, `app/`                         | Structured concurrency, scoped resources, `Context.Service` ports, `Schedule` (`TestClock`-testable), `effect/Schema`. Exact-pinned because Effect 4 is young; `scripts/check-package.mjs` verifies the installed package resolves to this copy. | An Effect 4 release the code or `@rivus/agent` needs; re-pin deliberately and run golden tests. |
| `@effect/platform-node` (`4.0.0` exact) | `src/acquisition/infra/platform/node-file-system.ts`, `src/app/layers.ts` | Real `FileSystem` service for the source catalog without custom FS doubles.                                                                                                                                                                      | —                                                                                               |
| `effect/Schema`                         | `src/integrations/*/dto.ts`, `infra/models/`                              | Single validation/decoding library: decode-then-map at external edges; strict schema guards persisted budgets.                                                                                                                                   | —                                                                                               |
| `fast-xml-parser` + `he`                | `src/integrations/rss/`                                                   | Dependency-light RSS 2.0 / Atom parsing and HTML entity decoding.                                                                                                                                                                                | —                                                                                               |
| `cheerio`                               | `src/integrations/{github,web-page,article-http}/`                        | Server-side HTML extraction for GitHub Home, verified official listing pages, and HTTP article reading.                                                                                                                                          | A source requires JS rendering or loses semantic markup.                                        |
| `playwright`                            | `src/integrations/shared/browser.ts` only                                 | GitHub Home login/rendered fallback and isolated browser-first article research (no storage state; falls back to HTTP). Confined to one file by `boundaries.ts`; `v8 ignore`d and covered via manual/smoke paths.                                | A different browser runtime replaces it.                                                        |
| `tsx`                                   | dev only                                                                  | Runs TS entrypoints directly (`pnpm digest`, `pnpm feeds`).                                                                                                                                                                                      | —                                                                                               |

No general utility library (`lodash-es`, etc.) is installed; domain/kernel use built-ins and outer layers use `effect` utilities.

## Architecture Organization & Trade-Offs

Chosen: **modular DDD** (`src/kernel`, four business modules, `src/integrations/`, `src/app/`; see [`architecture.md`](architecture.md)).

Deliberate departures from `PerfectPan/agent-kit`:

| Difference                                                                            | Reason                                                                                                                          |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Per-service `src/integrations/<service>/` instead of per-concept `domain/*/adapters/` | Keeps transport, DTO decoding, mapping, and port `Layer` for one service together instead of splitting across domain and infra. |
| `effect/Schema` instead of Zod                                                        | One schema vocabulary shared with Effect.                                                                                       |
| Single package instead of a monorepo                                                  | One deployment unit and one Rivus export surface (`rivus-plugin`, `rivus-schedules`).                                           |

Rejected alternatives:

| Alternative                                                                                | Why rejected                                                                                            | Revisit when                                              |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Top-level technical layers (`domain/`, `application/`, `infrastructure/`, `presentation/`) | Each product grows duplicate copies of shared concepts (item model, ledger, time windows).              | Never; modules give each concept one owner.               |
| Product-slice modules (`subscriptions/`, `frontier/`, `news/`)                             | Products share one kernel and Rivus profile; slicing duplicates kernel logic or adds indirection.       | A product gains an independent deployment lifecycle.      |
| Pure pipeline/filter folders                                                               | RSS and verified page adapters share one policy after normalization.                                    | A source type gains distinct ranking or state rules.      |
| Event sourcing / CQRS / database                                                           | Append-only JSON audits and single-user JSON state files (file-locked on search budget) are sufficient. | Persistence gains multi-writer or lifecycle requirements. |

Other trade-offs:

- **Agent-owned editorial judgment**: Daily AI, subscriptions, and news keep selection and prose in the Agent while code validates schemas, lengths, categories, and known evidence refs.
- **Type-only upstream access in `editorial`**: `editorial` imports `acquisition`/`reading` types only; runtime identity helpers are injected from `app` so `editorial` stays pure.
- **Concurrent search failure isolation**: `settleSearches` (`src/acquisition/application/use-cases/search.ts`) wraps each request in `Effect.result` inside pull-index workers so a failing query never short-circuits or cancels a sibling request that already reserved the last budget slot.
- **Grok CLI via `execFile`**: `src/integrations/grok/cli.ts` uses `node:child_process` `execFile` directly to preserve exact `SIGKILL` termination, `maxBuffer` limits, streaming call-cap kills, and temp-directory cleanup timing.
