---
name: github-feed-digest
description: Run, configure, inspect, or migrate the personal GitHub Home and RSS subscription digest.
disable-model-invocation: true
---

# GitHub Feed Digest

Use the local `rss-summary` project to deliver one personal subscription stream: exact GitHub Home plus explicitly followed RSS/Atom sources from `feeds.json`.

## Core Rule

The GitHub identity comes from the saved GitHub web session in `GITHUB_FEED_SOURCE=home` mode. To summarize `<your-username>`'s Home feed, run `rss-summary github-home login` on the scheduled machine while signed into that GitHub account. A token-only `received_events` fallback is available with `GITHUB_FEED_SOURCE=events`, but it is not GitHub Home parity.

## Required Setup

1. Locate the project root containing `package.json`.
2. Run `pnpm install && pnpm build && pnpm link --global`.
3. Run `rss-summary github-home login` once to create `.state/github-home-storage.json`.
4. Configure environment variables per `docs/reference/configuration.md` (at minimum `GITHUB_FEED_SOURCE=home`, `GITHUB_USERNAME=<your-username>`, and optional `GH_FEED_TOKEN` / `NOTIFY_WEBHOOK_URL`). `GITHUB_HOME_FETCH=conduit` is the default fast path with browser fallback.

Minimum `GH_FEED_TOKEN` permissions for PR enrichment or `events` fallback:

- `Events: Read-only`
- Public repositories only for first use; add selected private repositories read-only only when needed.

## Commands

Dry run:

```bash
GITHUB_USERNAME=<your-username> FEED_DAY="$(TZ=Asia/Shanghai date +%F)" rss-summary digest --dry-run
```

Preview new candidates for `$feed-research-digest`:

```bash
GITHUB_USERNAME=<your-username> FEED_DAY="$(TZ=Asia/Shanghai date +%F)" rss-summary digest --json --only-new --dry-run
```

Send to webhook:

```bash
GITHUB_USERNAME=<your-username> FEED_DAY="$(TZ=Asia/Shanghai date +%F)" NOTIFY_WEBHOOK_URL="https://example.com/webhook" rss-summary digest --only-new
```

Cron example:

```cron
0 9 * * * cd /path/to/rss-summary && FEED_DAY="$(TZ=Asia/Shanghai date +\%F)" GITHUB_FEED_SOURCE=home GITHUB_USERNAME=<your-username> RSS_FEEDS_FILE=feeds.json rss-summary digest --only-new >> /tmp/feed-digest.log 2>&1
```

## Output & State

- Brief sections use attention depth: `重点摘要` (strong releases, repeated signals, interest matches, actionable changes) and `其他更新` (one sentence plus link). Do not drop a new explicitly subscribed item only because it lacks broad popularity. Use `$feed-research-digest` when an item deserves source-based investigation.
- `--only-new --dry-run` previews without mutating state; `--only-new` records seen event IDs in `.state/feed-state.json` after output.
- Direct CLI runs write paired audit JSON/Markdown under `.state/runs`; inspect with `rss-summary runs list`, `runs failures`, or `runs show`.
- Research cache avoids repeated deep investigation without suppressing later new subscription events.
- Do not commit `.state/`. Commit intentional `feeds.json` changes through a pull request.

## Troubleshooting

- Empty digest: check `FEED_DAY`, widen `FEED_WINDOW_HOURS`, or increase `FEED_EVENT_PAGES`.
- Missing RSS items: verify `RSS_FEEDS_FILE` points at a JSON array of RSS 2.0/Atom feeds (note `digest` prefers `RSS_FEEDS` > `RSS_FEEDS_FILE` > `feeds.json`).
- Missing GitHub Home cards: re-run `rss-summary github-home login` and verify `.state/github-home-storage.json`.
- Conduit failures fall back to browser automatically; set `GITHUB_HOME_FETCH=browser` only when direct requests consistently fail.
- Browser launch failure: install Chrome, or run `pnpm exec playwright install chromium` and unset `GITHUB_HOME_BROWSER_CHANNEL`.
- Token-only fallback: set `GITHUB_FEED_SOURCE=events` with a token belonging to the same username.
- Webhook failure: rerun with `--dry-run` to isolate fetching from delivery.
- Rate limit pressure: reduce `FEED_EVENT_PAGES` or `FEED_MAX_REPOS`.
