# Contributing to rss-summary

## Runtime & Setup

Development and CI use Node.js `^26.13.1` (`>=26.13.1 <27`, `.node-version` `26`, `devEngines.runtime`) and pnpm 12.31.0 (`packageManager`). The packaged CLI and Rivus plugin support only Node `^24.11.0 || ^26.13.1` (Node 24.11+ `<25` or Node 26.13.1+ `<27`; Node 24 types preserve that baseline).

Contributor setup (no global link or GitHub Home login required):

```bash
pnpm install --frozen-lockfile
gh extension install PerfectPan/gh-repo-checks   # required so .githooks/pre-commit runs repo checks
# If no global core.hooksPath is already configured, enable repository hooks:
# git config --local core.hooksPath .githooks
pnpm verify
```

Do not override an existing global `core.hooksPath`; instead run `.githooks/pre-commit` and `.githooks/pre-push` alongside or chain them from your global hooks directory.

Run CLI help locally without linking via `pnpm exec rss-summary --help`; full CLI / GitHub Home login usage lives in [`README.md`](README.md#quick-start), and individual gate commands (`gh repo-checks ...`, `pnpm test:coverage`) live in [`AGENTS.md`](AGENTS.md#verification) (focused scripts in `package.json`).

## Contribution Flow & Checks

1. Open an issue for ambiguous work and select design artifacts via the [Change Design Gate](#change-design-gate) before substantial changes (small typos, narrow doc fixes, and metadata updates need no Spec/Plan).
2. Work on a focused branch with local hooks active (`.githooks/{pre-commit,pre-push}`), respecting module boundaries in [`AGENTS.md`](AGENTS.md#architecture-boundaries) (`infra/architecture/boundaries.ts`, three context kinds `business` / `technical` / `extension`, `domain/*/adapters/`, `checkUnknownData`, `tests/repo/architecture.test.ts`). Extend shared configs from `PerfectPan/lint-config` rather than copying or relaxing them; split files by responsibility, testability, or reuse — not a mechanical one-export rule.
3. Update tests and affected docs ([`docs/README.md`](docs/README.md)) in the same PR. `rss-summary` is a private, locally installed CLI with no npm release/changelog flow, so user-facing changes go directly into `README.md` and `docs/`.
4. Pass all gates in [`AGENTS.md`](AGENTS.md#verification). Never edit a golden snapshot under `tests/golden/` just to make a change pass; regenerate deliberately and explain why in the PR.
5. Open a PR with an English `type(scope): summary` title and a body containing **Summary**, **Validation** (including skipped gates), and **Risks** (verified by `gh repo-checks`; bot PRs are exempt from the body check only). Keep the description current after revisions, rebases, or reruns.

## CI Execution Policy

- `.github/workflows/ci.yml` runs **Verify** (`pnpm peers check`, `pnpm test:layout`, `pnpm check`, `pnpm duplicates`, `pnpm knip`, `pnpm knip:production`, `pnpm build`, `pnpm package:check`, and `pnpm hygiene`) and **Coverage** (`pnpm test:coverage`) on PRs to `main` and pushes to `main`.
- `.github/workflows/review.yml` runs repository hygiene on PRs (including Drafts) and pushes to `main`, conventional PR title checks on PRs, and PR description checks on non-bot PRs.
- Confirm all jobs executed and passed for the current head before merging; a skipped or stale job is not safety evidence.
- Local `pnpm verify` runs the full sequence in one command: `test:layout`, `check`, `duplicates`, `knip`, `knip:production`, `test:coverage`, `build`, `package:check`, and `hygiene` (`scripts/hygiene.mjs`, `scripts/lint-docs.mjs`, and `gh repo-checks repository`).
- Shared checks (`PerfectPan/gh-repo-checks`) are configured in [`.github/repo-checks.conf`](.github/repo-checks.conf). `.githooks/pre-commit` runs `git diff --cached --check` and `gh repo-checks repository --staged` when the extension is installed (if missing, it warns and skips repository checks); `.githooks/pre-push` blocks direct pushes to `main`. On new repos, apply branch protection via `gh repo-checks protect --apply` requiring `repository checks`, `conventional PR title`, `PR description`, **Verify**, and **Coverage**.

## Change Design Gate

| Change type                                 | Required artifact                                                       |
| ------------------------------------------- | ----------------------------------------------------------------------- |
| Product behavior                            | One behavioral Spec (`docs/specs/`) + one detailed Plan (`docs/plans/`) |
| Technical refactor without behavior change  | Detailed Plan with compatibility and acceptance conditions              |
| Narrow maintenance, tests, or documentation | Requirement and PR checklist; separate Plan only when useful            |

## SDD Workflow And Document Lifecycle

- **Specs** (`docs/specs/`, template [`0000-template.md`](docs/specs/0000-template.md)) define observable interactions, scope, failure behavior, and Given/When/Then acceptance scenarios linked to tests — never components or execution order.
- **Plans** (`docs/plans/`, template [`0000-template.md`](docs/plans/0000-template.md)) record technical decisions and an ordered execution plan (preconditions, tasks, tests, exit conditions, validation ledger, rollback). Keep a plan `blocked` while a material decision is unresolved; mark unknown owners/dates/interfaces `"unconfirmed"`.
- **Retirement**: review before implementing; upon completion, migrate lasting behavior, invariants, and limits into `docs/{architecture,development,reference}/` and tests, then delete the finished Spec/Plan in the delivery PR (git history keeps the record; do not create a second archive).

## License & Security

- Licensed under GPL-3.0 ([`LICENSE`](LICENSE)). Contributions are licensed under the repository license.
- Do not report vulnerabilities containing secrets, exploit details, private infrastructure, or user data in public issues; see [`SECURITY.md`](SECURITY.md).
