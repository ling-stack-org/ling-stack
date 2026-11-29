# Multi-session implementation plan under channel

Status: isolated packaged persistence verified on 0.1.3; final repair candidate and landing pending
Owner: repository maintainers
Last verified: 2026-10-30 (Core/Daemon regression and real isolated 0.1.3 packaged migration, archive/restore and normal quit/restart; final repairs pending)
Document type: implementation plan
Canonical contract: [Detailed design of multi-session under channel](../channel-sessions-detailed-design.md)
Code and test anchors: Existing entries listed in each stage; new file names are determined according to module responsibilities during implementation.

## Goals and delivery boundaries

Organize existing channel master chats and named branches into "Channel → Multiple Sessions", reusing `LingThread` continuity and existing execution chains.
The current implementation is located in an isolated workspace, protecting the original workspace WIP; design, implementation, and directed regression are advanced simultaneously, and no user production
Database migration is performed. Source code PRs/merges are documented separately from package releases; plans do not replace user authorization required for external operations.

This design supplement has been determined [interface wireframe, all session directories, status feedback and keyboard layout](../channel-sessions-detailed-design.md#45-interface-wireframe-and-navigation).
These are implementation and acceptance goals, and the entire set of interactions cannot be marked as passed just because some components are present.

Dependency order: `S0 contract → S1 storage and API → S2 context and execution ownership → S3 Web integration → S4 joint acceptance`.
Each slice must be delivered after its dependencies are completed; you cannot just change "branch" to "session" and mark the feature as complete.
Protect existing WIP during development; if implementation needs to be isolated, use a suitable independent workspace and do not reset the current checkout.

## S0: Freeze identity, type and compatibility contract

Status: Types, strict input validation, and API Client implemented; Contracts and API Client tests passed.

scope:

- `packages/contracts/src/conversation-continuity.ts`
- `packages/contracts/src/channel-conversations.ts`
- `packages/core/src/conversation-thread-topology-types.ts`
- `packages/core/src/workspace-types.ts`
- `packages/api-client/src/endpoints/channels.ts`

Work:

- Add `channel_session` surface for independent channel session, retain `relationKind=root`; do not forge fork lineage.
- Define `ChannelSessionSummary`, sessions facade request/response, error code, filtering and paging cursor.
- Rules for fixing canonical thread ID to session ID and old branch ID to compatible mapping.
- Confirm upgrade behavior for all strictly enumerated consumers, fixtures, schema validators, and remote protocols.
- Write input limits, active archive conflicts, default session persistence, and limits for old keyless POSTs into contract tests.

Exit conditions: Contracts/API Client type and compatible fixture passed; there is no second set of Session history or execution state machine;
Four categories can be distinguished: default root, blank session, real fork, and topic.

## S1: Storage transactions, historical migration and API facade

Status: Storage, migration, lifecycle and admission implemented; Core directed regression, real SQLite/HTTP sessions facade
Compatibility regression with old branch passed. The failed dispatch retry after archiving returns 409, and you can try again after recovery.

Existing entrance:

- `packages/core/src/storage/sqlite/ling-thread-store.ts`
- `packages/core/src/storage/sqlite/conversation-thread-topology-store.ts`
- `packages/core/src/storage/sqlite/channel-core-store.ts`
- `packages/core/src/storage/sqlite/continuity-v2-legacy-import.ts` (only for historical input reference, does not overwrite the migration that has been sent)
- `packages/core/src/storage/sqlite/channel-session-store.ts`
- `packages/core/src/storage/sqlite/channel-session-migration.ts`
- `packages/core/src/storage/sqlite/channel-session-admission.ts`
- `packages/core/test/channel-sessions.test.mjs`
- `packages/core/test/channel-sessions-migration.test.mjs`
- `packages/daemon/src/features/channels/session-routes.ts`
- `packages/daemon/src/features/channels/routes.ts`
- `packages/daemon/test/channel-workspace.test.mjs`

Work:

- New session service and new forward migration; threads, compatible directories and creation of idempotent records are completed in one transaction.
- Create keys in isolation according to workspace/channel/operation; different input conflicts for the same key.
- Establish unique constraints for directory/thread associations and detect cross-channel, duplicate, missing and mixed owner records.
- Migration retains the original root, branch, item, turn, run ID and lineage; unverifiable records report diagnostics.
- Establish deterministic synchronization for the historical directory name and canonical title, and subsequently maintain the same transaction from all modification entries.
- The sessions facade shares services with the old branches/generic thread modification route; GET no longer implicitly creates or repairs threads.
- Default session is initialized on channel creation; archive/restore checks active dispatch, Run, Approval and is mutually exclusive with send.
- Preserve permanent deletion compatibility semantics to avoid archived orphan threads being rediscovered by new lists.
- Prepare the persistent projection and idempotent update capabilities of thread-level notification revision, and do not reuse the message sequence number as a status update cursor.

Exit conditions:

- Multi-session list, create, rename, archive, restore and paging are contract compliant.
- No half-directories, orphaned new threads or duplicate sessions after lost response/concurrent double clicks/fault injection.
- Old library → New library → Reopen to maintain identity, historical quantities, references and archives; bad data will not be silently discarded.
- The concurrent results of archiving and new sending, channel archiving and new session are determined.
- Save the pre-migration backup and version rollback instructions; do not directly downgrade and write a new database.
- The main branch `05aca19c` has been integrated, and the `177` permission migration and `178` Runner ID migration are retained; this function directory is migrated to `179`,
  The backup name is synchronized to `v179`. `180` updates topic ownership and archive access, `181` updates topic notification triggers; the latter two are not reclassified
  Directory, do not replay history or clear notification water level. Before merging, confirm again that the migration number is not occupied by the latest main branch.
- Explicitly fix safe empty directories; ambiguous history preserves diagnostics and disables new work, GET does not fix.

## S2: Context, Scheduling and Source Attribution

Status: Context and source attribution implemented; Daemon/Core fixture regression passed. Tests use synthetic execution objects,
It does not represent acceptance of the real paid model, media service, or packaged execution chain.

Existing entrance:

- `packages/daemon/src/features/channels/conversation-thread-resolution.ts`
- `packages/daemon/src/features/channels/conversation-surface.ts`
- `packages/daemon/src/features/channels/channel-conversation-api.ts`
- `packages/daemon/src/features/channels/context-processing/sources.ts`
- `packages/daemon/src/features/channels/context-processing/conversation-context-projector.ts`
- `packages/daemon/src/features/channels/context-processing/conversation-summary-coordinator.ts`
- `packages/core/src/storage/sqlite/conversation-turn-ingest-store.ts`

Work:

- items/turns/stream are all parsed by explicit thread; the default root-compatible entry returns the same identity.
- All history/summary/segment/context inspect/recovery queries are limited to the current session; channel sharing data permissions are retained.
- The root, independent session, and historical branch do not absorb messages from each other; the topic still belongs to the original session.
- The first message only creates the segment of this session; a blank session does not read the fork snapshot.
- Task, Run, Approval, Workflow, Artifact, MediaJob are positioned along the real Turn/Run lineage.
- Preserve channel-level display for old work objects without thread sources, without the current UI selection re-ownership.
- Restoring the original session with TerminalReport remains unchanged; the Attempt fence, write lock, and concurrency budget are not changed.
- The visible assistant replies/finalizes the notification revision, covering late completion of the same Item, event replay and reconnection reconciliation.

Exit conditions: The history, summary, automatic reply, question/stop, error recovery and work evidence of the same channel A/B will not be interrupted;
Shared brief/approved memory is available and sourced; writes to the same directory from different sessions are still subject to existing locks.

## S3: Web/desktop session navigation and state

State: Web core navigation, state, and lifecycle implemented. Supplementary interaction has been integrated into the main area optional name and sidebar synchronization draft
Logo, sidebar/title area session menu, channel menu, object name auxiliary label, collapsed directory diagnostics, after default row
Preview selected items, and load the skeleton for the first time. When the creation result is unknown, the original key/name/input is retained; the name is locked in this state.
It can be corrected after clear verification failure.

Verification: 628 web unit tests before integrating the main branch, 147 browser regressions in production builds, lint and production builds passed;
The browser session backend uses a mock daemon. Long title, name field overrun, main area and sidebar name synchronization, menu keyboard focus,
There are related browser use cases for directory diagnostic collapse, channel settings/rename entry, and CSS 200% scaling; the 200% evidence range is
CSS zoom, is not equivalent to all system zoom/assistive technology combinations. Light and dark screenshots have been checked, and draft line wrapping issues have been fixed.

The real development version of Desktop uses the current web build, main, preload and bundled daemon, and has been sent for the first time,
Independent history/local drafts, and retaining canonical ID, history and drafts on exit and restart. Isolated runs are reported as
`/tmp/ling-channel-sessions-desktop-smoke-latest.json`;Does not use a model to simulate an alternative database or HTTP.
This run is unpackaged and unsigned, and cannot be accepted as the current installation package or paid model.

Existing entrance:

- `apps/web/src/features/navigation/SidebarNavigation.tsx`
- `apps/web/src/features/navigation/ChannelSessionNavigation.tsx`
- `apps/web/src/app/use-channel-sessions-controller.ts`
- `apps/web/src/app/channel-session-state.ts`
- `apps/web/src/app/use-app-navigation-controller.ts`
- `apps/web/src/app/use-channel-actions-controller.ts`
- `apps/web/src/app/channel-sidebar-archive-actions.ts`
- `apps/web/src/app/sidebar-status-projections.ts`
- `apps/web/src/app/full-access-confirmation-scopes.ts`
- `apps/web/src/app/channel-message-stream-projection.ts`
- `apps/web/src/features/workspace/ChannelSessionDraft.tsx`
- `apps/web/src/features/workspace/ChannelSessionHeading.tsx`
- `apps/web/src/shared/conversation/ChannelSessionActionsMenu.tsx`
- `apps/web/src/features/workspace/WorkspaceClientView.tsx`
- `apps/web/src/app/AppShell.tsx` (keep assembly responsibility)

Work:

- Channel expansion, last session restoration, resident default session, named session row, and "New Session" entry.
- Create a new local draft → Create a thread idempotently → Send the first Turn idempotently; retain input and attachments if failed.
- Partition draft, pagination, scroll, pending send, errors and streaming status by workspace/channel/thread.
- Late requests/events update cache by source identity; toggle does not cancel background runs and stops capturing explicit targets.
- The new facade unified rename, archive, and restore; the default session does not display a separate archive entry.
- Consumer thread-level notification revision, local read water level and channel aggregation; covering the same streaming Item late completion, unloaded page,
  First upgrades to water levels, object count deduplication and stable activity sorting.
- Thread-level full-access scope; the old scope is safely invalidated, and the same draft upgrade remains confirmed.
- The copy only changes the product session entry and does not replace the Git/run/teammate branch terms.
- 10 sidebar previews, search and paging of all session titles in the channel, loading/failure/empty status and keyboard operations.
- The current session retains the selected row outside the preview, and only one row is displayed in the temporary draft; the selection level between the channel container and the current session is clear.
- Active/archive filters for all session Dialog, default session search, 50 entries per page, load more and retry on failure.
- Archive read-only viewing and recovery; archive the current session back to the default session and can be revoked; local drafts will not be lost if archiving fails.
- Running/unread juxtaposition, waiting with or without approval copy, stable sorting during focus, long titles and 200% zoom.
- Old channel/branch navigation resolution, new explicit thread target and invalid link handling.

Exit conditions: component/state tests and focused Playwright coverage creation, switching, lifecycle, streaming races, approval sources,
Unread, disconnected, refreshed and multi-page lists; new logic has clear domain/module owner.

## S4: Joint verification and delivery inspection

Status: Source code layer joint regression, build and real development version Desktop run/restart executed; isolation `0.1.3` Human QA package
Real migration, A/B message and draft isolation, archiving/recovery, normal exit and restart with the same profile passed. Candidates after final repair,
`0.2.0` Metadata and installation packages, freeze candidate review, document freshness and remote CI/PR/merge are still to be completed.
The maintainer has selected version 0.2.0 and confirmed that the installation package must be completed and accepted before merging; this does not mean that the official installation package has been released.

The read-only packaging pre-check on 2026-10-29 uses the original `readReviewedPackagedOfficeSource` entry, and returns both times
`packaged_office_native_toolchain_invalid`: Native compiler/SDK and selected Node headers with audited configuration
Doesn't match. The fixed source code review list is also inconsistent with the current candidates. There have been changes to the main branch, and the new session module has not yet been included in the fixed
closure. It is necessary to independently review the current source code closure and applicable tool chain, and then perform isolation acceptance along the original packaging entrance; this pre-inspection does not
Modifying the audit list, compiling or starting the installation package will not be counted as packaged passing.

This historical premise was subsequently resolved through independent fixed source code closures, toolchains and native input auditing, original guard packaging and ad-hoc signature integrity checks
Passed. The actual Human QA on 2026-10-30 uses a new synthetic workspace and owned profile, without replacing the official application or migrating the production library.
It takes about 46 seconds to be ready for the first time, and about 49 seconds to restart with the same profile; after normal exit, the main process, its daemon and the `17928` listener have all been closed.
Actual UI verification of old default history, independent messages and unsent drafts named A/B, B archive read-only and restore; canonical IDs after restart,
Item IDs and drafts remain unchanged and are readable by the desktop boot diagnostic IPC. The isolation configuration does not set a model preset, and the configuration block is displayed after sending.
Therefore the true model responses are not verified. Two browser host registrations remain unchanged during QA startup/restart; registrations previously overwritten by other QA instances
Reverted to official installation target by maintainer selection. This record applies only to that `0.1.3` candidate and does not replace subsequent fixes with acceptance of `0.2.0`.

Run the smallest relevant test within the slice first, and then expand upon failure or unresolved risks. The joint matrix covers at least:

| Level | Required to verify |
| --- | --- |
| Contracts/Core | New surface enumeration, blank vs fork, directory uniqueness, transaction rollback, idempotence, migration restart |
| Daemon/API Client | Consistency between old and new APIs, no fix for GET, ownership verification, archive race, paging, thread-level messages and context |
| Web Status | Identity Partitions, Late Responses, Drafts/Attachments, Stop Targets, Approvals, Unread, and Aggregations |
| Real browser | Create A/B, send messages separately, switch to B while A is streaming, return to continue, archive/restore, old link and keyboard process |
| Design behavior | Default session persistence, preview selection, draft recovery, full list filter/page flip/retry, read-only archiving and undo, status copy, theme and zoom |
| Desktop | Same renderer session behavior, restart recovery, real daemon lineage after production build |

Real browser acceptance record page and operation results; Desktop packaged acceptance uses the current product and does not borrow historical package evidence.
Paid model/media process, production data migration, build release and external release are performed according to their independent authorization scope.

Definition of completion: The detailed design acceptance matrix all has corresponding evidence; clearly distinguish between source code, testing, real UI, packaged and release status.
Synchronize long-term rules to owning contracts before merging, and remove completed plans according to document governance.

## evidence boundaries

Slicing progress does not equal feature completion. The overall acceptance, PR, merge or release cannot be marked as completed before the S4 joint acceptance is completed.
Implementation and testing are performed in an isolated workspace; the original workspace WIP does not enter this delivery.
Current regression covers migration/restart, independent context, archive access, idempotent creation, streaming switching, precise stop/approval, unread
Reconciliation, refresh and directory paging/retries. Core's previous three notification trigger regressions have been fixed and will be fully rechecked this time.
3654/3654 passed (`/tmp/ling-channel-sessions-core-full-recheck.log`). Browser evidence using mock daemon; real SQLite/HTTP evidence
From Daemon testing. The new cwd check for late arrival flows with the same ID across workspaces has been code reviewed and the browser scenario has not been executed separately.
The real development version desktop restart has evidence of independent operation; the original stage boundaries are retained here, and the subsequent packaged results are shown in S4 and the additional records below.
Merge and official release status must be independently verified; existing source code review credentials are not reused as complete candidates for subsequent changes.


### Regression record of the main branch integration phase (2026-10-29)

Integrated `c128146c` (PR #615), channel session usage migration 179, keeping 177/178 of master branch.
Integrated Core full volume 3663/3663, Daemon orientation 276/276, latest Web unit 628/628, Web lint/build,
Desktop type check and isolated real development version complete exit/restart passed.

After expanding to 148 production build browser returns, the initial results were 99 passes and 49 failures; the first 10 additional sessions were all passed.
Failures include old sidebar/default scope assumptions, history fixtures missing persistent sources, and default sessions mistaken for branches,
True return of session-owned execution activity filtering and prompt scope. After fix, production build browser returns 147/147 passed,
The development mode exclusive demonstration use cases are passed on the development server and are not included in the production build results. Initial failure records are retained at
`/tmp/ling-channel-sessions-browser-initial-148`, the latest log is
`/tmp/ling-channel-sessions-browser-owner-final.log`; Cross-session isolation contract not relaxed.

Last round review supplements workspace ownership checks for existing session queries and default session fallback, preventing late queries for old workspaces
Overwrite the session with a new workspace ID, or return an expired send target. The delayed response regression of the production hook first reproduces two failures.
3/3 passed after repair; normal query and archive rejections in the same workspace remain. The snapshot reconnection test first updates the server water level, and then
Notify the client to refresh, and still strictly assert the reconnection water level 5, 8, 9; the original timing failed 5 times in a row, and the temporary corrected copy passed continuously
5 times, the official source code subsequently incorporated the 147 regressions mentioned above.

### Subsequent integration and review of repair records (2026-10-30)

Integrated master branch `05aca19c`. The latest Core complete 3705/3705, Daemon session and notification 17/17, Web unit
637/637 passed; multi-session browser process 17/17, associated proposal and normal session approval return passed. Keep previous
Daemon six files 293/293, Desktop related 121/121 and native packaging guard 815/815 stage evidence, subsequent input
Changed checks need to be revalidated. Fully integrated access control has yet to achieve final approval.

New fixes for review: `181` Notify the visible results of legal topics to the corresponding session; only use the current canonical for proposal approval
Sources loaded in session, no attribution guessing when sources are missing, input area reserved for drafts and other sessions; table of contents uses existing themes
Token, the waiting status without approval shows general waiting. Sidebar channel status flag retained, simulated API's approval ID as real
Directory contract deduplication. There is browser evidence for both light and dark theme directories and A/B proposal switching.

Isolation `0.1.3` The installation package has been actually accepted for migration, isolation of A/B messages and precise drafts, archive recovery and normal exit and restart;
This evidence predates the review above and is not a substitute for final candidate acceptance. The model is not configured, the configuration blocking and user messages have been verified
Persistence, no evidence of true model reply. The post-fix candidate package, `0.2.0` metadata, final review and remote merge are still to be completed.
