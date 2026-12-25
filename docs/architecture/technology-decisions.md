# Technology Decisions

Status: current
Scope: what the repository uses, why, and when to revisit.

## Runtime & Toolchain

| Decision | Choice | Rationale |
| --- | --- | --- |
| Language | TypeScript, `strict`, ES2022, NodeNext ESM | Local CLI + portable skills + Rivus exports; ESM keeps `import.meta.url` asset resolution straightforward. |
| Node version | Dev/CI `^26.13.1` (`.node-version` `26`, `devEngines.runtime`); packaged runtime `^24.11.0 \|\| ^26.13.1` | Supports Node 24 LTS and Node 26 runtimes; native `fetch`, `AbortSignal.timeout`, and `URL` are baseline. |
| Package manager | pnpm 11.7 (`packageManager`) | Single-package workspace with frozen lockfile and content-addressed installs. |
| Build | `tsc` (`tsconfig.json` for `noEmit` check + `tsconfig.build.json` emitting declarations and excluding `src/**/*.test.ts`) | Ships plain `dist/` for CLI bin and `rss-summary/rivus-{plugin,schedules}` exports. |
| Toolchain | **Vite+** (`vp`) | Unified format/lint/typecheck/test (`vp check`, `vp test`, Oxlint, Oxfmt) extending `@perfectpan/lint-config`. |

## Libraries

| Library | Where | Why | Revisit when |
| --- | --- | --- | --- |
| `effect` (exact pin `4.0.0`) | `application/`, `infra/`, `integrations/`, `app/` | Structured concurrency, scoped resources, `Context.Service` ports, `Schedule` retry (`TestClock`-testable), and `effect/Schema`. Exact-pinned because Effect 4 is young; `scripts/check-package.mjs` verifies the installed package resolves to the pinned copy. | An Effect 4 release the code or `@rivus/agent` needs; re-pin deliberately and run golden tests. |
| `@effect/platform-node` (exact pin `4.0.0`) | `src/acquisition/infra/platform/node-file-system.ts`, `src/app/layers.ts` | Real `FileSystem` service for the source catalog repository without custom FS doubles. | — |
| `effect/Schema` | `src/integrations/*/dto.ts` and `infra/models/` | Single validation/decoding library: decode-then-map at external boundaries; strict schema guards persisted search budgets. | — |
| `fast-xml-parser` + `he` | `src/integrations/rss/` | Dependency-light RSS 2.0 / Atom XML parsing and HTML entity decoding. | — |
| `cheerio` | `src/integrations/{github,web-page,article-http}/` | Server-side HTML extraction for GitHub Home, verified official listing pages, and HTTP article reading. | A source requires JS rendering or loses semantic markup. |
| `playwright` | `src/integrations/shared/browser.ts` only | GitHub Home login/rendered fallback and isolated browser-first article research. Confined to one file by `scripts/architecture/boundaries.ts`; browser automation is `v8 ignore`d and exercised via manual/smoke runs. | A different browser runtime replaces it. |
| `tsx` | dev only | Runs TS entrypoints directly (`pnpm digest`, `pnpm feeds`). | — |

No general utility library (`lodash-es`, etc.) is installed; domain/kernel use built-ins and outer layers use `effect` utilities.

## Architecture Organization

Chosen: **modular DDD** (`src/kernel`, four business modules `acquisition` / `reading` / `editorial` / `delivery`, per-service anti-corruption layers in `src/integrations/`, and `src/app/`). Layering, Effect boundaries, and dependency enforcement live in [`architecture.md`](architecture.md) and `scripts/architecture/boundaries.ts`.

Deliberate departures from `PerfectPan/agent-kit`:

| Difference | Reason |
| --- | --- |
| Per-service `src/integrations/<service>/` instead of per-concept `domain/*/adapters/` | Keeps transport, DTO decoding, field-semantics mapping, and port `Layer` for one external service together instead of splitting them across domain and infra. |
| `effect/Schema` instead of Zod | One schema vocabulary shared with the rest of Effect. |
| Single package instead of a monorepo | One deployment unit and one Rivus export surface (`rivus-plugin` and `rivus-schedules`). |

Rejected alternatives:

| Alternative | Why rejected | Revisit when |
| --- | --- | --- |
| Top-level technical layers (`domain/`, `application/`, `infrastructure/`, `presentation/`) | Each product grows its own copy of shared concepts (item model, seen ledger, time windows). | Never; modules give each concept one owner. |
| Product-slice modules (`subscriptions/`, `frontier/`, `news/`) | Products share one kernel and Rivus profile; slicing duplicates kernel logic or adds indirection. | A product gains an independent deployment lifecycle. |
| Pure pipeline/filter folders | RSS and verified page adapters share one policy after normalization. | A source type gains distinct ranking or state rules. |
| Event sourcing / CQRS / database | Append-only JSON run audits and single-user JSON state files (with file locking on the search budget) are sufficient. | Persistence gains multi-writer or lifecycle requirements. |

## Verification & Quality Gates

- **Layout & golden lock**: sibling unit tests (`<name>.test.ts` next to `<name>.ts`, enforced by `scripts/check-test-layout.mjs`), end-to-end golden snapshots under `tests/golden/`, and shared adapter suites under `tests/support/` (e.g., `search-provider-suite.ts`).
- **Static & package gates**: `pnpm verify` chains `test:layout`, `vp check` (Oxfmt/Oxlint/typecheck), `jscpd` (`duplicates`), `knip`, `knip:production`, `vp test run`, `tsc` build, and `scripts/check-package.mjs` (verifying tarball contents, pinned `effect`, and Rivus plugin conformance). Import direction is enforced by `tests/repo/architecture.test.ts`, not lint rules.
- **Coverage**: `ci.yml` runs `Verify` and `Coverage` (`pnpm test:layout && pnpm test:coverage`, thresholds in `vite.config.ts`); see [`CONTRIBUTING.md`](../../CONTRIBUTING.md#ci-execution-policy).

## Known Trade-Offs

- **Agent-owned editorial judgment**: Daily AI (`collect` → `render`), subscriptions (`collect` → `select` → `render`), and news (`collect` → `render`) keep selection and prose generation in the Agent while code enforces schemas, lengths, categories, and known evidence references.
- **Isolated browser automation**: Playwright is confined to `src/integrations/shared/browser.ts`; article research uses an isolated context with no storage state and falls back to bounded HTTP extraction.
- **Type-only upstream access in `editorial`**: `editorial` imports `acquisition`/`reading` types only; runtime identity helpers are injected from `app` so `editorial` remains pure.
