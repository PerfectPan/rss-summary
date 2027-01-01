# Daily AI model discovery implementation

Status is accepted for implementation. Owner and reviewer are unconfirmed. The [paired spec](../specs/daily-ai-model-sources.md) defines S1–S4.

## Goals and choices

Daily AI currently joins non-paper industry sources with selected X authors. The Hub blog lists articles. A raw first page sorted by creation can cover only a fraction of a day and includes many empty repositories. Query the public Hugging Face models API once per collection, ordered by trending score, bounded to 200. This trades completeness for a bounded request and does not require a callback server or credentials. Popularity may lag a new release. The API has separate creation and modification timestamps but no first-public timestamp.

## Data flow and failure behavior

Keep the model catalog separate from first-party evidence. Decode only structured metadata, derive the public model link from the validated namespace and repository name, and identify the event as creation or update. Prefer creation within the half-open window. A later edit outside the window cannot move a creation out of it. The editor must distinguish catalog activity from a confirmed announcement. The source returns row counts and isolates transport or schema failures. Do not log response bodies. An explicit DAILY_AI_HF_MODELS=0 disables the extra network operation.

Use the shared industry registry for the verified openai/math Atom URL. Its other consumer, Frontier, sees the same feed. No change to personal RSS. Retain the existing X cache and quota accounting.

## Execution and verification

Preconditions are an isolated branch, the existing signing identity, validated public metadata, and an Atom response with commit links and timestamps.

1. S1 and S4. Update the default handles and both existing override tests. Register the Atom feed and assert its identity in the repository feed test.
2. S2 and S3. Add a scoped service under src/integrations and register its boundary. Test the response schema, mixed inputs, exact timestamps, duplicate handling, and source failures with injected HTTP responses.
3. S2 and S3. Join the catalog at collection, include source health in the tool and diagnostics, update editorial guidance and test the opt-out, fallback, and cached render paths. Review changed tool registration and phase fixtures.
4. Migrate stable guidance into configuration and architecture docs. Retire the paired design files. Validate with focused tests, a no-send read of the two public feeds, pnpm peers check, pnpm verify, repository hygiene, and local and remote signing checks.

## Validation ledger and recovery

Public source availability and Atom shape are confirmed. Implementation checks are pending. Stop delivery on failed local gates or unverified signatures. The new catalog can be disabled independently. Reverting the branch restores the previous defaults without a data migration. No rollout is part of this change.
