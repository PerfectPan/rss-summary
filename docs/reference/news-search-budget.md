# News search budget

Daily AI's X account subscriptions, noon news, and evening news share one persistent request budget and raw response cache (`NEWS_SEARCH_STATE_FILE`). DeepSeek (fallback and parallel supplement) uses a separate ledger (`DEEPSEEK_SEARCH_STATE_FILE`) so its spending never affects the primary cap. Switching providers preserves the ledger and schedules.

## Request plan & provider pricing

- **Grok default**: 1 CLI attempt per configured X account (default list in [configuration.md](https://github.com/PerfectPan/rss-summary/blob/main/docs/reference/configuration.md)) + 1 noon + 1 evening per day before cache hits or manual runs. Limits count CLI attempts, not native X calls or dollar caps.
- **Doubao / hybrid / combined**: up to `NEWS_SEARCH_MAX_QUERIES` per noon and evening run; non-Grok defaults stay below Volcengine's [500 requests/month free allowance](https://docs.volcengine.com/docs/ark/agent-plan-personal-search?lang=zh) ([paid pricing](https://docs.volcengine.com/docs/87772/2272951): ¥0.020/request). Deployments mixing non-Grok news with Grok X accounts should set explicit shared `NEWS_SEARCH_*` limits so all callers enforce the same cap.
- **DeepSeek**: separate ledger ([pricing](https://api-docs.deepseek.com/guides/search/) $0.75 per 1,000 successful requests). Because the API may not bill failed calls while local accounting stays conservative, the ledger counts every reserved attempt.

`NEWS_SEARCH_COUNT_PER_QUERY` adjusts returned results per request and does not change request count. Other applications on the same provider account share the upstream allowance independently of this local cap.

## Configuration

Minimal budget & timeout defaults bundled in this package (full env reference lives in the repository's [Runtime Configuration Reference](https://github.com/PerfectPan/rss-summary/blob/main/docs/reference/configuration.md)):

| Variable | Default | Accepted values |
| --- | --- | --- |
| `NEWS_SEARCH_MAX_QUERIES` / `NEWS_GROK_MAX_QUERIES` | `4` / `1` | `1..32` / `1..8` (noon/evening) |
| `NEWS_SEARCH_COUNT_PER_QUERY` / `NEWS_SEARCH_TIMEOUT_MS` | `10` / `15000` | `1..50` / `1000..60000` ms (non-Grok) |
| `NEWS_SEARCH_DAILY_LIMIT` / `NEWS_SEARCH_MONTHLY_LIMIT` | Grok `12`/`360`; other `14`/`420` | `0..100000` / `0..1000000` |
| `NEWS_SEARCH_CACHE_TTL_MINUTES` | `360` | `0..43200` (`0` disables reuse) |
| `NEWS_SEARCH_STATE_FILE` / `FEED_TIMEZONE_OFFSET` | `.state/news-search.json` / `+08:00` | persistent absolute path / fixed offset |
| `NEWS_SEARCH_FALLBACK` / `NEWS_SEARCH_SUPPLEMENT` | unset (Grok auto-enables supplement if `DEEPSEEK_API_KEY` non-empty) | `deepseek` or empty (requires non-empty `DEEPSEEK_API_KEY`; mutually exclusive; empty fallback does not disable auto-supplement) |
| `DEEPSEEK_SEARCH_DAILY_LIMIT` / `DEEPSEEK_SEARCH_MONTHLY_LIMIT` | `14` / `420` | `0..100000` / `0..1000000` (own ledger) |
| `DEEPSEEK_SEARCH_TIMEOUT_MS` / `DEEPSEEK_SEARCH_STATE_FILE` | `15000` / sibling `deepseek-search.json` | `1000..60000` ms / path |

Key rules:

- A `0` daily or monthly limit blocks new provider requests while still allowing eligible cache hits; `DAILY_AI_NEWS_MAX_QUERIES` is obsolete.
- Invalid values for `NEWS_SEARCH_FALLBACK` / `NEWS_SEARCH_SUPPLEMENT`, or setting both together, fail the run.
- Share one persistent `NEWS_SEARCH_STATE_FILE` across all callers in a deployment (see [Rivus Plugin configuration](../development/rivus-plugin.md#configure-sources)); never commit or package state files.

## Reservation, locking & failure behavior

`withBudget` (`src/acquisition/application/services/with-budget.ts`) and `src/acquisition/infra/repository/search-budget-file.ts` guard every budgeted search call:

- Under a short cross-process file lock, load/validate state, check cache and both caps, and atomically persist one reserved attempt before calling the provider outside the lock.
- Reservations are **never refunded** on provider failure, process exit, or uncacheable responses; retries reserve again. Identical concurrent requests in one Effect fiber tree share one in-flight `Deferred`; separate processes reserve independently on cache misses.
- Accounting uses the real current clock + `FEED_TIMEZONE_OFFSET` (not a historical `occurrence`). Monthly usage sums persisted daily counters in the current local month; prior days stay retained so clock rollbacks cannot reopen spent allowance.
- Invalid state, timezone mismatch, IO errors, or lock failures stop new searches without silently resetting counters or deleting locks.
- Local boundaries (`local_budget_exhausted`, `local_budget_state`, `query_deferred`) never trigger GLM or DeepSeek fallback. Exhausted budget is audited as skipped coverage, not "no news". After a Doubao `10406` quota circuit opens, later queries still check local state/cache without contacting Doubao.

## Raw cache & coverage

- Raw Doubao responses, validated Grok pages, and DeepSeek pages are cached (including valid empty responses); GLM, hybrid compositions, and editorial outputs are not.
- Cache keys encode provider identity (`grok://cli/v1/<model>` vs normalized HTTP URL), outgoing query, count, source policy, calendar date range, and (when present) exact `window` (`since`/`until`). A fresh entry (`0 <= age < TTL`) matches only when provider, query, count, source policy, and exact `window.since`/`window.until` are identical and its `[sinceDay, day]` range covers the requested days; the application still enforces the exact window and current relevance/authority/dedup rules. Because `grok` mode sets `window` on news requests (and DeepSeek supplement inherits it), noon (`00:00–12:30`) and evening (`12:30–19:00`) have different windows and never share cache; even without `window`, default 12:30 → 19:00 schedules are 390 min apart, exceeding the default 360 min TTL.
- X account cache keys use normalized handle + hour-bucketed window bounds (`floor(since)` / `ceil(until)` to UTC hours) while filtering returned posts to exact `[since, until)`.
- Multi-account Grok sessions reserve one budget slot per uncached account before launching the session and cache each validated account page individually. Cached `grok.costUsd`/token fields reflect the original fetch (`searchUsage.source=cache`).
- Cache reuse trades freshness for fewer requests, marks `sourceStatus: "partial"` with a freshness note, and never triggers GLM fallback or complementary search even if empty.

## DeepSeek fallback, supplement & separate ledger

DeepSeek uses an independent version-1 `SearchBudget` file (`DEEPSEEK_SEARCH_STATE_FILE`). Because the endpoint has no time-range parameter, every DeepSeek result is re-checked against the exact window (date-granular Beijing calendar days intersect the window), and results map to at most `authoritative` (score ≥ 3 on its 0–4 scale, never `official`). Daily AI X collection never uses DeepSeek.

- **Outage fallback (`NEWS_SEARCH_FALLBACK=deepseek`)**: wraps noon/evening primary (`grok`, `doubao`, `hybrid`, `combined`) for `news`/`authoritative` topics only. Activates on source outages (`network_error`, `http_429` after retry, HTTP 5xx, `invalid_response`, Grok CLI failures, Doubao `10406`); never activates on local budget/state errors or `official` topics. In `hybrid`/`combined`, DeepSeek handles the outage first (if it also fails, GLM reacts to the primary error); even after a non-cached DeepSeek fallback succeeds, GLM still runs when `glm` config and budget allow in `combined` mode or when `hybrid` yields no eligible results. Successful pages record `providerFallback.triggeredBy` and `provider: "deepseek"` (or `"mixed"` when GLM also runs).
- **Parallel supplement (`NEWS_SEARCH_SUPPLEMENT=deepseek`)**: runs DeepSeek in parallel with primary only for `news`/`authoritative` topics whose query defines `deepseek.queries` in `news-topics.json` (`official` topics never supplement; 1 request per keyword, appending `after:<window start day>` and truncating keywords — never the operator — to 128 chars). Primary wins URL duplicates; per-source stats go in `mergedSources`. Queries deferred by the primary per-run cap run on DeepSeek alone with `providerFallback.triggeredBy: "query_deferred"`. Size `DEEPSEEK_SEARCH_DAILY_LIMIT` without assuming noon→evening cache reuse (under default `grok` mode supplement inherits the exact edition `window`, and default 12:30/19:00 schedules are 390 min apart > default 360 min TTL; reuse occurs only when window bounds match and age stays within TTL).
- **Rollback**: old primary state files containing DeepSeek or Grok cache entries remain readable by current schemas; when rolling back to an older release without Grok support, remove only Grok cache entries while callers are stopped rather than resetting counters.

## Deployment & recovery

1. Stop scheduled and manual news callers before changing budget state or timezone.
2. Point `NEWS_SEARCH_STATE_FILE` at a persistent absolute path outside package directories (supporting locks, atomic rename, and `fsync`) shared by all callers.
3. Carry forward observed current-month attempts into version-1 state (`timezoneOffset`, `daily` mapping `YYYY-MM-DD` to nonnegative integers, `cache: {}`). Never deploy an empty ledger to erase prior usage or bypass an exhausted cap; use a conservative allowance (including `0`) if prior usage is uncertain.
4. Prefer mocked tests for validation; a live no-send trial still reserves attempts and writes cache.
5. On state or lock errors, stop callers and inspect first. Remove a stale lock only after verifying no owner process exists; restore from backup plus verified post-backup attempts rather than resetting to zero. If counts cannot be reconstructed reliably, leave search blocked and report the missing accounting evidence. Timezone changes require a deliberate stopped-state migration. Resume callers only after verifying the ledger state, `FEED_TIMEZONE_OFFSET`, and persistent path.
