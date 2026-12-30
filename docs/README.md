# Documentation Standards

Use `docs/` for durable current-state project knowledge readable without replaying PRs or chat history. Keep collaboration policy in `CONTRIBUTING.md`, AI-agent instructions in `AGENTS.md`, and automated enforcement in scripts/CI.

## Current Documents

- `architecture/`
  - [`architecture.md`](https://github.com/PerfectPan/rss-summary/blob/main/docs/architecture/architecture.md): module/trust boundaries, product workflows, state, and extension points.
  - [`technology-decisions.md`](https://github.com/PerfectPan/rss-summary/blob/main/docs/architecture/technology-decisions.md): runtime, libraries, and architectural trade-offs.
- `development/`
  - [`rivus-plugin.md`](development/rivus-plugin.md): `rss-summary/rivus-schedules`, `rss-summary/rivus-plugin`, Codex reset watch, and tool protocols.
- `reference/`
  - [`configuration.md`](reference/configuration.md): environment variables, defaults, limits, and data source URLs.
  - [`official-web-page-sources.md`](reference/official-web-page-sources.md): verified `type: "page"` industry sources and site adapter rules.
  - [`grok-x-search.md`](reference/grok-x-search.md): default Grok CLI native X search and Daily AI account collection.
  - [`glm-search.md`](reference/glm-search.md): Doubao/GLM search modes, verification, and manual research CLI.
  - [`news-search-budget.md`](reference/news-search-budget.md): persistent request budgets, locking, raw cache, and DeepSeek ledger.
- `specs/` & `plans/`: active product Specs and technical Plans (templates `0000-template.md`; lifecycle in [`CONTRIBUTING.md`](https://github.com/PerfectPan/rss-summary/blob/main/CONTRIBUTING.md#change-design-gate)).
- Add `operations/` or `tutorials/` only when real documents exist for those needs.

## Writing Standards

- Give every durable document one clear audience, purpose, and owner area; prefer current-state language over historical narration.
- Keep each fact in one authoritative place (link to source files, commands, or another doc rather than duplicating).
- Keep examples runnable when practical; otherwise label them illustrative and note the validation gap.
- Update docs in the same PR as behavior, configuration, command, API, or architecture changes.
- Keep private tokens, internal hostnames, personal paths, generated logs, and secrets out of docs.
