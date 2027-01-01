# Daily AI model discovery

## Status

Accepted for implementation. See the [plan](../plans/daily-ai-model-sources.md).

## Scope and behavior

Readers need model repositories, engineering updates, and first-party statements that do not appear on a vendor blog. Daily AI still covers the preceding 24 hours and leaves selection to the editor. The source of a claim must remain visible. A repository edit alone cannot establish a launch, a license, or a weight release.

## Acceptance examples

- S1. Given no X override, collecting queries the existing subscriptions plus SpaceXSI and elonmusk once each. An explicit list still replaces the defaults and an empty list disables X. Verify in the configuration and Daily AI flow tests.
- S2. Given public model entries from several publishers, collecting includes in-window creations and updates with distinct labels, evidence links, and catalog attribution. It excludes private, disabled, malformed, duplicate, and out-of-window rows. Test both window endpoints and a repository created before the window.
- S3. Given a malformed model response or an outage, collecting reports a source failure and keeps other usable evidence. A disabled model source performs no request. An empty selection remains valid. Verify in the source, product, and tool tests.
- S4. Given the bundled source list, collecting also accepts dated main-branch math commits through their public Atom feed. Explicit source catalogs keep their existing semantics. Verify the feed registry and the public Atom response.

## Compatibility

Keep the delivery format, X budget rules, and existing source configuration. Do not subscribe to pages without verified feeds or automate account sign-in. No new disk state, broad search, automatic delivery, or scheduling changes.
