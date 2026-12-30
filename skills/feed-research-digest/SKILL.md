---
name: feed-research-digest
description: Research and publish selected rss-summary items from personal subscriptions or curated official industry-frontier feeds, including source verification for papers. Use when turning `rss-summary digest --json --only-new --dry-run` or `rss-summary industry --json --only-new --dry-run` into a concise Chinese brief.
---

# Feed Research Digest

Use the CLI for deterministic collection, source health, time windows, ranking, state, and audit. Read `prompts/feed-research.md` from the repository and follow its input, verification, and output contract; this skill covers only workflow execution, product boundaries, and state semantics.

## Workflow

1. Locate the `rss-summary` project root.
2. Preview candidates without mutating delivery state:

```bash
# My subscriptions: GitHub Home + explicitly followed personal RSS
FEED_DAY="$(TZ=Asia/Shanghai date +%F)" rss-summary digest --json --only-new --dry-run

# Industry frontier: curated official feeds + bounded paper queue
FEED_DAY="$(TZ=Asia/Shanghai date +%F)" rss-summary industry --json --only-new --dry-run
```

3. Fill `CANDIDATES_JSON` and `FEED_STATE_JSON` in `prompts/feed-research.md` (`.state/feed-state.json` for subscriptions, `.state/industry-state.json` for frontier).
4. Research selected items per the verification rules below and `prompts/feed-research.md`, then return the brief plus `调研状态更新建议:`.
5. Record research decisions:

```bash
rss-summary research add --file research-suggestions.txt
rss-summary research add --file research-suggestions.txt --state-file .state/industry-state.json
```

Do not commit `.state/`, run artifacts, browser storage, tokens, or generated research notes.

## Product rules

- **My subscriptions**: treat GitHub Home and personal blogs as one explicit subscription stream. Do not drop an ordinary item merely for lacking broad popularity. Reuse `state.researched["github:owner/repo"]` to avoid repeating repository investigation without suppressing later new events.
- **Industry frontier**: expect first-party company/project Blog, News, Changelog, Release, and research sources. Prefer concrete product, model, API, security, infrastructure, and developer-platform changes. Do not reintroduce public GitHub Repository Search, Hacker News discovery, or secondary daily aggregators.

## Verification & quality checks

- Papers: open canonical `arxiv.org/abs/<id>` and verify before recommending; never recommend from title alone.
- Explicit skips: record low-value candidates in research state so omissions remain explainable.

### Code architecture and quality checks

For an unknown GitHub project that deserves an expanded summary, inspect the top-level tree, entrypoints, dependency/runtime choices, tests/CI, and recent commits, PRs, or releases. Judge whether modules are cohesive, public APIs and error paths are clear, examples prove the claim, and docs match code. Do not overclaim beyond the inspected surface.

## State and audit semantics

- `--only-new --dry-run` previews candidates without updating seen/researched state; a direct CLI run still creates a dry-run audit artifact under `.state/runs` (`rss-summary runs list|failures|show`).
- Subscription `only-new` filters delivered event IDs, not repository research cache.
- Frontier `only-new` filters delivered and researched candidates independently.
- Rivus Tool results contain source/candidate audit data; actual card delivery belongs to the Rivus trace and delivery ledger.
