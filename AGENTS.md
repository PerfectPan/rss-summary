# Agent Guidelines

This repository is a local TypeScript CLI, portable Codex skills, and a Rivus plugin — not a hosted service. Treat every change as user-reviewable.

## Working Rules

- Do not push directly to `main`. Work on a short descriptive branch and open a pull request.
- Keep changes scoped to the request and nearby code; prefer existing project patterns over new abstractions.
- Never commit `.env`, `.state/`, `dist/`, local logs, tokens, temporary workspaces, or machine-specific paths; never add private tokens, internal hostnames, private repo names, or personal filesystem paths.
- Run `pnpm verify` before claiming a change is ready (scripts defined in `package.json`; prefer `pnpm exec vp …` for lint/fmt/test). If any gate is skipped, state the concrete blocker.
- Update tests and current-state docs in the same PR when behavior, configuration, commands, APIs, or architecture change.
- Update `feeds.json` via `rss-summary feeds ...` when possible and include intentional feed changes in the PR.
- Prefer the linked `rss-summary` bin in docs and workflows (`pnpm exec rss-summary ...` only as a repo-root fallback).
- Do not rewrite or discard user changes unless explicitly requested.

## Verification

```bash
git config --local core.hooksPath .githooks # only when no global core.hooksPath is already set
gh repo-checks repository                  # repository hygiene gate
gh repo-checks pr-title "type(scope): summary"
gh repo-checks pr-body pr-body.md
pnpm verify                                # full local gate (test:layout, check, duplicates, knip, knip:production, test:coverage, build, package:check, hygiene)
pnpm test:coverage                         # coverage gate
```

## Architecture Boundaries

Source tree: `src/kernel`, one business module (`acquisition`), one policy module (`editorial`), two technical modules (`reading`, `delivery`), `src/integrations`, and `src/app`. Authoritative rules live in `infra/architecture/boundaries.ts` (four context kinds: `business`, `policy`, `technical`, `extension`), enforced with zero violations by `tests/repo/architecture.test.ts` with `@perfectpan/lint-config/boundaries` (including declarative `LayerLayout` and `forbidInternalIndex` via `boundary-layout/path`), `infra/architecture/check.ts`, `infra/architecture/cycles.ts`, and `checkUnknownData` from `@perfectpan/lint-config/unknown-data`; terminology in `CONTEXT.md`; flows in `docs/architecture/architecture.md`.

- **Business (`acquisition`) & Policy (`editorial`) `<module>/domain/<concept>/`**: pure TypeScript rules (no IO, no Effect, no `node:*`, no implicit clock — pass time and randomness as arguments). Organize files inside building-block subdirectories (`value-objects/`, `services/`, `errors/`, `factories/`, `adapters/` — `adapters/` holds pure `effect/Schema` decoders allowing `Schema`, `SchemaIssue`, `Result` only; `aggregates/`, `entities/`, and `events/` are allowed only under `acquisition/domain/budget/`). Do NOT create internal `domain/<concept>/index.ts` barrels; import concrete files directly within a context and cross contexts through `src/<context>/index.ts`.
- **Business `acquisition/application/`**: use cases in `use-cases/` returning `Effect`, collaborator `Context.Service` ports in `ports.ts`, and `services/`. Only `ports.ts` (and `errors.ts` when present) may sit at the root. Ports are the module's only extension surface for external services.
- **Business `acquisition/infra/`**: module-local infrastructure only (`repository/`, `models/`, `factories/`, `notifier/`) implementing ports as `<Variant><Port>Live` layers. No loose files at the `infra/` root.
- **Policy module (`editorial`)**: `domain/` + `domain/*/adapters/` + `lib/` (`decode.ts` only) — zero IO, no `application/` or `infra/` layers.
- **Technical modules (`reading`, `delivery`)**: `lib/` (pure types, predicates, and `effect/Schema` decoders) + `infra/` (`Context.Service` ports, Effect operations, file repositories, and live layers), without `domain/` or `application/` layers.
- **`src/integrations/<service>/`**: one anti-corruption layer per external service (`client.ts`, `dto.ts`, `mapper.ts`, port `Layer`; split into capability subdirs like `search/` + `reader/` when sharing one transport). May import module `index.ts` facades, `kernel`, Effect, allow-listed packages, and `src/integrations/shared/` — never another service or `app`.
- **`src/integrations/shared/`**: multi-service plumbing only (injected-`fetch` HTTP, the sole Playwright lifecycle module `browser.ts`, JSON record/Schema helpers, shared activity-card projection). Never imports a concrete service.
- **`src/app/`**: cross-module orchestration (`products/`), layer composition (`layers.ts`), CLI/Rivus entry points, rendering, and env parsing. Reaches module contexts only through their `index.ts`; only `app` may import `src/integrations/`.
- **Cross-module & product isolation**: between module contexts, only `editorial` may depend on `acquisition` and `reading` (`import type` only). Under `src/app/products/`, products never import each other; shared composition stays product-agnostic in `products/shared/`.
- **Effect runtime**: `Effect.run*` may appear only in `src/app/runtime.ts` (tests excepted).
- **Tests**: unit tests live beside their source (`<name>.test.ts` next to `<name>.ts`, enforced by `scripts/check-test-layout.mjs`). Golden snapshots, fixtures, repo harness tests, and shared suites live in `tests/{golden,fixtures,repo,support}/`. Never edit a golden snapshot just to make a change pass; change `boundaries.ts` deliberately rather than weakening `architecture.test.ts`.
- **Lint/format/tsconfig**: extend `@perfectpan/lint-config` (`PerfectPan/lint-config`). Never relax shared lint/fmt rules in `vite.config.ts` or add standalone oxlint/oxfmt config files (`tests/repo/vite-config-policy.test.ts`).

## Workflow, Git & PR Evidence

- Follow the Change Design Gate in `CONTRIBUTING.md` before non-trivial work (`docs/specs/` for active behavior, `docs/plans/` for technical plans; migrate lasting constraints to `docs/{architecture,development,reference}/`).
- Before pushing: inspect `git status --short --branch`, confirm no secrets/build artifacts/machine paths are staged, run the publish safety scan below, and pass the verification commands above (install `PerfectPan/gh-repo-checks` per `CONTRIBUTING.md#runtime--setup` so `.githooks/pre-commit` runs repository checks; `.githooks/pre-push` blocks pushes to `main`). After pushing (when authorized), verify the remote head.
- Commit with concise English Conventional Commits. AI-assisted commits end with the producing agent's trailer (e.g., `Generated with <Tool>` + `Co-Authored-By: ...`). Put attribution trailers in commits, never in the PR description.
- Open or update a PR with an English `type(scope): summary` title and a body containing **Summary** (what changed and why), **Validation** (exact commands/results and skipped gates with reasons), and **Risks** (if any); attach/link evidence when claims depend on logs or artifacts, and refresh after substantial revisions.

## Publish Safety Check

```bash
rg --hidden --no-ignore -n "private-token|secret|internal-domain.example|HOME_PATH_PLACEHOLDER" . \
  --glob '!.git/**' \
  --glob '!.omx/**' \
  --glob '!AGENTS.md' \
  --glob '!CONTRIBUTING.md' \
  --glob '!SECURITY.md'
```
