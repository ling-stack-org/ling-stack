# packaged acceptance compact permission unified checkpoint — 2026-10-28

Status: DONE_WITH_CONCERNS — implementation verified; not packaged/macOS acceptance, not merged.
Base: `22204d64f5fab1ca0cdd81b5cedad6477ae8d050`, `codex/e6-safe-continuation`.

This record retains a snapshot of the end of implementation and verification. The user has subsequently asked to submit and create a checkpoint draft PR; the following "Not Submitted/Not Pushed" is the historical status of this verification stage, and subsequent transmission status is subject to Git and GitHub reading back. Creating a draft does not constitute permission to merge, complete client acceptance, or release.

## Needs and Root Causes

User confirmation: Ordinary conversations, channels, and teammate private chats share a compact permission entrance; independent sandbox configuration settings.
#584 only simplifies ordinary conversations, and the design explicitly retains the independent menus of the other two surfaces; the four related source codes are in
Previously packaged acceptance HEAD was consistent with main. This is not an old package or missing code from this main merge.

## accomplish

- All three Composers use `shared/conversation/ConversationPermissionControl.tsx`，
  Authorization menu and sandbox menu are no longer combined separately; separate run lock prompts are retained.
- Request approval/Help me approve only changes the approval mode; full access is switched to after confirmation of this session.
  `always + full_access`, restore the previous sandbox when leaving, and use the workspace default value if there is no previous value.
- Channel/private chat share selection controller, reject late confirmation, ABA owner/policy
  Receipts after switching, run locking, and uninstalling; failing into existing surface error display.
- Ordinary sessions retain the existing proven thread/draft binding and permission selection control logic, and only change the shared UI import.
- Task Inspector removes the old sandbox editor, displays a read-only permission summary and jumps to the default authorization page for settings.
- Parse the menu when the confirmation box returns focus `aria-labelledby`, logging persistent triggers instead of menu items about to be unloaded.
- Settings saves the default values ​​of the current workspace. There is no addition of machine-level authorization and no merging of three sessions.
  Authorization scope, no changes to Daemon, SQLite, real permission data, or snapshots of running tasks.

## evidence

All browser checks below use mock HTTP/SSE, not actual model calls or packaged apps.

| examine | result |
| --- | --- |
| Initial effective RED for new use case | Passed normally, channel/private chat failed due to no shared compact trigger (1 pass / 2 fail) |
| Selection controller single test | 16/16, including cancel, resume, ABA, lock, unload, and exceptions |
| Final Web single test | 1085/1085，`web-unit-final.log` |
| Final Permissions/Settings/Inspector/Composer ownership browser combination | 27/27 |
| Channel task actual adapter request and confirm focus | The workspace request case passes; the full-access case passes after the focus is fixed |
| Web TypeScript、lint、git diff --check | pass |

Table of contents:`output/e6-20260928/compact-permission-unification-20261028/`。
`final-combined-results` for the final 27 items;`final-parity-results` For three menus, after exiting full access
Actual request parameters and 4 checks of "Entering Settings from Inspector to modify, three types of Composer inheritance".

## Checks not counted as passed

- Early new test was forgotten to be uploaded `createBaseState` Parameters, 3 items reported errors during fixture construction phase; not included in product RED.
- Original `teammates.spec.ts:1200` Expected a blocked lineage diagnostic, actually 0.
- Original `ui2-normal-conversation-feed-composer.spec.ts:142` Expect no independent reasoning-summary
  Controls, 1 actually found. These failed assertions, timeouts, or retry policies have not been changed.
- The latter two items also fail at the above location on the independent source code snapshot without modifying HEAD, see
  `baseline-final-results/`. This is a regression/contract difference that existed before this change, and the root cause is still to be fixed.
  The first two baseline snapshots lack Desktop shared input/dependencies and cannot be loaded, so they are not valid controls;
  After filling in frozen inputs and restarting, only the last control is used for the attribution described above.

## Backlog and Delivery Boundaries

### Same Day, Later: Full Access to Semantics and Copywriting

User Confirmation: When this session is explicitly confirmed, both automatic approval and Full Access are enabled; system permissions and Host deny rules are still in effect.

- The share menu changes to "Full Access" and the button continues to display the short name "Full Access". Menu descriptions and confirmation boxes clarify the above semantics and retain out-of-workspace access risk, session scope, and disabled tool descriptions.
- Use existing `always + full_access` Switching is paired with confirming credentials; no changes to daemon enforcement, system permissions, or any global defaults.
- 33 permissions/confirmation scope/translation negative semantics single test passed; TypeScript, Web i18n audit, lint, and diff check passed.
- Browser Mix 17/17: Three Sessions `smart + read_only` and `always + full_access` Request parameters; the latter also verifies `permissionConfirmation`, covering cancellation, restoration and inheritance confirmation at the same time. Also added Chinese desktop and 390px narrow screen menu/confirmation box check. All use mock HTTP/SSE, not packaged App or real Daemon to perform acceptance.
- Three new messages in Chinese and English have been fully translated. The original translation service performed TLS ECONNRESET twice, and the other 53 locales only used explicit English for the three new messages; all existing messages were checked one by one and remained unchanged. 55/55 catalog audit and compilation passed, and the English version is not called translated.
- Evidence catalog:`output/e6-20260928/full-access-semantics-20261028/`, the combined report is `browser-results.json`;The first version of the narrow screen screenshot captures the transition frame, which is retained but not concluded as a static appearance, and subsequent screenshots are taken using Playwright's limited animation final state.
- This successor has not yet submitted, pushed, or updated the current macOS QA package; the two previous E2E failures are still retained, and do not pretend to be the overall goal or the full set of E2E passes.

1. This change has not yet been committed, pushed, PR created, or merged; irrelevant `.catalog-consumer-4gQEBm/` Not moved.
2. The currently running macOS QA package is still `22204d64` Old input for , does not contain this WIP; it or the real database has not been manipulated.
3. The new package still needs to be included in the current input delta review/freeze, and then do the real macOS client verification of the three sessions.
4. Two old E2E failures remain on the overall acceptance list and do not declare full branch or overall target passes.
5. Do not redo passed pending-authority, duration/replication, and old package cleanup; continue the remaining packaged acceptance joint acceptance.

Boundary risk: AppShell, WorkspaceClientView and TeammateWorkspace are still larger existing adapters;
This time we only adjusted the permission callback and shared component wiring, and did not take the opportunity to reconstruct them.
