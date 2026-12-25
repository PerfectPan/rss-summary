# Documentation Standards

Use `docs/` for durable current-state project knowledge readable without replaying PRs or chat history. Keep collaboration policy in `CONTRIBUTING.md`, AI-agent instructions in `AGENTS.md`, and automated enforcement in scripts/CI.

## Directory Layout

- `architecture/`: current system shape (module/trust boundaries, data flow, storage, integrations, major tradeoffs).
- `development/`: local setup, development/debugging guides, Rivus integration, and test workflows.
- `reference/`: stable factual references (configuration, CLI, protocols, search budgets, schemas).
- `specs/` & `plans/`: active product Specs and technical Plans (lifecycle in [`CONTRIBUTING.md`](https://github.com/PerfectPan/rss-summary/blob/main/CONTRIBUTING.md#change-design-gate)).
- Add `operations/` or `tutorials/` only when real documents exist for those needs.

## Writing Standards

- Give every durable document one clear audience, purpose, and owner area; prefer current-state language over historical narration.
- Keep each fact in one authoritative place (link to source files, commands, or another doc rather than duplicating).
- Keep examples runnable when practical; otherwise label them illustrative and note the validation gap.
- Update docs in the same PR as behavior, configuration, command, API, or architecture changes.
- Keep private tokens, internal hostnames, personal paths, generated logs, and secrets out of docs.
