# Runtime Configuration Reference

`rss-summary` reads the process environment. The CLI does not automatically load
`.env` files. Set variables in your shell or process manager, or create a local
`.env` using only the entries you need from the `dotenv` code block below.
Do not copy this Markdown document directly into `.env`. Adjust the values and
keep the file out of Git (`gitignore` already excludes it).

To load that file explicitly with the supported Node runtime, run from the
repository root after `pnpm build`:

```bash
node --env-file=.env ./dist/app/cli/main.js digest --dry-run
```

For other commands, replace `rss-summary` with
`node --env-file=.env ./dist/app/cli/main.js` and keep the subcommand and arguments.
The file path is relative to the current working directory. Variables already set
in the process environment take precedence over values in the file. When the
environment is supplied by your shell or process manager, use `rss-summary`
directly. The variable reference follows.

```dotenv
# GitHub Home exact mode is the default.
# Run `rss-summary github-home login` once to create this storage state.
GITHUB_FEED_SOURCE=home
GITHUB_HOME_FETCH=conduit
GITHUB_HOME_STORAGE_STATE=.state/github-home-storage.json
# GITHUB_HOME_BROWSER_CHANNEL=chrome
# If this machine reaches feeds through HTTP(S)_PROXY, let Node fetch use it.
# NODE_USE_ENV_PROXY=1
# Browser-first article research uses an isolated Chrome/Chromium context.
# RSS_ARTICLE_BROWSER_CHANNEL=chrome
# RSS_ARTICLE_BROWSER_HEADLESS=true
# RSS_ARTICLE_BROWSER_TIMEOUT_MS=30000

# Optional: used for GitHub API enrichment and for GITHUB_FEED_SOURCE=events fallback.
GH_FEED_TOKEN=

# Defaults to PerfectPan.
GITHUB_USERNAME=PerfectPan

# Optional generic webhook endpoint. If omitted, the digest prints to stdout only.
NOTIFY_WEBHOOK_URL=

# Optional tuning.
FEED_EVENT_PAGES=3
FEED_PER_PAGE=100
FEED_WINDOW_HOURS=36
FEED_MAX_REPOS=30
FEED_MAX_PAPERS=8
FEED_INTERESTS=agent,coding-agent,llm,mcp,ai,rust,typescript,javascript,toolchain,bundler,vite,deno,testing,performance,skills
FEED_STATE_FILE=.state/feed-state.json
FEED_RUN_LOG_DIR=.state/runs
# FEED_ONLY_NEW=true
# FEED_OUTPUT_FORMAT=json

# RSS/Atom feeds are loaded from the repository feeds.json file.
# RSS_FEEDS_FILE=feeds.json
# Defaults to the industry-feeds.json packaged with rss-summary, independent of cwd.
# An explicit override must exist.
# INDUSTRY_SOURCES_FILE=/absolute/path/to/industry-feeds.json
# INDUSTRY_STATE_FILE=.state/industry-state.json
# Inline overrides are isolated: RSS_FEEDS=... and INDUSTRY_SOURCES=...
# INDUSTRY_FEEDS and INDUSTRY_FEEDS_FILE remain compatibility aliases.

# Optional: select doubao, hybrid or combined to use this key instead of Grok.
# NEWS_SEARCH_MODE=doubao
DOUBAO_SEARCH_API_KEY=
# NEWS_TOPICS_FILE=/absolute/path/to/rss-summary/news-topics.json
# NEWS_SEARCH_COUNT_PER_QUERY=10
# NEWS_SEARCH_TIMEOUT_MS=15000

# Optional news fallback: when the primary provider has a source outage
# (timeout, 429 after retries, 5xx, network or decoding failure, Grok CLI
# failure, Doubao quota error), noon/evening queries retry on DeepSeek.
# Only news and authoritative topics fall back; official topics and the
# Daily AI X collection never do. Unset keeps today's behavior exactly.
# NEWS_SEARCH_FALLBACK=deepseek
DEEPSEEK_API_KEY=
# DEEPSEEK_SEARCH_BASE_URL=https://api.deepseek.com/v1/tools/search
# DEEPSEEK_SEARCH_TIMEOUT_MS=15000
# Fallback/supplement attempt caps over DeepSeek's own ledger — independent of
# the NEWS_SEARCH_* budget, so DeepSeek spending never exhausts the primary.
# DEEPSEEK_SEARCH_DAILY_LIMIT=14
# DEEPSEEK_SEARCH_MONTHLY_LIMIT=420
# DEEPSEEK_SEARCH_STATE_FILE=.state/deepseek-search.json # Defaults beside NEWS_SEARCH_STATE_FILE.

# Optional news supplement: search DeepSeek in parallel with the primary for
# every query configured with deepseek.queries in news-topics.json (one
# request per keyword, after:<window start day> appended automatically).
# Queries the primary budget deferred run on DeepSeek alone; official-policy
# topics never do. In Grok mode, when NEWS_SEARCH_SUPPLEMENT is unset,
# NEWS_SEARCH_FALLBACK is unset, and DEEPSEEK_API_KEY is present, this defaults
# to deepseek; set NEWS_SEARCH_SUPPLEMENT= to disable it. Explicitly setting
# both NEWS_SEARCH_SUPPLEMENT and NEWS_SEARCH_FALLBACK fails loudly.
# NEWS_SEARCH_SUPPLEMENT=deepseek

# Opt-in: Doubao first; GLM fills failed or empty-after-validation queries.
# NEWS_SEARCH_MODE=hybrid
# NEWS_SEARCH_MODE=combined # Both providers; evaluate complementary coverage.
GLM_CODING_API_KEY=
# Per news-window run, not per query. No automatic paid API fallback.
# NEWS_GLM_MAX_SEARCHES=14
# NEWS_GLM_MAX_READS=14
# Optional Reader fallback after browser AND HTTP research fail in auto mode.
# RSS_ARTICLE_GLM_FALLBACK=true

# Default: native X search with an already installed/authenticated Grok CLI.
# NEWS_SEARCH_MODE applies only to noon/evening news; see docs/reference/grok-x-search.md.
# NEWS_SEARCH_MODE=grok
# NEWS_GROK_EXECUTABLE=grok
# NEWS_GROK_MODEL=your-model-id # Omit to use the CLI default.
# NEWS_GROK_TIMEOUT_MS=120000
# NEWS_GROK_MAX_QUERIES=1 # Hard topic-query cap (1..8) for noon/evening news only.
# NEWS_SEARCH_DAILY_LIMIT=12 # Grok-mode default; other modes default to 14.
# NEWS_SEARCH_MONTHLY_LIMIT=360 # Grok-mode default; other modes default to 420.
# NEWS_SEARCH_CACHE_TTL_MINUTES=360
# NEWS_SEARCH_STATE_FILE=/persistent/private/news-search.json

# Daily AI: official RSS/websites plus selected X accounts; no broad news search.
# DAILY_AI_X_HANDLES=ClaudeDevs,OpenAIDevs,thsottiaux,bcherny,Sam_McCandlish,OfficialLoganK,mitchellh,Shijie_MiniMax # Comma-separated handles; explicit empty disables X.
# X_ACCOUNT_POSTS_PER_FETCH=10 # 1..50 per account fetch (aligned with x_keyword_search's 10-post cap); not an editorial item limit.
# Account collection always uses Grok and shares NEWS_GROK_* CLI settings and NEWS_SEARCH_* ledger.
# Set explicit shared daily/monthly limits when mixing Grok accounts with other news modes.

# Video key frames are inspected by Summarize using an authenticated image-capable CLI.
# A model override takes precedence over the CLI selection.
# RSS_VIDEO_VISION_CLI=codex
# RSS_VIDEO_VISION_MODEL=provider/model
# Full transcripts, key frames, OCR and visual observations stay outside Git.
# RSS_VIDEO_RESEARCH_DIR=.state/video-research
```
