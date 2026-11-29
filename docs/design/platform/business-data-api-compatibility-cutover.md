# Business data and API history compatible closing design

> Maintenance instructions: The boundaries of runner history evidence and continuation fingerprints are determined by
> [Business Compatible Boundary Hardening Design](business-compatibility-boundary-hardening.md) supplementary constraints; this hardening document takes precedence over the earlier migration draft of this article.

## Purpose

This design handles historical business data and API compatibility logic in Ling Stack that are still on the production path. The goal is to allow new code to use only one set of canonical contracts, while retaining sufficient historical read, recovery, and audit capabilities to avoid deleting old fields that render existing workspaces, sessions, run records, or media evidence unreadable.

This design is independent of theme and UI style changes. The current SQLite migration head is 193. This round does not directly modify the user database. All data changes are completed through versioning and transactional migration.

## standard contract

### Permission settings

The canonical fields are:

- `authorizationMode`: `ask | smart | always`
- `workspaceAccessMode`: `read_only | workspace_write | full_access`

`permissionMode` and `permissionPreset` are old contracts. During the migration period, old values are allowed to be read and converted into canonical values; after the new client completes the switch, the old fields must no longer be written.

### Runner

The canonical Pi runner id is `pi`. `pi-coding-agent` represents historical aliases only. New records are write-only to `pi`, and historical records can be resolved via read-only aliases until migration is complete.

Mutable scalar bindings for units of work, attempts, teammates, and continuations can be written as `pi` in versioned migrations; historical JSON, prepare input, and evidence snapshots of run/runtime/control-plane/channel retain raw bytes and fingerprints, projected by read mappers into `pi`. Migrations cannot override immutable evidence in order to display canonical IDs.

### Media evidence

The new media task only generates the current protocol. The difference between `comfy_jobs_v1` and `comfy_prompt_legacy_v1` belongs to the external execution evidence format. The old protocol only retains read-only decoding and historical task recovery, and does not allow new tasks to select the old protocol.

### Web DTO

The only home for daemon wire types is `@ling-stack/contracts`, and the only client for request and response calls is `@ling-stack/api-client`. `apps/web/src/types.ts` can only be used as a re-export during the migration period and cannot continue to be a source of new business types.

### Theme storage

The browser theme IndexedDB/localStorage migration belongs to a separate client storage domain. It cannot be mixed in the same cutover with SQLite/API migrations, nor can user subject records be deleted due to cleaning up the business compatibility layer.

## Compatible boundary matrix

| Domain | Historical input | Current issue | Closing action | Delete threshold |
| --- | --- | --- | --- | --- |
| SQLite workspace settings | Old permission fields and new permission fields coexist | Store dual read and double write | 177 migration completes the specification field; then stops writing the old field | All supported clients complete API v2 switching |
| SQLite runner records | `pi-coding-agent`, old JSON snapshot | Runtime still requires alias | One-time normalized work unit, attempt, teammate and workflow configuration | Historical active task archive with zero old ids written |
| API settings | Both old and new permission fields are accepted by the parser | The old writing method can still enter the business layer | API v2 only accepts specification fields, the old writing method returns a stable migration error | Client matrix and old request rejection test are all green |
| Media evidence | `comfy_prompt_legacy_v1` | Old protocol still appears in evidence type | New task prohibits old protocol, historical evidence is read-only | Retention period ends and history export completed |
| Web DTO | `apps/web/src/types.ts` Re-export | New code can easily continue to rely on the compatibility layer | Migrate imports to contracts/api-client | The number of production callers is 0 |
| Theme browser storage | legacy localStorage keys, v1 package metadata | Old records may only have manifest | Record-level upgrades and explicit fixes | All history records completed upgrades and have recovery paths |

## Migration stage

### A. Inventory and freezing

First scan the real schema, the number of old fields, the number of old runner ids, the number of old media protocols and Web production callers. The inventory is read-only and does not automatically change the database. The scan results are saved to the test fixture as a migration input snapshot, without saving keys or media bodies.

### B. Data canonicalization

New SQLite migration 177:

1. Read `workspace_settings.settings_json` in a single transaction.
2. Missing canonical permission fields are deduced based on the old fields; if the canonical field already exists, the canonical field shall prevail.
3. All irrelevant settings are retained, the migration only changes the permissions fields.
4. The migration mark is written and must not be rewritten repeatedly upon repeated startup.
5. The old fields are still readable at this stage but are not used as a source of new values.

Runner records use independent migration slices, and the rewriting of runner alias and permission setting migration cannot be tied into the same transaction. This migration only handles mutable scalar binding; immutable JSON and evidence are not overridden in the migration.

### C. API cutover

Existing URLs are not changed. Add an explicit contract version field (`schemaVersion: 2`) to workspace settings and run/conversation permission requests, and enforce the following rules:

- v2 requests can only write `authorizationMode`, `workspaceAccessMode`;
- v1 requests can return canonical fields and old projections read-only within the migration window;
- v2 returns stable error `legacy_permission_fields_removed` when receiving old fields;
- Historical run snapshots, continuations and evidence are still decoded according to the old schema and are not rejected by API v2.

### D. Old write path closed

Web request builders, settings controller, automation, teammate direct message and daemon route parser all switch to the specification field. After confirming through source audit that there is no production caller and re-constructing the old field, delete the old field write branch; old field reads are only retained in the explicitly named history decoder.

### E. Runtime and evidence closing

After the migration is complete, the runner registry no longer exposes the old alias to the new settings list; the history reader can still map the old value to `pi`. The new task entry of the Media adapter is fixed `comfy_jobs_v1`: connection check, workflow trial run, session generation and media execution pre-check return `legacy_media_protocol_removed` when encountering `prompt_legacy`; persisted legacy handles still allow polling, recovery, cancellation and evidence decoding. The legacy decoder does not assume the responsibility of creating new tasks.

### F. DTO and client closing

Migrate Web API modules to `@ling-stack/api-client` and `@ling-stack/contracts` on a domain-by-domain basis, keeping request URL, error mapping, and `cwd` semantics unchanged. This round has completed the direct introduction of the daemon DTO of `apps/web/src/api/**`, and the form status is still of Web-only type; the compatible export of `types.ts` will be left until other production callers are cleared before being deleted.

## invariant

- History can only be normalized, not silently deleted or faked as successful.
- New writes cannot produce old fields, old runner ids, or legacy media protocols.
- If the migration fails, the transaction must be rolled back, and it can be safely tried again at the next startup.
- Read failures on legacy clients must be diagnosable migration errors and cannot silently overwrite user data with defaults.
- Migration does not change the meaning of permissions; combinations that cannot be losslessly deduced must be marked as `custom` or blocked for migration, and must not be guessed as full access.
- Topic storage, SQLite business data, and external media evidence have their own version numbers and rollback boundaries respectively.

## Acceptance conditions

1. After the old workspace settings fixture is migrated, only the specification fields will be added, and there will be no changes if the migration is repeated.
2. New API requests succeed, old API write requests get stable migration errors.
3. Old runner records, historical continuations and replays can still be read; the new mutable binding only saves `pi`, and the original fingerprint of the historical JSON remains unchanged.
4. legacy ComfyUI evidence is readable, and new media tasks do not generate legacy protocols.
5. Web API production sources no longer rely directly on DTO-compatible exports; remaining Web-only form states do not belong to daemon DTOs.
6. Topic history is upgraded or brought into an operational repair state and cannot be lost (standalone client slice, not a deliverable of this PR).
7. Core, Daemon, contracts, api-client, Web typecheck and related E2E all pass, and the PR only covers the scope of this branch.

## non-target

- Do not delete historical SQLite tables, run snapshots, continuations, or media evidence.
- Do not rewrite the daemon route and do not introduce the OpenAPI generator.
- Do not bring theme assets, visual tokens, or design documents into this branch.
- The real user database is not modified; real database migration is only performed on the release startup path and the backup/rollback policy is retained.
