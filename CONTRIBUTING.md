# Contributing to rss-summary

## Development Setup

```bash
./scripts/install-git-hooks.sh      # install local Git hooks
pnpm install                        # install dependencies
pnpm exec rss-summary --help        # run CLI locally (linked bin preferred)
pnpm exec rss-summary feeds list
```

Development and CI use Node.js `^26.13.1` (`>=26.13.1 <27`) and pnpm 11.7.0 (`packageManager`). The packaged CLI and Rivus plugin support Node 24.11+ and Node 26.13.1+ (Node 24 types preserve that compatibility baseline). `.node-version` selects major 26; `devEngines.runtime` rejects unsupported development installs; CI resolves the latest matching release with `check-latest: true`.

## Contribution Flow

1. Open an issue for ambiguous work and select design artifacts using the [Change Design Gate](#change-design-gate) before substantial changes.
2. Create a focused branch with a short descriptive name and ensure local Git hooks are installed (`./scripts/install-git-hooks.sh`).
3. Implement within existing module boundaries (`AGENTS.md#architecture-boundaries`), add or update tests, and update affected docs (`README.md`, `docs/`, `AGENTS.md`, `CONTRIBUTING.md`) in the same PR.
4. Run repository checks, title/body checks, and `pnpm verify`.
5. Open a pull request with a conventional title, Summary, Validation (including any skipped gates), and Risks. Keep the description updated after review revisions, rebases, or reruns.

Small typo corrections, narrow documentation fixes, and repository metadata updates do not need a separate Spec and Plan.

## Required Checks

```bash
gh repo-checks repository
gh repo-checks pr-title "docs: update project template"
gh repo-checks pr-body pr-body.md

pnpm verify            # test:layout + vp check + duplicates + knip + knip:production + test + build + package:check
pnpm test:coverage     # v8 coverage thresholds from vite.config.ts
```

Focused scripts (`pnpm fmt`, `pnpm lint`, `pnpm duplicates`, `pnpm duplicates:audit`, `pnpm knip`, `pnpm knip:production`, `pnpm build`, `pnpm package:check`) are defined in `package.json`.

`pnpm verify` must pass before claiming a change is ready. Never edit a golden snapshot under `tests/golden/` just to make a change pass; regenerate it deliberately and explain why in the PR.

## CI Execution Policy

- `.github/workflows/ci.yml` runs on PRs to `main` and pushes to `main`: **Verify** (`pnpm verify`) and **Coverage** (`pnpm test:layout && pnpm test:coverage`).
- `.github/workflows/review.yml` runs repository hygiene, conventional PR title, and PR description checks on PRs (including Drafts) and pushes to `main`. Bot authors are exempt only from the description check.
- A skipped or stale job is not evidence that a change is safe; confirm jobs executed and passed for the current head before merging.

## Change Design Gate

Use the smallest set of artifacts that makes behavior and implementation reviewable:

| Change type                                 | Required artifact                                                       |
| ------------------------------------------- | ----------------------------------------------------------------------- |
| Product behavior                            | One behavioral Spec (`docs/specs/`) + one detailed Plan (`docs/plans/`) |
| Technical refactor without behavior change  | Detailed Plan with compatibility and acceptance conditions              |
| Narrow maintenance, tests, or documentation | Requirement and PR checklist; separate Plan only when useful            |

## SDD Workflow And Document Lifecycle

- **Specs** (`docs/specs/`, start from [`0000-template.md`](docs/specs/0000-template.md)) define observable interactions, scope, failure behavior, and Given/When/Then acceptance scenarios linked to tests — never components or execution order.
- **Plans** (`docs/plans/`, start from [`0000-template.md`](docs/plans/0000-template.md)) record technical decisions and an ordered execution plan (preconditions, tasks, tests, exit conditions, validation ledger, rollback). Keep a plan `blocked` while a material decision is unresolved, and mark unknown owners/dates/interfaces `"unconfirmed"`.
- **Retirement**: review before implementing; when complete, migrate lasting behavior, invariants, and limits into current-state docs (`docs/{architecture,development,reference}/`) and tests, then delete the finished Spec/Plan in the delivery PR (git history keeps the record; do not create a second archive). Historical RFCs kept as delivered records stay under `docs/plans/`.

## Architecture & Code Style

Module layout, layer boundaries, and shared lint/tsconfig policy are authoritative in [`AGENTS.md`](AGENTS.md#architecture-boundaries) and enforced by `scripts/architecture/boundaries.ts` (`tests/repo/architecture.test.ts`). Data flow and audit surfaces live in [`docs/architecture/architecture.md`](docs/architecture/architecture.md).

- Extend shared configs from `PerfectPan/lint-config` rather than copying or relaxing them.
- Split files when responsibilities mix, a boundary becomes reusable, or independent testing/review benefits — not to satisfy a mechanical one-export rule.

## Documentation Standards

- `README.md`: orientation, quick start, and current user-facing behavior.
- `CONTRIBUTING.md`: contribution workflow, review expectations, and repository policy.
- `AGENTS.md`: AI-agent instructions and architecture boundaries.
- `docs/specs/` & `docs/plans/`: active Specs and Plans.
- `docs/{architecture,development,reference}/`: durable current-state knowledge (see [`docs/README.md`](docs/README.md)).

Keep examples runnable when possible; otherwise label them as illustrative and explain the validation gap. `rss-summary` is a private, locally installed CLI with no npm release or changelog flow; record user-facing changes in `README.md` and `docs/` in the same PR.

## Pull Request Expectations

- **Title**: English `type(scope): summary` (including bot dependency PRs), verified via `gh repo-checks pr-title`.
- **Body**: Summary (what changed and why), Validation (exact commands/results, skipped gates with reasons), and Risks when any exist; verified via `gh repo-checks pr-body` (bot PRs are exempt from the body check only).
- Attach or link evidence when a claim depends on logs, screenshots, package output, or generated artifacts.

## Repository Checks, Hooks & Setup

- **Shared checks** (`PerfectPan/gh-repo-checks`): configured in [`.github/repo-checks.conf`](.github/repo-checks.conf) (currently requiring issue templates, `review.yml`, and `.githooks/pre-commit`). Run via `gh repo-checks repository`.
- **Pre-commit hook** (`.githooks/pre-commit`): runs `git diff --cached --check` and `gh repo-checks repository --staged` when installed (`./scripts/install-git-hooks.sh`).
- **Branch protection**: configure on new repos with `gh repo-checks protect --apply` (admin account), requiring `repository checks`, `conventional PR title`, `PR description`, **Verify**, and **Coverage**.

## License & Security

- Licensed under GPL-3.0 ([`LICENSE`](LICENSE)). Contributions are licensed under the repository license.
- Do not report vulnerabilities containing secrets, exploit details, private infrastructure, or user data in public issues; see [`SECURITY.md`](SECURITY.md).
