# Business data and API history compatible boundary reinforcement design

## Target

This slice handles the historical compatibility logic in `main` that is still scattered across business portals, SQLite mappers, and runtime recovery paths. The goal is to have new requests and new writes use only canonical contracts, while keeping old data, old sessions, and old media evidence readable, recoverable, and auditable.

This slice is independent of theme images, theme tokens, theme CSS, and theme design documents. It starts from the business compatible closure of `origin/main` (migration header 178), does not modify the real user database, and does not delete historical tables or historical evidence.

## standard contract

- The canonical ID of the Runner is `pi`; `pi-coding-agent` is only recognized on historical input and read-only projection boundaries.
- The new contracts for permissions are `authorizationMode` and `workspaceAccessMode`. v2 writes only accept these two axes; `permissionMode` and `permissionPreset` are only handled by explicit v1 decoder and legacy response projections.
- Media new tasks are only created `jobs_v1`; `prompt_legacy`/`comfy_prompt_legacy_v1` are only used for existing evidence decoding, polling, recovery and auditing.
- Historical JSON snapshots, raw bytes and fingerprints of operational events and control-plane evidence are audit evidence and cannot be rewritten to display canonical IDs. Reading the mapper returns the canonical projection, and the storage layer retains the original value.
- Web API modules can only send canonical requests to the daemon; Web-only form state can be preserved, but compatible fields cannot be used directly as new sources for daemon DTOs.

## Current situation problem

1. The normalization of Runner alias has been distributed among multiple daemon parsers. Core mapper still has gaps in JSON snapshots, running events and control-plane data. It is easy for the same historical record to get different IDs on different pages.
2. Migration 178 is only responsible for the variable run binding of runner identity; the delegation instruction receipt schema uses migration 193. Historical JSON evidence is still preserved in raw bytes to avoid breaking audit/replay fingerprint invariants.
3. If the user input continuation is read directly using the normalized object to calculate the fingerprint, the historical evidence projection will be mistaken for the persistence source, resulting in inconsistent recovery verification.
4. The compatibility logic between the old permission field and the legacy media protocol does not have a unified "new write prohibited, old read allowed" boundary, and it is easy for new entries to write the old shape again.

## Reinforcement plan

### A. Single runner identity module

Added `@ling-stack/core` runner identity module, which provides:

- `normalizeRunnerId`: Request, mutable binding and new write usage;
- `normalizeRunnerIdsInSnapshot`: Use read-only projection, only traverse the identity field, and do not change the user text;
- canonical/legacy constants for use by daemons, cores, and tests.

Daemon parser, runner registry and Core mapper call this module uniformly to remove local string comparison.

### B. Separation of mutable data migration and immutable evidence projection

Existing runner migrations only normalize mutable operational bindings (scalar runner columns for teammate, work unit, attempt, continuation). Historical JSON snapshots, runtime events, control-plane data, and context snapshots are not overwritten in migrations; canonical IDs are projected by the mapper when read.

Migrations maintain transactions, are idempotent, and rollback on failure. Existing migration markers are not executed repeatedly; unknown runner IDs are not guessed or rewritten.

### C. continuation fingerprint maintains original text verification

Continuation reads retain both `storedValue` and `projectedValue`:

- Use `storedValue` to verify database fingerprint;
- Use `projectedValue` to check and return the association of the current schema;
- Any runner alias changes cannot change the hash of the original prepared input, nor can it be a new source of permissions for the second continuation.

### D. Permissions and Media Compatibility Boundaries

Keep existing v1 reads and history DTO projections, but pin v2's legacy field rejects, media legacy create rejects, and history evidence decoder tests into the unified regression suite. New business entries must pass the standard builder/parser and are not allowed to splice old fields on their own.

### E. Web DTO closing

This slice only repairs business entry dependencies: new API client requests use the v2 type of contracts; the Web-only form type of `apps/web/src/types.ts` continues to be retained. Deleting the complete compatible export port is a subsequent independent cutover and must wait until the production caller reaches zero and the versioned API release is completed.

## file boundaries

Modifications allowed:

- `packages/core/src/runner-ids.ts`, SQLite mapper/migration/store and corresponding tests;
- runner/parser/continuation boundaries and corresponding tests of `packages/daemon`;
- Required `packages/contracts`, `packages/api-client`, `apps/web/src/api` request types;
- This design and implementation plan document.

Modifications prohibited:

- `apps/web/public/themes/**`, theme CSS/token, theme image, theme acceptance screenshot;
- Theme design documents and theme branch business;
- Real user database, user authentication configuration and local service status.

## Acceptance invariants

- There is no `pi-coding-agent`, v2 permissions legacy field, or legacy media protocol present in the new write.
- The storage bytes and fingerprint of historical JSON remain unchanged; the canonical runner ID can be obtained by reading the API.
- Successful migration, repeated execution, and failure to update any row can be verified; no marker will be written on failure.
- v1 history reading is still successful; v2 old fields get stable error codes; historical media evidence can still be decoded.
- Business branch diffs do not contain theme resources or theme design files.
