# News search budget

Daily AI's X account subscriptions, noon news, and evening news share one persistent request budget and raw response cache (`NEWS_SEARCH_STATE_FILE`). DeepSeek (fallback and parallel supplement) uses a separate ledger (`DEEPSEEK_SEARCH_STATE_FILE`) so its spending never affects the primary cap.

Daily AI combines official RSS/websites with subscribed X accounts (always via Grok) and does not call broad news search. Noon/evening news defaults to Grok (`doubao`, `hybrid`, and `combined` remain supported). Switching providers preserves the ledger and existing schedules.

## Request plan & provider pricing

- **Grok default**: 1 CLI attempt per configured X account (default list in [Runtime Configuration Reference](configuration.md)) + 1 noon + 1 evening per day before cache hits or manual runs. Limits in [Configuration](#configuration) count CLI attempts, not native X calls or dollar caps.
- **Doubao / hybrid / combined**: up to `NEWS_SEARCH_MAX_QUERIES` per noon and evening run; non-Grok defaults stay below Volcengine's [500 requests/month free allowance](https://docs.volcengine.com/docs/ark/agent-plan-personal-search?lang=zh) ([paid pricing](https://docs.volcengine.com/docs/87772/2272951): ¥0.020/request). Deployments mixing non-Grok news with Grok X accounts should set explicit shared `NEWS_SEARCH_*` limits so all callers enforce the same cap.
- **DeepSeek**: separate ledger (defaults in [Configuration](#configuration); [pricing](https://api-docs.deepseek.com/guides/search/) $0.75 per 1,000 successful requests). Because the API may not bill failed calls while local accounting stays conservative, the ledger counts every reserved attempt.

`NEWS_SEARCH_COUNT_PER_QUERY` adjusts returned results per request and does not change request count. Other applications on the same provider account share the upstream allowance independently of this local cap.

## Configuration

| Variable | Default | Accepted values | Purpose |
| --- | --- | --- | --- |
| `NEWS_SEARCH_MAX_QUERIES` | `4` | integer `1..32` | Max configured query IDs per standalone noon/evening run |
| `NEWS_GROK_MAX_QUERIES` | `1` | integer `1..8` | Further caps standalone noon/evening queries in Grok mode |
| `NEWS_SEARCH_DAILY_LIMIT` | Grok `12`; other modes `14` | integer `0..100000` | Shared new-request attempt cap for the current local day |
| `NEWS_SEARCH_MONTHLY_LIMIT` | Grok `360`; other modes `420` | integer `0..1000000` | Shared new-request attempt cap for the current local month |
| `NEWS_SEARCH_CACHE_TTL_MINUTES` | `360` | integer `0..43200` | Raw search page cache TTL (`0` disables reuse) |
| `NEWS_SEARCH_STATE_FILE` | `.state/news-search.json` | nonempty path | Primary budget ledger + raw cache (use a persistent absolute path in deployments) |
| `FEED_TIMEZONE_OFFSET` | `+08:00` | fixed offset | Calendar boundary for request accounting |
| `NEWS_SEARCH_FALLBACK` | unset | `deepseek` | Enable DeepSeek outage fallback for noon/evening news; any other value fails |
| `NEWS_SEARCH_SUPPLEMENT` | Grok mode with `DEEPSEEK_API_KEY` & no fallback: `deepseek`; else unset | `deepseek` or empty | Enable DeepSeek parallel supplement; empty opts out; cannot combine with fallback |
| `DEEPSEEK_API_KEY` | unset | nonempty string | Required when DeepSeek fallback or supplement is active |
| `DEEPSEEK_SEARCH_BASE_URL` | `https://api.deepseek.com/v1/tools/search` | HTTP(S) URL | Endpoint override (normalized URL is the provider cache identity) |
| `DEEPSEEK_SEARCH_TIMEOUT_MS` | `15000` | integer `1000..60000` | DeepSeek request timeout |
| `DEEPSEEK_SEARCH_DAILY_LIMIT` | `14` | integer `0..100000` | Daily attempt cap on DeepSeek's own ledger |
| `DEEPSEEK_SEARCH_MONTHLY_LIMIT` | `420` | integer `0..1000000` | Monthly attempt cap on DeepSeek's own ledger |
| `DEEPSEEK_SEARCH_STATE_FILE` | `deepseek-search.json` beside `NEWS_SEARCH_STATE_FILE` | nonempty path | Independent DeepSeek budget ledger + raw cache |

A `0` daily or monthly limit blocks new provider requests while still allowing eligible cache hits. `DAILY_AI_NEWS_MAX_QUERIES` is obsolete. Configure these in the Node process environment used by CLI or Rivus Host (see [Rivus Plugin configuration](../development/rivus-plugin.md#configure-sources)), sharing one `NEWS_SEARCH_STATE_FILE` across all callers in a deployment. Never commit or package state files.

## Reservation, locking & failure behavior

`withBudget` (`src/acquisition/application/services/with-budget.ts`) and `src/acquisition/infra/repository/search-budget-file.ts` guard every budgeted search call:

- Under a short cross-process file lock, load/validate state, check cache and both caps, and atomically persist one reserved attempt before calling the provider outside the lock.
- Reservations are **never refunded** on provider failure, process exit, or uncacheable responses; retries reserve again. Identical concurrent requests in one Effect fiber tree share one in-flight `Deferred`; separate processes reserve independently on cache misses.
- Accounting uses the real current clock + `FEED_TIMEZONE_OFFSET` (not a historical `occurrence`). Monthly usage is the sum of persisted daily counters in the current local month; prior days are retained so clock rollbacks cannot reopen spent allowance.
- Invalid state, timezone mismatch, IO errors, or lock failures stop new searches without silently resetting counters or deleting locks.
- Local boundaries (`local_budget_exhausted`, `local_budget_state`, `query_deferred`) never trigger GLM or DeepSeek fallback. Exhausted budget is audited as skipped coverage, not "no news". After a Doubao `10406` quota circuit opens, later queries still check local state/cache without contacting Doubao.

## Raw cache & coverage

- Raw Doubao responses, validated Grok pages, and DeepSeek pages are cached (including valid empty responses); GLM, hybrid compositions, and editorial outputs are not.
- Cache keys encode provider identity (`grok://cli/v1/<model>` vs normalized HTTP URL), outgoing query, count, source policy, and calendar date range. A fresh entry satisfies a narrower date range it covers; the application still enforces the exact window and current relevance/authority/dedup rules.
- X account cache keys use normalized handle + hour-bucketed window bounds (`floor(since)` / `ceil(until)` to UTC hours) while filtering returned posts to exact `[since, until)`.
- Multi-account Grok sessions still reserve one budget slot per uncached account before launching the session and cache each validated account page individually. Cached `grok.costUsd`/token fields reflect the original fetch (`searchUsage.source=cache`).
- The 6-hour default TTL trades freshness for fewer requests. Cache reuse marks `sourceStatus: "partial"` with a freshness note and does not trigger GLM fallback or complementary search even if empty.

## DeepSeek fallback, supplement & separate ledger

DeepSeek uses an independent `SearchBudget` file (`DEEPSEEK_SEARCH_STATE_FILE`) with the same version-1 schema, so neither primary nor DeepSeek spending can exhaust the other's cap. Because the endpoint has no time-range parameter, every DeepSeek result is re-checked against the exact window (date-granular Beijing calendar days intersect the window), and results map to at most `authoritative` (score ≥ 3 on its 0–4 scale, never `official`). Daily AI X collection never uses DeepSeek.

- **Outage fallback (`NEWS_SEARCH_FALLBACK=deepseek`)**: wraps noon/evening primary (`grok`, `doubao`, `hybrid`, `combined`) for `news`/`authoritative` topics only. Activates on source outages (`network_error`, `http_429` after retry, HTTP 5xx, `invalid_response`, Grok CLI failures, Doubao `10406`); never activates on local budget/state errors or `official` topics. In `hybrid`/`combined`, GLM runs only if DeepSeek also fails, reacting to the primary error. Successful pages record `provider: "deepseek"` and `providerFallback.triggeredBy`.
- **Parallel supplement (`NEWS_SEARCH_SUPPLEMENT=deepseek`)**: runs DeepSeek in parallel with primary for queries defining `deepseek.queries` in `news-topics.json` (1 request per keyword, appending `after:<window start day>` and truncating keywords — never the operator — to 128 chars). Primary wins URL duplicates; per-source stats go in `mergedSources`. Queries deferred by the primary per-run cap (e.g., beyond `NEWS_GROK_MAX_QUERIES`) run on DeepSeek alone with `providerFallback.triggeredBy: "query_deferred"`. Auto-enables in Grok mode when `DEEPSEEK_API_KEY` is set and both `NEWS_SEARCH_SUPPLEMENT` and `NEWS_SEARCH_FALLBACK` are unset (opt out with `NEWS_SEARCH_SUPPLEMENT=`). Explicitly setting both fails the run. Size `DEEPSEEK_SEARCH_DAILY_LIMIT` to your keyword count (within cache TTL, evening reuses noon's same-day keyword cache).
- **Rollback**: old primary state files containing DeepSeek or Grok cache entries remain readable by current schemas; if rolling back to an older release without Grok support, remove only Grok cache entries while callers are stopped rather than resetting counters.

## Deployment & recovery

1. Stop scheduled and manual news callers before changing budget state or timezone.
2. Point `NEWS_SEARCH_STATE_FILE` at a persistent absolute path outside package directories (with lock/atomic-rename/fsync support) shared by all callers in the deployment.
3. Carry forward observed current-month attempts into version-1 `daily` counts (`timezoneOffset`, `daily`, `cache: {}`). Never deploy an empty ledger to erase prior usage or bypass an exhausted cap; use a conservative allowance (including `0`) if prior usage is uncertain.
4. Prefer mocked tests for validation; remember a live no-send trial still reserves attempts and writes cache.
5. On state or lock errors, stop callers and inspect before acting. Remove a stale lock only after verifying no owner process exists; restore from backup plus verified post-backup attempts rather than resetting to zero. Timezone changes require a deliberate stopped-state migration.
