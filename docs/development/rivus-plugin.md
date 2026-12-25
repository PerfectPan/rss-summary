# Rivus Agent Plugin

`rss-summary` exposes two integration subpaths for Rivus hosts:

- **`rss-summary/rivus-schedules`** (recommended for Rivus Gateway v2 / Superagent-first deployments): zero-`@rivus/agent`-runtime-dependency ESM module exporting native `ScheduleJob[]` (`jobs`, `createRssSummarySchedules`, and `renderRssPresentationToFeishuCard`) loadable via `superagent.scheduleModules`. Configure delivery target via `RIVUS_SCHEDULE_FEISHU_CHAT_ID` (or `RIVUS_SCHEDULE_CHANNEL_ID` + `RIVUS_SCHEDULE_TARGET_JSON`).
- **`rss-summary/rivus-plugin`** (legacy plugin contract for `@rivus/agent` 0.12–0.24 hosts): registers the `rss-digest` profile, tools, and automations through `RivusPluginRegistry`.

The Host owns scheduling, model execution, channel rendering, Feishu delivery, credentials, traces, and the delivery ledger. This package owns source collection, filtering, ranking, audit data, and presentation semantics.

Each Automation emits canonical Markdown alongside `createPresentation`, which projects it into the channel-neutral Automation Presentation IR (`kind`, `title`, metadata, sections, items, notes, source links). The adapter uses `来源：...` lines to label the preceding link, keeps collection labels out of headlines, and collapses repeated provider badges per item. Modern Rivus Hosts render native channel components from the IR; older Hosts fall back to Markdown. The Plugin never emits Feishu CardKit JSON directly (native v2 `rivus-schedules` provides `renderRssPresentationToFeishuCard` as an explicit adapter).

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

All Tools have `observe` risk. They do not send messages, write business seen state, or write CLI run artifacts. News and X-account collection persist operational request budgets and raw search cache; Daily AI saves collect/render diagnostics snapshots locally under `$RIVUS_DEPLOYMENT_STATE_DIR/rss-summary/daily-ai` (fallback `.state/daily-ai`).

Official sources come from the packaged `industry-feeds.json` (see [Official Web Page Sources](../plans/rfc-official-web-page-sources.md)). Public GitHub Repository Search and Hacker News discovery are intentionally absent.

## Install

Development and CI use Node.js `^26.13.1` (`>=26.13.1 <27`); the packaged plugin supports Node.js 24.11+ and 26.13.1+. Build and verify before installing into Rivus:

```bash
cd /path/to/rss-summary
pnpm install && pnpm verify

cd /path/to/rivus-project
npm install /path/to/rss-summary
```

`@rivus/agent` peer is `*`. Repository tests pin `0.18.0`; `pnpm package:check` validates the `0.12.7` baseline by default. The package runs `effect@4.0.0` internally, completes all Effects before returning Promises and plain data to the Host (so it stays isolated from hosts carrying Effect 3 or another Effect 4 copy), and never passes `Effect` or `Stream` values across the boundary.

Test against another exact `@rivus/agent` version or a local tarball without modifying the lockfile:

```bash
RIVUS_CORE_PACKAGE_VERSION=0.18.0 pnpm package:check

RIVUS_CORE_PACKAGE_TGZ=/absolute/path/to/rivus-agent.tgz \
RIVUS_CORE_PACKAGE_SHA256=<sha256-of-that-archive> \
pnpm package:check
```

## Bind the Plugin (Legacy `rivus-plugin`)

```json
{
  "plugins": [
    { "id": "rss-summary", "module": "rss-summary/rivus-plugin", "required": true }
  ],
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

Bind Automations referencing the templates above so morning subscriptions (`previous-calendar-day`), Daily AI (rolling 24h), frontier (current day), and noon/evening news remain independently scheduled.

## Configure sources

Use absolute paths for project-owned mutable state and overrides in the Host's private environment. Omit `INDUSTRY_SOURCES_FILE` to use the packaged `industry-feeds.json` regardless of working directory; when set, the file must exist. Full variable reference: [Runtime Configuration Reference](../reference/configuration.md).

```dotenv
FEED_TIMEZONE_OFFSET=+08:00
GITHUB_FEED_SOURCE=home
GITHUB_HOME_FETCH=conduit
GITHUB_HOME_STORAGE_STATE=/path/to/rss-summary/.state/github-home-storage.json
GITHUB_USERNAME=PerfectPan
RSS_FEEDS_FILE=/path/to/rss-summary/feeds.json
FEED_STATE_FILE=/path/to/rss-summary/.state/feed-state.json
INDUSTRY_STATE_FILE=/path/to/rss-summary/.state/industry-state.json
FEED_MAX_PAPERS=8
NEWS_SEARCH_MODE=grok
NEWS_TOPICS_FILE=/path/to/rss-summary/news-topics.json
NEWS_SEARCH_STATE_FILE=/path/to/persistent-state/news-search.json
GH_FEED_TOKEN=replace-with-github-token
# For native v2 schedules (`rss-summary/rivus-schedules`):
RIVUS_SCHEDULE_FEISHU_CHAT_ID=replace-with-chat-id
# For legacy plugin hosts (`rss-summary/rivus-plugin`):
# RIVUS_RSS_DIGEST_TARGET=replace-with-union-id
```

- Do not set `NOTIFY_WEBHOOK_URL` for Rivus; Rivus owns delivery.
- Keep `NEWS_SEARCH_STATE_FILE` outside replaceable package directories and share one file across Daily AI, noon/evening news, and CLI callers. DeepSeek fallback/supplement uses its own sibling ledger (`DEEPSEEK_SEARCH_STATE_FILE`). See [News search budget](../reference/news-search-budget.md) and [Grok X search](../reference/grok-x-search.md).
- If the Rivus CLI's `--env-file` only configures the Host, also load it into Node (`node --env-file=... ./node_modules/@rivus/agent/dist/cli.js ...`) because the news Tool reads `process.env`. Changing env vars does not install an updated plugin or reload a running Host.

## Tool Protocols & Audit Evidence

Each Tool returns structured `audit` data (source health, counts, per-candidate/query decisions). Actual delivery is verified in Rivus's run trace and Feishu delivery ledger, not by the Tool itself.

### Subscriptions (`generate-digest` + `research-article`)

Scheduled runs use a three-phase contract with `occurrence`, `window: "previous-calendar-day"`, `onlyNew: true`, and `rssOnly: false` (omit the returned display `day` on follow-up calls). Deploy native schedules on a Host supporting `prepareArguments` and `run.toolOutput`:

1. **`collect`**: returns typed evidence and deterministic repository facts.
2. **`select`**: the model evaluates every item with a decision and reason (rejecting low-value stars, duplicates, or title-only noise).
3. **`research-article`** (`mode: "auto"`): for selected public URLs, reads articles browser-first (`RSS_ARTICLE_BROWSER_*`) with HTTP fallback (and optional GLM fallback via `RSS_ARTICLE_GLM_FALLBACK=true`), or routes YouTube/MP4/WebM links through Summarize (`0.25.1`, installed with `yt-dlp`, `ffmpeg`, `whisper-cpp`, and a local Whisper model on the scheduler host; see [README](../../README.md#setup)). Video research extracts captions/audio plus up to 6 key frames analyzed by an image-capable model (`RSS_VIDEO_VISION_CLI` / `RSS_VIDEO_VISION_MODEL`, default Codex CLI), rejects description-only or path/OCR-only claims, caps downloads at 1 GB / stages at 10 min / per-frame vision at 2 min, deletes temp media, and writes full artifacts to `.state/video-research` (`RSS_VIDEO_RESEARCH_DIR`, gitignored).
4. **`render`**: accepts the selection, bounded research evidence, and `Array<{ref, summary}>` (~300 Chinese chars on one topic, hard limit 360 Unicode code points; native schedule may trim overlong drafts at complete sentence boundaries before validation). Validation checks refs, numeric grounding, and length — returning `SUBSCRIPTION_SUMMARY_VALIDATION_FAILED` for regeneration rather than silently substituting RSS text. Empty selections return `selectedCount: 0` and suppress delivery via `RIVUS_AUTOMATION_SUPPRESSED:`. Only the final successful `render` call supplies delivery content; missing/failed rendering records `missing_tool_output`.

### Daily AI (`generate-daily-ai-digest`)

Covers `[occurrence - 24h, occurrence)` from official `industry-feeds.json` (excluding `arXiv` / `Papers` / `Academic` feeds) plus subscribed X accounts (`DAILY_AI_X_HANDLES`, default `ClaudeDevs,OpenAIDevs,thsottiaux,bcherny,Sam_McCandlish,OfficialLoganK,mitchellh,Shijie_MiniMax`; explicit empty disables X; always via Grok, never calls broad news search). `collect` returns normalized evidence without truncating excerpts; `render` validates structured `{category, headline, refs, reason?}` records per item against the cached snapshot without re-searching, and returns final Markdown + delivery receipt. Full snapshots are stored atomically under `$RIVUS_DEPLOYMENT_STATE_DIR/rss-summary/daily-ai` (gitignored).

### Noon / Evening News (`generate-news-brief`)

Supports two-phase `collect` → `render` (`src/app/rivus/news-phase.ts`) alongside the legacy single-phase call when `phase` is omitted. In two-phase mode, `collect` returns up to 24 ranked candidate `evidence` items plus `editorialContract`, `warnings`, `sourceStatus`, and `topics`; `render` validates the Agent's Simplified Chinese draft (`NEWS_DRAFT_VALIDATION_FAILED` on invalid draft, or `itemCount: 0` on an empty draft, after which the Automation prompt suppresses delivery with `RIVUS_AUTOMATION_SUPPRESSED: no news updates`). Omitting `phase` returns the single-phase response containing the full per-query `audit` (log IDs, rejection reasons, dedup, quotas, cache hits, score breakdown). Defaults to Grok CLI when `NEWS_SEARCH_MODE` is unset; see [Grok X search](../reference/grok-x-search.md) and [News search budget](../reference/news-search-budget.md).

## Verify

```bash
cd /path/to/rss-summary && pnpm verify
cd /path/to/rivus-project && npm run doctor && npm run check-config
```

Invoke each enabled template once in the foreground before enabling the service manager:

- **Subscriptions**: trace contains `collect`, `select`, `research-article`, and `render`; every item has a decision/reason; repo rows keep deterministic stars/language; empty selections suppress cleanly without delivery.
- **Daily AI**: covers `[occurrence - 24h, occurrence)`; invalid draft items do not discard valid siblings; each item renders one inline primary source badge.
- **Frontier & News**: frontier uses only official `industry-feeds.json` sources; noon/evening windows do not overlap; delivery ledger records the card outcome.
