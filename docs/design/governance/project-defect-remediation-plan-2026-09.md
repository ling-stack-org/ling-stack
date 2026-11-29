# Ling project defect repair plan 2026-09

Status: implementation complete; platform acceptance pending
Owner: Web, Desktop, Chrome integration, daemon and release maintainers
Last verified: 2026-09-03
Document type: cross-module implementation plan
Source contract: [Ling Project Defect Remediation Contract](project-defect-remediation-contract-2026-09.md)
Review baseline: `codex/chrome-native-reconnect-0.1.2@7b131012`

## Scope

Fixed five issues found in the recent overall project review: review mode dead control in the right column of the workspace, Run Inspector
Broken query link, lack of Profile internationalization, half-failed startup of Native Broker, and possible Native migration
Revoke old credentials early. Preserve existing business capabilities, protocols, permissions, databases, and Chrome extension product boundaries.

This plan also serves as the implementation and verification record of this round. Implementation passed local inspection and submitted to
`codex/chrome-native-reconnect-0.1.2`, PR created; real macOS/Windows client vs.
Chrome extension environment acceptance still needs to be completed on the corresponding platform.

## Implementation Update 2026-09-03

- Unified, Split, Hide whitespace and note without status/API support have been removed from the review details in the right column
  filter fake control; file preview, statistics and minimap remain unchanged.
- Runs Inspector has restored Run ID query, enter/button loading, standalone loading, error and empty states,
  And reconnect to the Inspector on the right side of AppShell; add success/failure browser regression.
- Profile standalone page hardcoded title, fields, statistics, heat map, empty status, avatar prompt and
  ARIA copywriting has been integrated into en-US/zh-CN; success prompts no longer rely on Chinese character judgment.
- If Native Broker fails to start publishing, it will clean up listener, socket, timer and this generation descriptor, and allow
  Retry; descriptor refresh failure will enter the cleanup path instead of continuing silently.
- Native migration now revokes the legacy credential only after ready is successfully sent, and adds commit point regression testing.

Currently unfinished: Real macOS/Windows packaged client and Chrome extension environment acceptance; these results cannot be determined by
Native web or Node test inference.

## Slice 1: Baseline And Contract

- Establish a regression baseline using the current branch and source file anchors.
- Keep this plan and contract as the only entry point for defect repair and avoid creating multiple partial plans for the same problem.
- Three types of results, namely product defects, test infrastructure defects and platform missing evidence, are clarified during testing.

Exit gate: Document indexing and implementation status have referenced this plan, and the scope of the code has not been extended to the backend business or database.

## Slice 2: Workspace Review Detail

Files:

- `apps/web/src/features/workspace/right-dock/DockReviewItemDetail.tsx`
- `apps/web/src/styles/channel-right-dock/review-details.css`
- Related right-dock view-model and tests

Actions:

- Find out if Unified, Split, Hide whitespace and note filter have real status/API sources.
- Use button/tab semantics when you have real capabilities, access state, keyboard navigation, focus and load/failure feedback.
- When there are no real abilities, remove the selection appearance and change to clear static descriptions without faking the available interactions.
- Keep existing review files, difference statistics, and minimap presentations unchanged.

Exit gate: Each clickable element has a state change; static information is no longer represented as a button; there is no dead operation when clicked on a real browser.

## Slice 3: Runs / Run Inspector

Files:

- `apps/web/src/features/runs/RunInspector.tsx`
- `apps/web/src/features/inspector/PageInspector.tsx`
- `apps/web/src/app/AppShell.tsx`
- `apps/web/src/domains/runs/` and run tests as needed

Actions:

- Restore Run ID input, query/load operations, or delete parameters and callbacks that have been explicitly deprecated by the product; restore is used by default
  Scheme for existing `loadRun` capability.
- Clarify the difference between active run and lookup run to prevent query results from overwriting the current selected state.
- Added status tests for loading, not found, error, loaded events/artifacts, and cancel/repeat queries.
- All user scripts use i18n, and long Run IDs use stable overflow handling.

Exit gate: Users can query the specified Run ID from the Runs page, and the query results, events and products are visible; the status can be restored after refresh and failure.

## Slice 4: Profile Internationalization

Files:

- `apps/web/src/features/profile/ProfilePage.tsx`
- `apps/web/src/i18n/locales/en-US.ts`
- `apps/web/src/i18n/locales/zh-CN.ts`
- Other locale generation/verification entries and Profile tests

Actions:

- Replaced titles, buttons, fields, statistics, heatmap descriptions, empty states, tooltips, and ARIA labels with shared translation calls.
- Use parameterized translation for statistics with variables, dates, and token counts, without translating data values.
- Validate button wrapping, avatar controls, and statistics layout in English and at least one long text locale.
- Extended i18n checks so that product JSX direct text is not silently missed.

Exit gate: Product-level Chinese copy will not appear in non-Chinese locales; Profile saving, avatar and activity switching functions remain available.

## Slice 5: Native Broker Startup Cleanup

Files:

- `packages/daemon/src/features/browser-extension/native-broker.ts`
- `packages/daemon/src/index.ts`
- `packages/browser-host/src/runtime-descriptor.ts`
- Native Broker tests

Actions:

- Incorporate listener, descriptor, and refresh timer into rollback startup transactions.
- When the descriptor fails to be published, the listener is closed, the local handle is cleared, and the descriptor owned this time is deleted according to generation.
- Allow the next `start()` retry; refresh failure must enter a diagnosable and repairable state, and the failure must not be swallowed silently.
- Keep loopback, token, origin, permissions and descriptor generation fence unchanged.

Exit gate: Simulate directory unwritability, publishing failure, repeated start, close race and stale generation; no residual listener or error descriptor after failure.

## Slice 6: Native Migration Atomicity

Files:

- `packages/daemon/src/features/browser-extension/session-controller.ts`
- `packages/daemon/src/features/browser-extension/native-broker.ts`
- `apps/chrome-extension/src/background.js`
- Native and legacy session tests

Actions:

- Define Native ready commit points to ensure old credential revocation does not precede successful confirmation.
- Retryable semantics are preserved for failure to send ready, premature socket closing, old clients and repeated connections.
- Continue to ensure that Native does not receive `cwd` and maintain daemon workspace authority.
- The extension only supplements the failure status and legacy fallback regression tests; it does not change the Web Store UI or protocol fields.

Exit gate: A successful migration only happens once; the old WebSocket is still available after a failed migration; concurrency, restart, undo, and plug-in disabling tests pass.

## Verification Plan

### Automated

```bash
corepack pnpm --filter @ling-stack/web typecheck
corepack pnpm --filter @ling-stack/web lint
corepack pnpm --filter @ling-stack/web check:i18n
corepack pnpm --filter @ling-stack/web test
corepack pnpm --filter @ling-stack/chrome-extension test
corepack pnpm --filter @ling-stack/browser-host test
corepack pnpm --filter @ling-stack/daemon test
corepack pnpm --filter @ling-stack/desktop typecheck
git diff --check
```

### Browser and Desktop

- Real browser: right-dock review detail and Runs lookup in success, loading, empty and failure states.
- Profile: zh-CN, en-US and one long-label locale; save, avatar, activity tabs, empty data.
- Native Broker: publish failure and retry, descriptor cleanup, legacy migration success/failure,
  extension pause, daemon restart and plugin disable.
- Record console errors, page errors, horizontal overflow and screenshots of every affected state.
- Windows/macOS packaging evidence is reported separately and is never inferred from macOS-only tests.

## Risks And Rollback

- If an unimplemented review mode has no real state source, keep it non-interactive rather than
  inventing frontend-only state.
- If migration commit semantics cannot be made atomic with the existing store API, preserve the
  old credential until a durable migration marker or equivalent transaction boundary exists.
- Rollback is limited to the changed module and its tests; do not revert unrelated user changes
  or alter stored workspace data during verification.

## Non-Goals

- No new UI features beyond reconnecting already-exposed Run lookup and truthful review controls.
- No redesign of Ling's shell, themes, sidebars, approvals, models, channels, or profile layout.
- No database migration, public API version bump, Chrome extension republish, PR, or remote push in
  the implementation turn unless separately requested.
