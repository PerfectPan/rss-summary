# RFC: Official Web Page Sources

Status: implemented
Date: 2026-08-13

## Motivation

Some first-party vendors publish important updates on a News or Changelog page without exposing
RSS or Atom. Treating `/news` as a universal feed is not viable: the path is conventional rather
than standardized, HTML structures differ, some pages need JavaScript, and some sites prohibit or
block automated collection. The frontier and Daily AI products still need a bounded way to consume
eligible first-party pages without weakening provenance or silently reporting an empty source.

## Decision

Keep RSS/Atom as the preferred source. Add an explicit `page` industry source for an official,
server-rendered listing page when all of these are true:

- the site's automation policy permits access and the production Node client can fetch the page;
- each update has a same-origin link under a configured path prefix;
- the listing exposes a machine-readable `<time datetime>` or an unambiguous English or Chinese calendar date;
- a live dry-run proves titles, timestamps, source health, filtering, and final candidates.

The adapter fetches one configured page, retries only transient network failures, HTTP 429, and
HTTP 5xx responses, and extracts only dated same-origin links under `pathPrefixes`. Extraction in
`src/integrations/web-page/sites.ts` checks a small hostname-matched site adapter list first and
delegates to the matching site adapter when present; all other pages fall through to the generic
extractor in `src/integrations/web-page/dto.ts`, which stays site-agnostic. It normalizes
them into `ActivityCard` values with `source: "web"`; the existing time window, ranking, only-new
state, rendering, evidence, and audit pipeline remains unchanged. Zero valid entries is a source
failure, not a healthy empty result, because it usually means the page structure drifted.

Example:

```json
{
  "type": "page",
  "name": "Vendor News",
  "url": "https://vendor.example/news",
  "pathPrefixes": ["/news/"],
  "tags": ["Articles", "News"]
}
```

## Boundaries

- Personal `feeds.json` remains RSS/Atom-only and continues to use `rss-summary feeds`.
- `industry-feeds.json` is the curated first-party source registry and may contain RSS/Atom entries
  or explicit `page` entries.
- Page sources do not run a browser, execute site JavaScript, crawl article bodies, follow external
  links, guess `/news`, or use Sitemap `lastmod` as a publication timestamp.
- A blocked page is not bypassed with a browser-like identity or a proxy feed. xAI returned HTTP 403
  to the production Node client and `ai.meta.com` restricts automated collection in its robots
  notice, so neither is included; Meta model and research announcements are covered via
  `https://research.meta.ai/`, whose `robots.txt` explicitly permits `User-Agent: *`.
- Domestic vendor sites that render listings only via client-side SPAs or block direct automated
  fetches (ByteDance Seed, Tencent Hunyuan, StepFun, Xiaomi MiMo) remain excluded rather than
  introducing headless browsing or fragile workarounds.

## Sources

- Anthropic News: `https://www.anthropic.com/news`, articles under `/news/` plus single-segment
  root-level flagship announcements (e.g. `/claude-opus-5-6-and-sonnet-5-6`) explicitly listed in
  `data-listing-row` rows. Multi-segment paths belonging to other sections (`/research/`,
  `/engineering/`) and links outside listing rows stay excluded.
- Anthropic Research: `https://www.anthropic.com/research`, articles under `/research/`.
  Newly published entries can appear only inside Next.js `self.__next_f.push(...)` RSC script
  payloads under `"featured":{"kind":"articles","articles":[...]}` before entering the listing
  DOM rows. `src/integrations/web-page/anthropic.ts` decodes those script payloads, validates
  each entry's URL with the same section-prefix check as DOM rows (rejecting cross-section links
  such as `/news/...` or `/science` on `/research`), and appends only URLs absent from the DOM so
  DOM titles and summaries always take precedence.
- Anthropic Alignment: `https://alignment.anthropic.com/reports/`, reports under `/reports/`.
  Handled by the dedicated `alignment.anthropic.com` site adapter
  (`src/integrations/web-page/anthropic-alignment.ts`). Each `a.note[href]` card uses a relative
  report slug, an `h3` title (falling back to the first heading), a `.description` summary, and a
  `.meta` date such as `Published December 22nd, 2026`; the adapter strips the optional `Published`
  prefix and ordinal suffixes (`st|nd|rd|th`) before normalizing the date and falls through to
  generic extraction on non-`/reports/` paths.
- Anthropic Engineering: `https://www.anthropic.com/engineering`, articles under `/research/`
  or `/engineering/`. The listing URL stays distinct from Anthropic Research.
  All three Anthropic listings put the date outside the headline link, so they are handled by
  the dedicated `www.anthropic.com` site adapter (`src/integrations/web-page/anthropic.ts`). Within
  each `data-listing-row`, a single `time` belongs to the one distinct linked `h3` URL; a `<time>`
  inside the link still takes precedence, with the row date filling in only when missing.
  The News layout repeats that headline in its expanded view. Category and team links
  can share a configured path prefix, so they cannot establish a headline or inherit its date.
- Cursor Changelog: `https://cursor.com/changelog`, entries under `/changelog/`.
- Cursor Blog: `https://cursor.com/blog`, entries under `/blog/`.
- Framer Blog: `https://www.framer.com/blog/`, entries under `/blog/`. Cards put the title in an
  `<h5>`, so the heading selector covers `h5`/`h6`, and they repeat category and author as short
  unpunctuated paragraphs, which `isDescription` drops: a card without a description reports no
  summary instead of one built from its labels.
- Claude Resources: `https://claude.com/resources/articles`, entries under `/resources/articles/`.
  Cards print the date as plain text (`Nov 10, 2026`) in a `<span>` and use no `<time>` element at
  all, so extraction falls back to the first descendant whose entire text is one calendar date. A
  headline or sentence that merely mentions a date does not count, and a card that declares no date
  is still skipped rather than given an invented one.
- OpenAI Misalignment Reports: `https://openai.com/safety-alignment/misalignment-reports/`, reports
  under `/safety-alignment/misalignment-reports/`. Each card lists multiple timestamps (`Incident date`,
  `Discovered`, `First posted`, `Last updated`), so it is handled by the dedicated `openai.com` site
  adapter (`src/integrations/web-page/openai.ts`). It uses only the `<time>` under a `First posted:`
  label (never falling back to other dates), skips the listing index URL itself, reads the title from
  `.text-h5` (or the first heading), and deduplicates by canonical URL. Other `openai.com` paths fall
  back to generic extraction.
- Antigravity Changelog: `https://antigravity.google/docs/changelog/`, releases under `/releases`.
  Handled by the dedicated `antigravity.google` site adapter
  (`src/integrations/web-page/antigravity.ts`). It walks `article.rn-row.release-entry` rows across
  product panels (`panel-hub`, `panel-cli`, `panel-ide`, or panel `h2`), skips `.rn-model-card` rows
  that duplicate blog announcements, preserves query parameters (`tab` and `version`) while stripping
  hashes so each release keeps a unique URL, and prefixes titles with the product label and version.
  Other `antigravity.google` paths fall back to generic extraction.
- Meta AI Research: `https://research.meta.ai/`, articles under `/blog/`. Its `robots.txt` allows
  automated access (`User-Agent: *` / `Allow: /`) and the page server-renders `/blog/<slug>` links
  with ISO `<time dateTime>` elements, so generic extraction handles it directly without a custom
  adapter (`ai.meta.com` remains excluded).
- Kimi Blog: `https://www.kimi.ai/blog`, entries under `/blog/`. Handled by the dedicated
  `www.kimi.ai` site adapter (`src/integrations/web-page/kimi.ts`). Blog cards render an empty
  stretched overlay link (`a[href][aria-label]`) alongside sibling date elements inside the card
  container, so the adapter inspects each matching overlay anchor's parent card for `<time>` or a
  bare calendar date, uses `aria-label` (falling back to a heading) as the title, keeps prose
  summaries when present, skips undated navigation links, and falls through to generic extraction
  on non-`/blog` paths.
- MiniMax Blog: `https://www.minimax.io/blog`, entries under `/blog/`. Server-rendered links and
  dates are handled directly by generic extraction without a custom adapter.
- DeepSeek News: `https://www.deepseek.com/news/`, entries under `/news/`. Cards print bare Chinese
  calendar dates (e.g. `2026 年 9 月 10 日`), which `src/integrations/web-page/dto.ts` now supports
  in both `normalizedDate` and `isBareDate` so generic extraction handles it directly without a
  custom adapter.
- DeepSeek API Updates: `https://api-docs.deepseek.com/updates/`, entries under `/updates` or
  `/news/`. Handled by the dedicated `api-docs.deepseek.com` site adapter
  (`src/integrations/web-page/deepseek.ts`). It reads `article h2` date headings (`Date: YYYY-MM-DD`
  or `id="date-YYYY-MM-DD"`), iterates following `h3` release headings until the next `h2`, strips
  zero-width spaces and trailing `#`, prefers a same-origin `/news/` link inside the section when
  present (falling back to `${listingUrl}/#${id}`), collects paragraph summaries up to the next
  heading, and falls through to generic extraction on non-`/updates/` paths.
- Z.AI Release Notes: `https://docs.z.ai/release-notes/new-released`, entries under `/guides/`.
  Handled by the dedicated `docs.z.ai` site adapter (`src/integrations/web-page/zai.ts`). It parses
  Mintlify `.update-container[id]` blocks using `[data-component-part="update-label"]` (or the
  container `id`) for the date, `[data-component-part="update-description"]` for the title, the
  first same-origin `/guides/` link in `[data-component-part="update-content"]` as the canonical
  URL, and top-level `li`/`span[data-as="p"]`/`p` nodes for a non-duplicated summary, falling
  through to generic extraction on other paths.
- Baidu ERNIE Research: `https://ernie.baidu.com/research/`, entries under `/research/posts/` or
  `/release/`. Server-rendered links and dates are handled directly by generic extraction without
  a custom adapter.

These listing routes allow automated access in their robots policies. Production-client and CLI
dry-run checks cover dated links, canonical URLs and source health. Blog card titles omit author and
reading-time labels. Changelog paragraphs are retained only when the enclosing article identifies
one update, so summaries cannot borrow a neighboring entry's changes. Framer serves `/blog` with a
308 to `/blog/` and answers `/blog/<slug>` with a 404, so the registered URL keeps its trailing slash
and article links resolve under `/blog/`. xAI remains excluded while its direct fetch returns HTTP
403.

## Operational Consequences

The source audit reports `kind: "web-page"`, item count, and any fetch/parser error. Page markup may
change, so a failed source should be investigated as parser drift before changing ranking or time
filters. Adding another page source requires browser policy inspection, a production-client fetch,
fixture coverage when a new markup shape appears, and a real CLI dry-run.
