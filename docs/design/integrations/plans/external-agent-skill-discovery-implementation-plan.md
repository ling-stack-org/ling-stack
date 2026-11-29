# Share `.agents/skills` Option A Implementation Plan

Status: Implementing (2026-10-27). Core root resolution, boundary guard, daemon preview/publish, contracts
The warning code, API client, daemon API test and Skill Library component (not submitted) are already in the working tree;
UI testing/browser acceptance and release evidence grading are still to be completed. All changes have not been committed and no PR has been created.
Owner: Skill source sync and Skill Library maintainers
Date: 2026-10-27
Last verified: 2026-10-27 against Main `77a2a859` plus the uncommitted shared-source slice
Behavioral contract (single source of truth):
[External Agent Skill Discovery And Adoption](../external-agent-skill-discovery.md)
Code anchors: `packages/core/src/skill-source-sync.ts`, `packages/core/src/skill-types.ts`,
`packages/daemon/src/features/skills/routes.ts`, `packages/daemon/src/features/skills/schemas.ts`,
`packages/contracts/src/skills.ts`, `packages/api-client/src/endpoints/skills.ts`,
`apps/web/src/features/settings/skill-library-view-models.ts`

## 0. Goal and Definition of Accomplishment

Delivery Plan A: Automatically discover `<workspace>/.agents/skills` and `~/.agents/skills`, and only generate reviewable candidates;
Published only after the user explicitly selects and confirms it in the Skill Library; published items are the user's own skills and source snapshot;
The release itself is not bound to teammate, does not change tools/approvals, and does not automatically enter the runtime. The official P16/gstack link remains independent.

Definition of completion (delivery is considered only when all are met):

- The acceptance criteria in the design contract all pass, or there are clearly documented non-blocking exceptions;
- `node scripts/check-markdown-links.mjs` passes;
- The focused tests and typecheck/build of the core, daemon, API client, and web are executed by the implementation owner and the certificate is retained;
- Complete the three-state screenshot acceptance of candidate, confirmation, and published on the existing DSH Web GUI;
- P16 official source return passed: the official status/apply behavior remains unchanged, and the shared operation does not affect official subscriptions and snapshots;
- Screenshots/tests on the local dirty worktree are only registered as exploratory evidence and do not pose as candidates or officially released evidence (see §10).

## 1. Current implementation baseline (existing, not submitted)

| Layer | Location | Behavior | Test |
|---|---|---|---|
| Core root analysis | `packages/core/src/skill-source-sync.ts:54-58,155-185` | `SHARED_AGENTS_SKILL_SOURCE_ROOT_IDS`; `resolveSharedAgentsSkillSourceRoots()` is only derived from workspace cwd and `os.homedir()`, only existing directories are retained, project priority, same directory deduplication | `packages/core/test/skill-source-shared-roots.test.mjs` (5 use cases) |
| Core Preview Guard | `packages/core/src/skill-source-sync.ts:64-70,235-296,1003-1006` | `snapshotSourceRoots` only compares snapshots in root; `allowManagedSkillIdMatching:false` determines the builtin/gstack/workspace target as `blocked` and appends the error level `skill_id_conflict`; no definitionPreview | Tested and followed by daemon API core use case coverage |
| Warning code | `packages/core/src/skill-types.ts:61-65` | Added `skill_id_conflict` warning code | — |
| daemon routing | `packages/daemon/src/features/skills/routes.ts:302-345` | `POST /skills/sync/shared/preview`, `POST /skills/sync/shared/publish`; publish `enforceAutoSafePolicy:false` and pack `shared-skill-source-sync` | `packages/daemon/test/shared-skill-source-scan-api.test.mjs` (3 use cases) |
| daemon preview construction | `packages/daemon/src/features/skills/routes.ts:1464-1490` | Fixed roots; pass in `snapshotSourceRoots: roots` and `allowManagedSkillIdMatching:false` | Same as above |
| Publish parameterization | `packages/daemon/src/features/skills/routes.ts:1490-1570` | Extract `pack` (source/packId/name/description) and `enforceAutoSafePolicy`; gstack call keeps default value | Official synchronization of existing tests |
| Request parsing | `packages/daemon/src/features/skills/schemas.ts:74-90,836-870` | `parseSharedSkillSourceScanRequest` / `parseSharedSkillSourcePublishRequest`; Unknown fields are ignored, `selectedSkillIds` is not empty, `allowNewSkills` defaults to false, `publishArtifacts` defaults to true | daemon API test |
| Routing admission | `packages/daemon/src/server/router.ts:1339-1340` | Two paths are added to the skill routing whitelist | — |
| contract | `packages/contracts/src/skills.ts:131-134,1318-1347` | `SharedSkillSourceScan/PublishRequest/Response`; `skill_id_conflict` is aligned with core | — |
| API client | `packages/api-client/src/endpoints/skills.ts:174-189` | `previewSharedSkillSources` / `publishSharedSkillSources` | — |
| Web wiring | `apps/web/src/api/skills.ts:122-127`; `apps/web/src/features/settings/skill-library-view-models.ts:3`; `SkillLibraryNavigation.tsx`; `SkillLibrarySettingsPanel.tsx` | API packaging, `"local"` partition, navigation and panel mounting (not submitted) | To be added |
| UI components | `apps/web/src/features/settings/SharedSkillSourcesSection.tsx`, `shared-skill-sources-model.ts`, `apps/web/e2e/shared-skill-sources.spec.ts` | Partition 4, candidate list, details/confirmation, ignore, path desensitization (not submitted) | To be completed (component testing/e2e) |

Key behaviors already overridden by `packages/daemon/test/shared-skill-source-scan-api.test.mjs`:

- New candidate `new` → 409 without `allowNewSkills` → published after explicit confirmation;
- Publish product's `sourceKind`, `upstreamName`, pack, artifacts (`SKILL.md`, `references/*`);
- Rescan `unchanged`, modify the source file to `drifted` and diff contains `sourceChecksum`;
- `includeProjectRoot:false` / `includeUserRoot:false` and user root detection;
- Injecting `skillRoots`/`gstackRepoRoots`/`codexSkillRoots`/`roots` in the request will not expand the scanning range;
- When there is no shared directory, an empty preview is returned instead of an error;
- After shared is released, the official `/skills/sync/gstack/status` is still `ready` and has no revision.

## 2. External contracts (according to current implementation)

### 2.1 Endpoint

| method | path | request | response |
|---|---|---|---|
| POST | `/skills/sync/shared/preview?cwd=` | `includeProjectRoot?`, `includeUserRoot?`, `includeSkillIds?`, `excludeSkillIds?`, `maxSourceBytes?` | `{ cwd, scannedAt, preview: SkillSourceSyncPreviewReport }` |
| POST | `/skills/sync/shared/publish?cwd=` | The above fields + `selectedSkillIds` (required and not empty), `allowNewSkills?` (default false), `publishArtifacts?` (default true) | `{ cwd, publishedAt, preview, skills, snapshots, artifacts }` |

Neither endpoint accepts a source root, path, repository, or connection configuration; roots are always represented by the daemon from `cwd` with the runtime
home derived. `cwd` query parameters are required; non-POST returns 405; non-skill routing does not enter this handler.

### 2.2 Release verification sequence and errors

1. The selected id must exist in the current preview: `400 skill_source_sync_selection_not_found`;
2. `missing`/`orphaned`/`blocked` (including `skill_id_conflict`) cannot be published:
   `409 skill_source_sync_not_publishable`;
3. Semantic diff has error: `409 skill_source_sync_semantic_error`;
4. The selected set contains `new` and `allowNewSkills !== true`:
   `409 skill_source_sync_new_skills_require_confirmation`;
5. Missing definition preview: `409 skill_source_sync_missing_definition`;
6. `enforceAutoSafePolicy:false`: Shared explicit releases are not rejected by the `auto-safe` whitelist. This mode is still official
   Automation semantics, shared has no automation entry, so explicit manual publishing should not be blocked by it;
7. Publishing is completed in a single transaction; rollback on failure does not result in partial writes.

`skill_id_conflict` is an error level warning (`packages/core/src/skill-source-sync.ts:285-296`),
Appears in the record's `warnings` rather than as a separate blocked reason field; the UI must show this as the blocking reason.

### 2.3 Data and provenance

- No new database tables are added; ignore is the client workspace level status (see §4.3).
- Newly released skills: `source: "skill-directory"`, `packId: "shared-skill-source-sync"`, pack name
  **Shared .agents skills**; Definition of `definitionPreview` from preview.
- Snapshot: `sourceKind: "workspace-skill-directory"`, `upstreamName`/`upstreamSkillPath` from
  shared root; raw `SKILL.md` is subject to the existing snapshot byte limit; artifacts only combine `references/` with
  `agents/openai.yaml` is included in the runtime. The script/assets are only used for review evidence and are not executed.
- Update: only archive the old published snapshot and write the new snapshot; do not overwrite the ones edited by the user
  `SkillDefinition` (consistent with [Skill Editing And Revision](../../agents/skill-editing-and-revision.md)).
- Official isolation: shared preview only compares snapshots within shared roots; shared publishing does not write official subscriptions or refresh the official cache.
  Do not write the `gstack` registry entry.

## 3. Remaining work (by priority)

### P0-A contract type alignment (completed 2026-10-27)

- `packages/contracts/src/skills.ts:133` already contains `skill_id_conflict`, which is the same as
  `packages/core/src/skill-types.ts:65` alignment.
- It is still recommended to add a type/serialization assertion test to prevent subsequent warning codes from drifting again; `SkillSourceSyncRecordState`,
  `SkillSourceScanRoot`, `SkillSourceSyncPreviewReport` No need to add new fields.

Completion criteria: The core/daemon test is passed, and the web can provide special copywriting for blocked records (UI acceptance is still P0-B).

### P0-B Skill Library interface (skills-ui owner)

- Partition 4 **Local skill folders**: `SkillLibrarySectionId` already contains `"local"`; navigation order
  My skills → Local skill folders → AI evolution → Built-in skills; enter Skill Library and still default
  My skills, don't write localStorage to remember the partition.
- Data controller: `previewSharedSkillSources(cwd,{})` is called when entering a partition or clicking **Refresh**;
  A retryable error is displayed if the request fails; the shared preview and `/skills` registry are refreshed after successful publishing.
- Candidate table: grouped by root (Workspace/Home + `.agents/skills` tag); column `Skill/State/
  Source / Updated / Actions`; the selection box is only enabled for publishable records; see the design document for status mapping.
- Details: status reasons, warnings (including `skill_id_conflict`), front matter/agent metadata, drift diff,
  Reference file list (path/kind/size), bounded source code preview. Disable rendering `roots[].rootPath` or
  `record.sourcePath` absolute path; use `sourceRootId` + `upstreamSkillPath` to generate relative display.
- Publish confirmation: Click **Publish selected** to pop up a confirmation box listing the skill names that will be created/updated; only if the selection contains `new`
  When `allowNewSkills` is set to true; `publishArtifacts` is passed true; blocked/unchanged is not optional.
  409 error mapping product copy by code (especially `skill_source_sync_new_skills_require_confirmation` and
  `skill_source_sync_not_publishable`).
- User perception after release: toast description "has been released to My skills; binding teammate still needs to be done separately", no automatic jump,
  Not automatically bound.
- Empty state: Displays the checked safe location and creation method when neither directory exists; does not display the absolute path.
- badge: Operable numbers that can only come from the latest preview of this session (new + drifted, exclude ignored/blocked/
  unchanged); no numbers are displayed when there is no preview, and background scanning is not introduced.

Completion criteria: UI can complete scan → inspect → confirm → publish → see entries in My skills in the main process;
No absolute path leakage; no automatic publishing of paths.

### P0-C ignore/restore (client)

- Storage: workspace-level localStorage, key recommended
  `ling-stack.skill-library.shared-ignored.v1:<cwd>`, value is `"<rootId>:<skillId>"` array;
  Switching workspace does not string data; when privacy mode/quota fails, it degrades to the memory state of this session and does not block the main process.
- Semantics: Only non-adopted records are allowed to be ignored; ignored is hidden by default, not included in the badge, and cannot be published optionally;
  **Show ignored** can be viewed and restored; refresh/restart will still take effect; skill/snapshot will not be deleted.
- Security boundary: ignore is not a server-side management field; clearing the site data will restore it, and the daemon will not read this status.

Completion criteria: Ignore/revert to normal and retained across refreshes; adopted skills can only be archived/deleted through My skills;
blocked records can be ignored.

### P0-D daemon test completion

The current daemon test covers the main path and needs to be supplemented:

1. `skill_id_conflict`: Put a builtin/gstack skill with the same name in the registry, and share the preview record as
   `blocked` and warnings contain error level `skill_id_conflict`; 409 when publish is selected.
2. Official snapshot isolation: Preset an official gstack source snapshot (or simulated snapshot), and the shared preview must not delete it
   Marked as `missing`/`drifted`.
3. `missing`: Delete the shared directory after publishing and rescan to `missing`. The registry and snapshot are still there.
4. auto-safe: When the workspace policy is set to `auto-safe`, explicit shared publish can still succeed (verify
   `enforceAutoSafePolicy:false`), and does not go through the `approvedRootIds` whitelist.
5. The path cannot be injected: there is already a test covering roots injection, you can add a `sourcePath` to forge the body field to be ignored.
6. Audit: Release produces `source_publish` control-plane events (assertable event count/type).
7. Atomicity: When one record in the batch is blocked, the entire batch is 409 without any writing.

Completion criteria: New tests are all green; existing tests on official gstack do not return.

### P0-E i18n and copywriting

- `apps/web/src/i18n/locales/*.ts` for en-US and zh-CN New key: `Local skill folders`,
  `Local skill folder`, `This folder belongs to another agent tool. Ling only reads it.`,
  `Nothing here is available to teammates until you publish it.`, `Publish selected`,
  `Update available`, `Up to date`, `Source missing`, `Ignore`, `Restore`, `Show ignored`,
  `Blocked`, `This skill uses an id reserved by a built-in or official skill.`, etc.
- If the repository requires synchronization of `packages/localization/catalogs/en-US.json` / `zh-CN.json`, follow the existing i18n
  The process is to add the directory and run `corepack pnpm check:i18n`; other locales follow the existing translation/rollback process and do not manually change the generated product.
- Deep links/long copy avoid exposing internal terms such as "shared source sync"; product names are unified into **Local skill folders**.

### P0-F documentation and index (this docs change)

- New design document: `docs/design/integrations/external-agent-skill-discovery.md` (behavioral contract).
- This implementation plan: `docs/design/integrations/plans/external-agent-skill-discovery-implementation-plan.md`.
- Old contract synchronization: P16, gstack skill source sync, Skill Library ownership, Skill Capability
  Model, Skill Editing, P15, GStack upgrade lifecycle, AI Teammates and Skills.
- Index: `docs/design/README.md` Add two items;
  `docs/design/governance/implementation-status.md` Add pending/advanced items.
- Verification: `node scripts/check-markdown-links.mjs` passed.

### P0-G implements the acceptance command (realizes owner execution, and the document owner does not run to the build)

```bash
corepack pnpm --filter @ling-stack/core build
node --test packages/core/test/skill-source-shared-roots.test.mjs
corepack pnpm --filter @ling-stack/daemon build
node --test packages/daemon/test/shared-skill-source-scan-api.test.mjs
corepack pnpm --filter @ling-stack/web typecheck
node scripts/check-markdown-links.mjs
```

Browser Acceptance: Existing DSH Web GUI Open Settings → Skill Library → Local skill folders,
Intercept three pictures of the candidate, confirmation box, and My skills after publishing; confirm that there is no absolute path and no automatic publishing.

## 4. UI detailed contract (for skills-ui implementation and testing)

### 4.1 Status and action mapping

| Code status | UI copywriting | Optional publishing | Other actions |
|---|---|---|---|
| `new` | New | Yes (after confirmation `allowNewSkills:true`) | View details, ignore |
| `attachable` (This process has been adopted, missing activity snapshot) | Adopt source | Yes | View details, ignore |
| `attachable` (other owners, including managed and other users) | Blocked | No | View reason (`skill_id_conflict`), ignore |
| `drifted` | Update available | Yes | View diff, ignore |
| `unchanged` | Up to date | No | View details |
| `blocked` | Blocked | No | View reason, ignore |
| `missing` | Source missing | No | Go to My skills Management |
| `orphaned` | Do not display (diagnostics) | No | — |
| ignored (client) | Ignored | No | Restore |

### 4.2 Path display

`preview.roots[].rootPath` and `record.sourcePath` are absolute paths and are only used for local logic; the UI only displays:

- root tag: `Workspace · .agents/skills` / `Home · .agents/skills`;
- Relative source: Prioritize `record.upstreamSkillPath`, otherwise use the existing `record.sourcePath` after relativization
  `.agents/skills/<dir>/SKILL.md`;
- The referenced files in the details only show the relative path, kind, and size.

It is recommended to add a pure function `sharedSkillSourceDisplayLabel(record, roots)` and test it individually to prohibit splicing absolute paths in components.

### 4.3 ignore storage key

```ts
const key = `ling-stack.skill-library.shared-ignored.v1:${cwd}`;
// value: string[]; each element is `${record.sourceRootId}:${record.skillId}`
```

- Read failed (private mode, bad JSON) → empty collection + session memory fallback;
- Writing failure → No blocking operation, toast can prompt "Ignore this session";
- workspace toggle reread; does not clear any server-side status of published skills.

### 4.4 Release confirmation interaction

- The selection set is empty or contains only unpublishable records → the button is disabled;
- The confirmation box is grouped by `new` / `drifted` to list the names; the copy clearly states "Publishing does not grant tools or bindings to teammate";
- Call `publishSharedSkillSources`, `allowNewSkills = selection.hasNew` after confirmation;
- After success: toast + refresh shared preview + refresh registry; failure: keep the selection and give an actionable prompt according to the error code.

## 5. Test matrix (target state)

| Use Cases | Layers | Expectations | Current Situation |
|---|---|---|---|
| project/user root detection, deduplication, include switch, no directory | core | see 5 existing use cases | existing |
| Arbitrary path/unknown field injection does not expand the scope | daemon | Only scans fixed roots | Existing |
| new No confirmation 409, release after confirmation | daemon | 200 + registry/snapshot/artifacts | already |
| unchanged/drifted and checksum diff | daemon | state and diff correct | existing |
| Official status is not affected by shared release | daemon | ready and no revision | existing (basic) |
| managed id → blocked + `skill_id_conflict` + publish 409 | daemon/core | not publishable | to be added |
| The official snapshot is not shared and the preview is judged to be missing/drifted | daemon | The preview does not contain official records | To be supplemented |
| Delete source directory → missing, entries retained | daemon | missing | To be filled |
| Explicit shared publish still succeeds under auto-safe strategy | daemon | 200; official auto-safe semantics remain unchanged | To be added |
| Batch contains blocked → 409 and zero writes | daemon | atomicity | to be filled |
| contracts containing `skill_id_conflict` | contracts | type checking | to be completed |
| Section 4, status, confirmation, ignore, path desensitization | web/view-model | See §4 | To be added |
| Browser three-state screenshot | e2e/manual | candidate/confirmed/released | to be done |

## 6. Sequence and completion standards

1. **P0-A contracts alignment**: type completion + testing. Completion criteria: core/daemon compilation and focused tests green.
2. **P0-B/C UI**: Data Controller → List/Details → Confirm → ignore → badge. Completion standard: The main process can be completed,
   No automatic publishing, no absolute paths.
3. **P0-D daemon test**: Complete the above table. Completion criteria: New tests and existing tests are all green.
4. **P0-E i18n**: Copywriting + parity. Completion Criteria: `check:i18n` Pass or log existing exceptions.
5. **P0-F docs**: This document, design documents, old contracts and index. Completion criteria: docs check passed.
6. **P0-G Acceptance**: type/build/focused tests/screenshots. Completion Criteria: §0 All met.

Dependency: P0-A and P0-B can be parallelized (the UI is first developed according to the current status of contracts, and the warning code is followed up);
P0-D depends on P0-A; P0-G is executed last.

## 7. Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| contracts warning code is not synchronized | UI/type consumer is missing `skill_id_conflict`, blocked copywriting is not dedicated | P0-A is completed first and assertion is added |
| Absolute path to enter the UI | Privacy is inconsistent with P16 standards | §4.2 Pure functions + testing; subsequent daemon public projections establish separate contracts |
| localStorage is unavailable/cleared | ignore lost or multi-end inconsistent | session memory rollback; document states non-security control; server-side persistence listed as pending |
| Natural name conflicts with builtin/official | User mistakenly believes that built-in skills can be overridden | managed target blocked + `skill_id_conflict`, UI clearly "preserves built-in skills" |
| Two roots have the same name | The result is uncertain | project priority; low priority blocked; test coverage |
| Large file/truncated source | Publishing denied or snapshot restricted | Existing 256KB snapshot cap with truncated denial; UI shows blocked reason |
| Source file changes between preview and publish | Publish stale content | publish Rescan and verify checksum; 409 when changes |
| auto-safe semantic confusion | mistakenly believe that shared is also automatically updated | shared has no automatic entry; `enforceAutoSafePolicy:false` only affects "explicit release is mistakenly blocked" and does not generate automatic release |
| Official/shared snapshot crosstalk | Official skills marked as missing or wrong drift | `snapshotSourceRoots` Filter + Isolation Test |

## 8. Acceptance Checklist

- [ ] `/skills/sync/shared/preview` only scans fixed roots, and unknown fields do not expand the scope;
- [ ] The preview contains root/candidate/status/diff/warnings and does not write registry/snapshot;
- [ ] managed target blocked (`skill_id_conflict`), release denied;
- [ ] shared preview does not reference official snapshots, `missing` is only for shared sources;
- [ ] new must be confirmed by `allowNewSkills`; blocked/missing cannot be published;
- [ ] Publish product `source=skill-directory`, pack `shared-skill-source-sync`, the definition will not be overwritten by subsequent updates;
- [ ] Official status/apply behavior remains unchanged, shared does not write official cache/subscription;
- [ ] UI section 4, status, details, confirmation, ignore/restore, badge conform to §4;
- [ ] UI does not display absolute paths; there is no automatic publishing/automatic binding entry;
- [ ] i18n and docs check passed; three-state screenshots are archived as acceptance evidence;
- [ ] Evidence records are classified according to §10: local dirty worktree screenshots/builds are only marked as exploratory, not candidate/release;
- [ ] PR not created and not submitted (according to current team agreement).

## 9. Open issues

- Whether to persist ignore decisions server-side (multi-client/desktop and web synchronization).
- Whether to introduce an independent id namespace for shared adoption (currently reusing natural names; managed conflicts are handled with blocked).
- Whether the daemon provides a public projection to completely remove absolute path fields.
- Whether to extend `~/.codex/skills` or other shared locations (requires separate trust contract).
- Whether the badge needs to display the last session count when there is no preview (currently only in-session preview drivers are allowed).
- Should `scripts/release/desktop-prerequisites.mjs` also be sensed
  `LING_PACKAGED_RELEASE_REVIEW_REQUIRED`: Currently it requires selection unconditionally, causing local expansion file execution
  `require` will also fail; the release owner needs to decide whether to skip locally or strictly switch branches.

## 10. Local dirty worktree, Office packaging and official release provenance

This section is a cross-cutting addition: the acceptance evidence for scenario A comes from the local working tree, while the Desktop/Office package has its own release
Entrance. Here is a clear line between "local exploratory evidence" and "strict official release" to avoid putting builds or builds on dirty worktree into
Screenshots are written as candidate/release evidence. The authoritative publishing rule remains at `docs/release/`.

### 10.1 Grading of evidence

| Level | How to generate | Scope that can be claimed | Not claimed |
|---|---|---|---|
| L0 local dirty worktree | The current work tree directly runs `package:mac`/`package:win`, dev run, focused tests, UI screenshots (the screenshots of P0-G of this plan belong to this category) | "Local engineering observation/exploratory evidence", can be attached with `git rev-parse HEAD` and complete `git status --porcelain` to explain the changes | candidate, release, installation package acceptance, Office/release provenance |
| L1 unsigned candidate | `.github/workflows/desktop-prerelease.yml` Fixed `source_sha` build; or run locally on a clean checkout by the same set of `DESKTOP_SOURCE_SHA`/`DESKTOP_RELEASE_TAG` commands | `unsigned_dev` + `development` + Actions artifact or Draft prerelease of `releaseReady:false`; installation/model/Office acceptance must still be done separately | formal release, signature/notarization, clean-machine acceptance |
| L2 officially released | Developer ID/notarization, Authenticode/SmartScreen, clean-machine, distribution materials, etc. that meet `docs/release/desktop.md` access control | Supported distribution for users | — (cannot be deduced from L0/L1) |

This solution (shared `.agents/skills`) does not generate Desktop publications, so the three-state screenshot of §0 can only be L0; if you want to
For a verification to become attributable evidence, it needs to be rerun on a clean checkout and record the commit SHA and full `git status` output.

### 10.2 The actual execution point of the official release entry

| execution point | location | mandatory content |
|---|---|---|
| Candidate Check | `scripts/release/desktop-release.mjs:37-49` | Full 40-bit SHA; `HEAD` must be equal to this SHA; `VERSION`/Root `package.json`/Desktop `package.json` Version consistent with tag; `git status --porcelain --untracked-files=no` Must be empty; `requireMain` is checked when `origin/main` ancestor relationship and tag do not exist |
| candidate command | `scripts/release/desktop-release.mjs:189-206` | `candidate`/`collect`/`assemble` All three entrances go first `readCandidate`; candidate output `signingTier:"unsigned_dev"`, `distributionChannel:"development"`, `releaseReady:false` (`:29-30`) |
| Pre-check | `scripts/release/desktop-prerequisites.mjs:14` | Execute the same candidate verification again before native packaging; `require` will be blocked if it fails |
| Package body verification | `scripts/release/verify-desktop-package.mjs:76` | Candidate verification again before archive verification; only proves the archive structure and unsigned development package, does not prove installation/runtime/release readiness |
| Summary/Draft | `.github/workflows/desktop-prerelease.yml:37-330` | Only enter `draft` after manual `create_draft` and dual platforms are successful; `assemble` to verify the manifest/checksums of both platforms; `create-desktop-draft.mjs:73-80` and re- `readCandidate({requireMain:true})` And verify Draft/asset summary, not overwriting existing tag/Release |
| Local packaging bypass | `apps/desktop/package.json:50-51` | `package:mac`/`package:win` are local development commands and do not call `readCandidate`, so SHA/tag/cleanliness is not checked; the product cannot be used as L1/L2 evidence |
| Office fixed channel | `apps/desktop/scripts/package-macos-with-office.mjs:20-90`; `.github/workflows/desktop-prerelease.yml:252` | Fixed `darwin+arm64+unsigned_dev`, default ad-hoc signer, reject Cua provider; require Office to review file existence, but do not perform git clean/SHA verification. The workflow sets `LING_PACKAGED_RELEASE_REVIEW_REQUIRED=1` before `package:mac`; the local `package:mac` is not set, and the relaxed file is used |
| gstack selection dependency | `apps/desktop/scripts/packaged-gstack-resources.mjs:12`; `apps/desktop/scripts/build-packaged-daemon.mjs:179` | When selection is missing: strict file (`LING_PACKAGED_RELEASE_REVIEW_REQUIRED=1`) → fails; local relaxed file → `required:false`, you can continue packaging without bundled gstack. `scripts/release/desktop-prerequisites.mjs:77` still unconditionally requires selection |

### 10.3 Current status and gaps of provenance of Office packaging

**Office review and release are two sets of bindings.** `native/office-local/reviewed-packaged-source-v1.json`
It is the source code/tool chain review record of machine binding, and the review description binding reviewed source
`37bbdf6de05c691fa6949543657d04e84dd17342`(`native/office-local/reviewed-packaged-source-v1-review.md:4`).
`apps/desktop/scripts/packaged-office-native-review.mjs:11,59` reports directly when missing
`packaged_office_native_source_review_missing`; 15 native input sums under `native/office-local`
1,211 packed inputs are constrained by summary manifests.

**Strict/local two levels are controlled by `LING_PACKAGED_RELEASE_REVIEW_REQUIRED`:**

- `packaged-office-native-review.mjs:86`: Verify the compilation tool chain profile and review records only when this variable is `1`
  An exact match; otherwise accept "the toolchain observed by the current host".
- `packaged-office-daemon-source-inputs.mjs:66`: Use `review.packagingSha256` only when `1`
  As the allowed list and expected summary; otherwise, all paths in the allowed list only perform "current byte self-check" and are not bound to the review summary.

**Gap (the owner needs to be released to decide whether to repair this round):**

1. **The strict switch has been set by workflow, but there is still a gap between local and prerequisites.**
   `.github/workflows/desktop-prerelease.yml:252` has been set before `package:mac`
   `LING_PACKAGED_RELEASE_REVIEW_REQUIRED=1`, so the Office package of the L1 candidate will follow the strict file
   (Toolchain profile and `review.packagingSha256` are both bound to review).
   Local `package:mac`/`package:win` does not set this variable and uses the relaxed file as designed; however
   `scripts/release/desktop-prerequisites.mjs:77` is also **unconditionally** required locally
   `.ling-stack/build/gstack-desktop-selection.json`, even if the extension allows unbundled gstack.
   Therefore, if you want to make selectable locally, you must avoid executing the prerequisites command, or the owner will check the selection
   Governed by strict switch/explicit bundled-gstack requirement instead.
2. **clean check ignores untracked.** `desktop-release.mjs:44` used
   `--untracked-files=no`: Untracked files will not block publishing, and Electron Builder's file matching may block untracked files.
   Enter the package. Formal release review must separately check the complete `git status --porcelain` (including untracked), or by
   Access is tightened; documentation is not a substitute for this inspection.
3. **Office review does not equal git provenance.** Summary closure only covers the fixed list; dirty/untracked outside the closure
   Changes will not be discovered by Office review and can only be intercepted by the clean-tracked release portal and manual review.
4. **Local materials list expressly not for release.** `apps/desktop/scripts/distribution/materials.mjs:137-141,277`
   Use `git rev-parse HEAD` to record `sourceSha`, but the manifest is fixed to `releaseEligible:false`; do not put local
   `distribution/` Mixed with official release material.
5. ** macOS official evidence commit binding is stronger.** `docs/release/evidence/README.md:186-190` Description macOS
   producer records the working file SHA-256 and Git blob ID at the same time, and uses `git hash-object --path` when collecting
   Alignment `<commit>:<path>`; "clean git status is just an extra guard". Therefore, the dirty worktree generated
   The harness/report cannot be used as formal evidence.

### 10.4 Recommended authoritative document updates (unchanged in this round, release owner authorization required)

- `docs/release/development-packages.md`: Add a unified **Provenance** section before the two macOS/Windows sections.
  Clarify that L0/L1/L2, `git status --porcelain` (including untracked), Office strict switch and local candidates cannot be released.
- `docs/release/desktop.md`: Add "local dirty evidence ≠ candidate/release" near "current worktree local matrix"
  Explicit definition of "closure" and linking Office review with the strict switch.
- **Release Gates** of `docs/design/integrations/office-documents-native-plugin.md`: add "Office source review,
  Strict flag and clean commit are indispensable; the local dirty package cannot be accepted as live Excel."
- `docs/release/github-actions.md`: Record L1 has been set before `package:mac`
  `LING_PACKAGED_RELEASE_REVIEW_REQUIRED=1`(`.github/workflows/desktop-prerelease.yml:252`);
  Do not set this variable for local expansion files.
- `docs/release/README.md`: Supplement "Local Desktop development candidate" in Release Classes
  Unclaimable scope of dirty-worktree.

### 10.5 Rules for recording evidence in this plan

- Any local screenshots/build records are marked: `local dirty worktree`, `git rev-parse HEAD`, complete
  `git status --porcelain` (including untracked) summary, command, time; must not write "candidate verified" or
  "release ready".
- If attributable evidence is needed, rerun on a clean checkout and write the SHA to the record; still cannot replace L2's signature/notarization/
  clean-machine access control.

### 10.6 `.ling-stack/build/gstack-desktop-selection.json` Missing recovery path

**Source of error.** This file is not a commit and does not have a stand-alone build script; it is generated by
`scripts/gstack/prepare-desktop-candidate.mjs` is used when `--stop-after complete`
`--selection <absolute path>` writes out `{ root, identity }` (`prepare-desktop-candidate.mjs:38,137-143`).
The consumer is `apps/desktop/scripts/packaged-gstack-resources.mjs:12` with
`scripts/release/desktop-prerequisites.mjs:77`; strict file fails when missing, local relaxed file if
`required:false` can continue (`build-packaged-daemon.mjs:179`). If the error is reported from
`desktop-prerequisites.mjs` of `bundled-gstack-resources`, even local expansion will fail because the check
Selection is currently unconditionally required.

**Fastest recovery (reuse existing verified bundle, local only).** If the local machine already has a complete managed gstack bundle
(e.g. the local bundle pointed to by `${GSTACK_BUNDLE_ROOT}`),
No need to rerun GiB native/resource build: `readExecutableBundle` will be based on the current `upstream-lock.json`
Re-verify the manifest, target, browser and receipt, and then write the selection directly.

```bash
node --input-type=module -e '
import { readExecutableBundle } from "./scripts/gstack/executable-bundle.mjs";
import { mkdirSync, writeFileSync } from "node:fs";
const root = process.env.GSTACK_BUNDLE_ROOT;
if (!root) throw new Error("Set GSTACK_BUNDLE_ROOT to the local bundle directory");
const bundle = await readExecutableBundle(root);
mkdirSync(".ling-stack/build", { recursive: true });
writeFileSync(".ling-stack/build/gstack-desktop-selection.json",
  JSON.stringify({ root: bundle.root, identity: bundle.identity }, null, 2) + "\n",
  { flag: "wx", mode: 0o600 });
console.log(bundle.identity.target, bundle.identity.manifestChecksum);
'
```

Self-check (the bundle pointed to by selection will be verified in strict mode):

```bash
node --input-type=module -e '
import { preparePackagedGstackBuild } from "./apps/desktop/scripts/packaged-gstack-resources.mjs";
const identity = await preparePackagedGstackBuild({
  required: true,
  selectionPath: process.cwd() + "/.ling-stack/build/gstack-desktop-selection.json" });
console.log(identity.target, identity.manifestChecksum);
'
```

Note: This shortcut path reuses **existing bundles on this machine** and is only suitable for local project packaging; bundle
`executable-build.json` is still `scope:"isolated-local-client"`, `releaseEligible:false` and cannot be used as
L1/L2 releases evidence. Official release must regenerate selection from locked upstream in workflow
(`.github/workflows/desktop-prerelease.yml:203-214`).

**Rebuild from locked upstream (CI/official path).** If there is no reusable bundle, use the full build:

**Build prerequisites (localhost):**

- Native macOS arm64 / Windows x64 target host, `bun`, `bash`, `go` (shell parser), installed
  Xcode CLT (macOS) or MSVC/.NET (Windows).
- **Externally mounted volumes**: local `initResourceWorkspace` requires `--mount` to point to a real directory on a different device than home
  (`scripts/gstack/resource-workspace.mjs:7,38-52,71`); `--ci-ephemeral` only accepted
  GitHub-hosted identity (`hostedRunnerStorage`), cannot be used locally.
- Budget: The workspace logical upper limit is 12 GiB, and the remaining space is at least 20 GiB (`RESOURCE_LIMITS`).
- `--workspace` must be a new directory; `--selection` must be an absolute path and the file does not yet exist (write with `flag:"wx"`,
  mode 0600), the parent directory will be created.

**Executable command (in the repository root directory, replace `<EXTERNAL_VOLUME>`):**

```bash
export MOUNT="${EXTERNAL_VOLUME:?Set EXTERNAL_VOLUME to an external mount path}"
export WS="$MOUNT/ling-gstack-candidate-$(date +%Y%m%d%H%M%S)"
mkdir -p .ling-stack/build

node scripts/gstack/prepare-desktop-candidate.mjs \
  --workspace "$WS" \
  --mount "$MOUNT" \
  --bun "$(command -v bun)" \
  --shell "$(command -v bash)" \
  --go "$(command -v go)" \
  --selection "$PWD/.ling-stack/build/gstack-desktop-selection.json"
```

Equivalent workflow step: `.github/workflows/desktop-prerelease.yml:203-214` (for CI
`--ci-ephemeral` and `$RUNNER_TEMP` workspace, no external volumes required). This command is executed by default
source → native → resource → archives → inspection → model (skip, download at runtime) → assembly,
It takes a lot of time and disk usage; interruption will leave `desktop-candidate-failure.json` and should not be used as a candidate.

**Self-check after generation:**

```bash
node -e 'const s=require("./.ling-stack/build/gstack-desktop-selection.json"); console.log(s.root, s.identity.manifestChecksum)'
test -d "$(node -p 'require("./.ling-stack/build/gstack-desktop-selection.json").root')"
```

**The next two paths:**

1. **Formal/Strict (Status quo)**: Reserved
   `LING_PACKAGED_RELEASE_REVIEW_REQUIRED=1`, execute `package:mac`. selection must exist and
   `identity` is consistent with the packaging target; if it is missing, it fails, which is the correct behavior of release.
2. **Local relaxation (optional bundled gstack)**: run directly without setting strict variables
   `corepack pnpm --filter @ling-stack/desktop package:mac`; `build-packaged-daemon.mjs:179`
   The selection will be skipped with `required:false`. The product does not contain bundled gstack and is only used for local project verification.
   Do not run `node scripts/release/desktop-prerequisites.mjs require` at this time (it will unconditionally ask
   selection, local optionalization gaps to be fixed by the owner), and do not write the product as candidate/release evidence.

**Formal strictness is not affected:** workflow strict variables, selection required, clean tracked SHA, version/tag
All verifications are retained; local relaxation is just "not setting strict variables + not running prerequisites" and does not change the L1/L2 evidence rules.
