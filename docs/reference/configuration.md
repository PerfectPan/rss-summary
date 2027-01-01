# Runtime Configuration Reference

`rss-summary` reads the process environment and does not auto-load `.env`. Set variables in your shell or process manager, or pick only the entries you need from the `dotenv` block below into a local `.env` (gitignored; never copy this Markdown file directly).

Load `.env` explicitly from the repository root after `pnpm build` (existing process env vars override `.env`):

```bash
node --env-file=.env ./dist/app/cli/main.js digest --dry-run
```

For budget locking, cache reuse, fallback, and supplement semantics, see [News search budget](news-search-budget.md).

```dotenv
# --- GitHub Home & Article Research ---
# Default: GitHub Home exact mode (`rss-summary github-home login`).
GITHUB_FEED_SOURCE=home
GITHUB_HOME_FETCH=conduit
GITHUB_HOME_STORAGE_STATE=.state/github-home-storage.json
# GITHUB_HOME_BROWSER_CHANNEL=chrome
# Required on Node 24+ when using HTTP(S)_PROXY with native fetch:
# NODE_USE_ENV_PROXY=1

# Browser-first article research (isolated Chrome/Chromium context).
# RSS_ARTICLE_BROWSER_CHANNEL=chrome
# RSS_ARTICLE_BROWSER_HEADLESS=true
# RSS_ARTICLE_BROWSER_TIMEOUT_MS=30000 # Minimum 5000 ms; smaller/invalid values fall back to 30000.
# Optional GLM Reader fallback after browser AND HTTP fail in auto mode:
# RSS_ARTICLE_GLM_FALLBACK=true

# Optional: GitHub API enrichment (PR details) and GITHUB_FEED_SOURCE=events fallback.
# Fallback aliases when primary vars are unset: GITHUB_TOKEN, GH_USERNAME.
GH_FEED_TOKEN=
# GITHUB_TOKEN=
GITHUB_USERNAME=
# GH_USERNAME=

# --- Delivery & Feed Window ---
# Optional generic webhook (POST { "text": markdown }); omit for stdout only (do not set under Rivus).
NOTIFY_WEBHOOK_URL=

# Timezone and window controls (defaults: +08:00, 36h rolling window).
FEED_TIMEZONE_OFFSET=+08:00
# FEED_DAY=YYYY-MM-DD
# FEED_SINCE=2026-08-08T00:00:00+08:00
# FEED_UNTIL=2026-08-09T00:00:00+08:00
FEED_WINDOW_HOURS=36
FEED_EVENT_PAGES=3
FEED_PER_PAGE=100
FEED_MAX_REPOS=30
# Hard cap 8 for FEED_MAX_PAPERS.
FEED_MAX_PAPERS=8
FEED_INTERESTS=agent,coding-agent,llm,mcp,ai,rust,typescript,javascript,toolchain,bundler,vite,deno,testing,performance,skills
FEED_STATE_FILE=.state/feed-state.json
FEED_RUN_LOG_DIR=.state/runs
# FEED_ONLY_NEW=true
# FEED_RSS_ONLY=true
# FEED_OUTPUT_FORMAT=json
# DRY_RUN=true

# --- Sources ---
# RSS_FEEDS_FILE=feeds.json
# Defaults to packaged industry-feeds.json regardless of cwd; explicit override must exist.
# INDUSTRY_SOURCES_FILE=/absolute/path/to/industry-feeds.json
# INDUSTRY_STATE_FILE=.state/industry-state.json
# Inline JSON overrides (isolated): RSS_FEEDS=... / INDUSTRY_SOURCES=...
# Compatibility aliases: INDUSTRY_FEEDS / INDUSTRY_FEEDS_FILE

# --- News Search & Budget ---
# Noon/evening news mode: grok (default), doubao, hybrid, combined.
# NEWS_SEARCH_MODE=grok
# NEWS_TOPICS_FILE=/absolute/path/to/rss-summary/news-topics.json
# NEWS_SEARCH_MAX_QUERIES=4 # 1..32 per standalone noon/evening run.
# NEWS_SEARCH_COUNT_PER_QUERY=10 # 1..50 integer.
# NEWS_SEARCH_TIMEOUT_MS=15000 # 1000..60000 ms integer (non-grok modes).
# NEWS_SEARCH_DAILY_LIMIT=12 # 0..100000; Grok default 12, other modes 14.
# NEWS_SEARCH_MONTHLY_LIMIT=360 # 0..1000000; Grok default 360, other modes 420.
# NEWS_SEARCH_CACHE_TTL_MINUTES=360 # 0..43200; 0 disables cache reuse.
# NEWS_SEARCH_STATE_FILE=/persistent/private/news-search.json # Default .state/news-search.json.

# Grok CLI (default for noon/evening news; always used for Daily AI X accounts).
# NEWS_GROK_EXECUTABLE=grok # Executable path only; no extra args.
# NEWS_GROK_MODEL=your-model-id # Pattern: /^[a-zA-Z0-9._-]+$/u; omit for CLI default.
# NEWS_GROK_TIMEOUT_MS=120000 # 1000..180000 when set; multi-account default scales up to 300000.
# NEWS_GROK_MAX_QUERIES=1 # 1..8, noon/evening news only.

# Doubao & GLM (used when NEWS_SEARCH_MODE=doubao|hybrid|combined).
DOUBAO_SEARCH_API_KEY=
# DOUBAO_SEARCH_BASE_URL=https://open.feedcoopapi.com/search_api/web_search
GLM_CODING_API_KEY=
# NEWS_GLM_MAX_SEARCHES=14 # 1..64 per news window.
# NEWS_GLM_MAX_READS=14 # 1..64 per news window.

# DeepSeek news fallback or parallel supplement (mutually exclusive; own ledger).
# Enabling either mode requires a non-empty DEEPSEEK_API_KEY (values other than `deepseek` or empty fail).
# In grok mode, supplement auto-enables when DEEPSEEK_API_KEY is non-empty, NEWS_SEARCH_SUPPLEMENT is unset,
# and NEWS_SEARCH_FALLBACK is unset or empty; setting NEWS_SEARCH_FALLBACK= (empty) does NOT disable
# auto-supplement — set NEWS_SEARCH_SUPPLEMENT= (empty) to opt out.
# NEWS_SEARCH_FALLBACK=deepseek
# NEWS_SEARCH_SUPPLEMENT=deepseek
DEEPSEEK_API_KEY=
# DEEPSEEK_SEARCH_BASE_URL=https://api.deepseek.com/v1/tools/search
# DEEPSEEK_SEARCH_TIMEOUT_MS=15000 # 1000..60000.
# DEEPSEEK_SEARCH_DAILY_LIMIT=14 # 0..100000 on DeepSeek's own ledger.
# DEEPSEEK_SEARCH_MONTHLY_LIMIT=420 # 0..1000000 on DeepSeek's own ledger.
# DEEPSEEK_SEARCH_STATE_FILE=.state/deepseek-search.json # Defaults beside NEWS_SEARCH_STATE_FILE.

# --- Daily AI ---
# DAILY_AI_HF_MODELS=1 # Set to 0 to skip the public Hugging Face model catalog. Independent of industry feeds and X.
# Comma-separated handles. An explicit empty value disables X. Shares NEWS_GROK_* and NEWS_SEARCH_* ledger.
# DAILY_AI_X_HANDLES=ClaudeDevs,OpenAIDevs,thsottiaux,bcherny,Sam_McCandlish,OfficialLoganK,mitchellh,Shijie_MiniMax,SpaceXSI,elonmusk
# X_ACCOUNT_POSTS_PER_FETCH=10 # 1..50 per account fetch (aligned with x_keyword_search 10-post cap; not an editorial item limit).

# --- Video Research (Summarize) ---
# RSS_VIDEO_VISION_MODEL overrides RSS_VIDEO_VISION_CLI when set.
# RSS_VIDEO_VISION_CLI=codex
# RSS_VIDEO_VISION_MODEL=provider/model
# RSS_VIDEO_RESEARCH_DIR=.state/video-research

# --- Rivus Integration ---
# Redirects Daily AI diagnostics and Codex reset state to <dir>/rss-summary/ (fallback .state/).
# RIVUS_DEPLOYMENT_STATE_DIR=/path/to/rivus-state
# Native v2 schedules (`rss-summary/rivus-schedules`) delivery targets:
# RIVUS_SCHEDULE_FEISHU_CHAT_ID=oc_xxx
# RIVUS_SCHEDULE_CHANNEL_ID=feishu
# RIVUS_SCHEDULE_TARGET_JSON={"chatId":"oc_xxx"}

# Optional Codex reset handler. Register the rule and its delivery binding before enabling.
# CODEX_RESET_ENABLED=false
# CODEX_RESET_INTERVAL_MINUTES=60 # 2..1440. Two primary GETs per check, 60 per hour allowed.
# CODEX_RESET_STATUS_URL=https://didcodexreset.com/openapi/v1/status
# CODEX_RESET_FALLBACK_URL=https://codex-resets.com/api/v1/status
```

## Default data sources

The Codex reset watch uses [Did Codex Reset](https://didcodexreset.com/openapi/v1/openapi.json) for post IDs, affected plans and pending announcements. [Codex Resets](https://codex-resets.com/api/docs) covers both resets and announcements in one fallback request and requires a link back when its data is displayed. Neither requires an API key.

To change either source, set its status URL to a compatible endpoint and reload the host. The primary must also serve `records?kind=reset_scheduled&pageSize=5` alongside `status`.
