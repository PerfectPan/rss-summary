# Rivus Agent Plugin

`rss-summary` exposes two integration subpaths for Rivus hosts:

- **`rss-summary/rivus-schedules`** (recommended for Rivus Gateway v2 / Superagent-first deployments): zero-`@rivus/agent`-runtime-dependency ESM module exporting native `ScheduleJob[]` (`jobs`, `createRssSummarySchedules`, `renderRssPresentationToFeishuCard`) loadable via `superagent.scheduleModules`. Target channel env vars live in [configuration.md](../reference/configuration.md).
- **`rss-summary/rivus-plugin`** (legacy plugin contract for `@rivus/agent` 0.12–0.24 hosts): registers the `rss-digest` profile, tools, and automations through `RivusPluginRegistry`.

The Host owns scheduling, model execution, channel rendering, Feishu delivery, credentials, traces, and the delivery ledger; this package owns collection, filtering, ranking, audit data, and presentation semantics. Each Automation emits canonical Markdown alongside `createPresentation` (channel-neutral Presentation IR: uses `来源：...` to label the preceding link, keeps collection labels out of headlines, collapses repeated provider badges). Modern Hosts render native components from the IR; older Hosts fall back to Markdown; the Plugin never emits CardKit JSON directly (`rivus-schedules` exports `renderRssPresentationToFeishuCard` explicitly).

## Registered surface

| Kind | ID | Purpose |
| --- | --- | --- |
| Agent profile | `rss-digest` | Allows only the five rss-summary Tools |
| Tool | `rss-summary/generate-digest` | GitHub Home + explicitly subscribed personal RSS |
| Tool | `rss-summary/research-article` | read an article or research video transcripts and visual key frames |
| Tool | `rss-summary/generate-industry-brief` | curated official feeds and verified pages; papers stay pending |
| Tool | `rss-summary/generate-news-brief` | bounded noon/evening authoritative web news |
| Tool | `rss-summary/generate-daily-ai-digest` | two-phase grounded Daily AI evidence editing and rendering |
| Automation | `rss-summary/morning-feed-digest` | previous Asia/Shanghai calendar day's personal subscriptions |
| Automation | `rss-summary/daily-ai-digest` | rolling 24-hour Daily AI Digest ending at the occurrence |
| Automation | `rss-summary/daily-industry-brief` | current local calendar day's frontier updates |
| Automation | `rss-summary/noon-news-brief` | current day 00:00 through noon occurrence |
| Automation | `rss-summary/evening-news-brief` | current day 12:30 through evening occurrence |

All Tools have `observe` risk: they never send messages, write business seen state, or write CLI run artifacts. News and X-account collection persist operational request budgets and raw search cache; Daily AI saves diagnostics snapshots under `$RIVUS_DEPLOYMENT_STATE_DIR/rss-summary/daily-ai` (fallback `.state/daily-ai`). Official sources come from packaged `industry-feeds.json` ([Official Web Page Sources](../plans/rfc-official-web-page-sources.md)); public GitHub Repository Search and Hacker News discovery are intentionally absent.

## Install

Build and verify before installing into Rivus (Node/pnpm versions in [`CONTRIBUTING.md`](../../CONTRIBUTING.md)):

```bash
cd /path/to/rss-summary && pnpm install && pnpm verify
cd /path/to/rivus-project && npm install /path/to/rss-summary
```

`@rivus/agent` peer is `*` (tests pin `0.18.0`; `pnpm package:check` validates the `0.12.7` baseline by default). This package runs `effect@4.0.0` internally, completes all Effects before returning Promises and plain data (staying isolated from hosts carrying Effect 3 or another Effect 4 copy), and never crosses the boundary with `Effect` or `Stream` values. Override the package-check target without touching the lockfile:

```bash
RIVUS_CORE_PACKAGE_VERSION=0.18.0 pnpm package:check

RIVUS_CORE_PACKAGE_TGZ=/absolute/path/to/rivus-agent.tgz \
RIVUS_CORE_PACKAGE_SHA256=<sha256-of-that-archive> \
pnpm package:check
```

## Bind the Plugin (Legacy `rivus-plugin`)

```json
{
  "plugins": [{ "id": "rss-summary", "module": "rss-summary/rivus-plugin", "required": true }],
  "defaultAgentId": "rss-digest",
  "defaultEndpointId": "feishu-rss-digest",
  "agents": [
    {
      "agentId": "rss-digest",
      "endpointIds": ["feishu-rss-digest"],
      "memory": { "scopes": [], "tool": false },
      "pluginId": "rss-summary",
      "profileId": "rss-digest",
      "skills": { "allow": [] },
      "tools": {
        "allow": [
          "rss-summary/generate-digest",
          "rss-summary/research-article",
          "rss-summary/generate-daily-ai-digest",
          "rss-summary/generate-industry-brief",
          "rss-summary/generate-news-brief"
        ]
      }
    }
  ],
  "endpoints": [
    {
      "agentId": "rss-digest",
      "baseUrl": "https://open.feishu.cn",
      "credentialRef": "env:RIVUS_FEISHU",
      "enabled": true,
      "groupPolicy": "mention-only",
      "id": "feishu-rss-digest",
      "required": true,
      "sessionNamespace": "rss-digest",
      "streamMinIntervalMs": 200
    }
  ]
}
```

Bind separate Automation instances for the templates in [Registered surface](#registered-surface) so each product stays independently scheduled.

## Configure sources

Use absolute paths for mutable state and overrides in the Host's private environment. Omit `INDUSTRY_SOURCES_FILE` to use packaged `industry-feeds.json` regardless of working directory; when set, the file must exist. Defaults live in [Runtime Configuration Reference](../reference/configuration.md); Rivus-specific paths and targets:

```dotenv
GITHUB_HOME_STORAGE_STATE=/path/to/rss-summary/.state/github-home-storage.json
RSS_FEEDS_FILE=/path/to/rss-summary/feeds.json
FEED_STATE_FILE=/path/to/rss-summary/.state/feed-state.json
INDUSTRY_STATE_FILE=/path/to/rss-summary/.state/industry-state.json
NEWS_TOPICS_FILE=/path/to/rss-summary/news-topics.json
NEWS_SEARCH_STATE_FILE=/path/to/persistent-state/news-search.json
GH_FEED_TOKEN=replace-with-github-token
# For native v2 schedules (`rss-summary/rivus-schedules`):
RIVUS_SCHEDULE_FEISHU_CHAT_ID=replace-with-chat-id
# For legacy plugin hosts (`rss-summary/rivus-plugin`):
# RIVUS_RSS_DIGEST_TARGET=replace-with-union-id
```

- Do not set `NOTIFY_WEBHOOK_URL` under Rivus.
- Keep `NEWS_SEARCH_STATE_FILE` outside replaceable package directories and share one file across Daily AI, noon/evening news, and CLI callers (`DEEPSEEK_SEARCH_STATE_FILE` keeps its own sibling ledger; see [News search budget](../reference/news-search-budget.md)).
- If the Rivus CLI's `--env-file` only configures the Host, also load it into Node (`node --env-file=... ./node_modules/@rivus/agent/dist/cli.js ...`) because the news Tool reads `process.env`. Changing env vars does not reinstall the plugin or reload a running Host.

## Tool Protocols & Audit Evidence

Actual delivery is verified in Rivus's run trace and Feishu delivery ledger, not by Tool output.

### Subscriptions (`generate-digest` + `research-article`)

Scheduled runs use a three-phase contract calling `occurrence`, `window: "previous-calendar-day"`, `onlyNew: true`, and `rssOnly: false` (omit the returned display `day` on follow-up calls); native schedules (`rss-summary/rivus-schedules`) require a Host supporting `prepareArguments` and `run.toolOutput`:

1. **`collect`**: returns typed evidence and deterministic repository facts.
2. **`select`**: model decides every item with a reason (rejecting low-value stars, duplicates, or title-only noise).
3. **`research-article`** (`mode: "auto"`): reads selected public article URLs browser-first (`RSS_ARTICLE_BROWSER_*`) with HTTP fallback (and optional GLM fallback), or routes YouTube/MP4/WebM links through Summarize (host prerequisites in [README](../../README.md#setup); vision/dir env vars in [configuration.md](../reference/configuration.md)). Video research extracts captions/audio plus up to 6 key frames, rejects description-only or path/OCR-only claims, caps downloads at 1 GB / stages at 10 min / per-frame vision at 2 min, deletes temp media, and stores full artifacts under `.state/video-research` (gitignored).
4. **`render`**: accepts selection, bounded research evidence, and `Array<{ref, summary}>` (~300 Chinese chars on one topic, hard limit 360 Unicode code points; native schedule may trim overlong drafts at complete sentence boundaries before validation). Validation checks refs, numeric grounding, and length — returning `SUBSCRIPTION_SUMMARY_VALIDATION_FAILED` for regeneration rather than substituting RSS text. Empty selections return `selectedCount: 0` and suppress delivery via `RIVUS_AUTOMATION_SUPPRESSED:`. Only the final successful `render` call supplies delivery content; missing/failed rendering records `missing_tool_output`.

### Daily AI (`generate-daily-ai-digest`)

Covers `[occurrence - 24h, occurrence)` from non-paper `industry-feeds.json` sources plus subscribed X accounts (`DAILY_AI_X_HANDLES` in [configuration.md](../reference/configuration.md); explicit empty disables X; always via Grok, never calls broad news search). `collect` returns normalized evidence without truncating excerpts; `render` validates `{category, headline, refs, reason?}` per item against the cached snapshot without re-searching, returning final Markdown + delivery receipt.

### Noon / Evening News (`generate-news-brief`)

Supports two-phase `collect` → `render` (`src/app/rivus/news-phase.ts`) plus legacy single-phase when `phase` is omitted. In two-phase mode, `collect` returns up to 24 ranked candidate `evidence` items plus `editorialContract`, `warnings`, `sourceStatus`, and `topics`; `render` validates the Agent's Simplified Chinese draft (`NEWS_DRAFT_VALIDATION_FAILED`, or `itemCount: 0` suppressed by the Automation prompt via `RIVUS_AUTOMATION_SUPPRESSED: no news updates`). Omitting `phase` returns the single-phase response with full per-query `audit` (log IDs, rejection reasons, dedup, quotas, cache hits, score breakdown). Provider defaults and budget rules live in [Grok X search](../reference/grok-x-search.md) and [News search budget](../reference/news-search-budget.md).

## Verify

Run `npm run doctor && npm run check-config` in the Rivus project, then invoke each enabled template once in the foreground before enabling the service manager:

- **Subscriptions**: trace includes `collect`, `select`, `research-article`, `render`; every item has a decision/reason; repo rows keep deterministic stars/language; empty selections suppress without delivery.
- **Daily AI**: covers `[occurrence - 24h, occurrence)`; invalid draft items do not discard valid siblings; each item renders one inline primary source badge.
- **Frontier & News**: frontier uses only official `industry-feeds.json` sources; noon/evening windows do not overlap; delivery ledger records the card outcome.
