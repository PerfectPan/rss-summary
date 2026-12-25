# Claude Instructions

Follow `AGENTS.md` first — it is the authoritative guide for repository workflow, architecture boundaries, and PR evidence. This file summarizes the core harness for Claude-based tools.

## Core Rules

- This repository is a local TypeScript CLI, portable Codex skills, and a Rivus plugin — not a hosted service, daemon, or web app.
- Do not push directly to `main`. Work on a short descriptive branch (`codex/...` is welcome when Codex drives the change).
- Open a pull request and wait for `Verify` and `Coverage` GitHub Actions checks before merging.
- Run `pnpm verify` locally before claiming a change is ready (full script list in `package.json`).
- Prefer the linked `rss-summary` command in docs and workflows (`pnpm exec rss-summary ...` only as a repo-root fallback).
- Do not commit `.env`, `.env.*`, `.state/`, `dist/`, `node_modules/`, local logs, tokens, or machine-specific paths.

## Quick Reminders

- Keep `acquisition`, `reading`, `editorial`, `delivery`, `integrations`, and `app` boundaries intact (`scripts/architecture/boundaries.ts`).
- Default GitHub visibility comes from the saved GitHub Home browser session (`.state/github-home-storage.json`), not the machine identity; `GH_FEED_TOKEN` is optional for API enrichment and the `events` fallback.
- `feeds.json` is the repository-maintained RSS subscription list; update it via `rss-summary feeds ...` and include intentional changes in the PR.
