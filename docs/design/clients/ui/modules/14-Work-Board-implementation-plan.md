# Work Board Reopening Implementation Plan

Status: pending; released navigation remains hidden

## Goal

Based on the existing Task, Run, Approval, Workflow, External Work and durable WorkItem APIs, re-accept and open the workspace
Level Work Board. You may not restore old entries or claim functionality is available simply because the preserved code exists.

## Required Work

1. **Authority audit**
   - Check the current API, upper limit, status and ID of each source; confirm that the projection does not depend on the selected channel.
   - Durable item covers the same source derived row, prohibiting title guessing and deduplication.
   - Capped, partial, stale and missing sources shall not show full or healthy conclusions.

2. **Controller and races**
   - Establish workspace read projection, request identity guard, selection repair and retained refresh.
   - busy/error binding `itemId + action`; old requests cannot override new scope, selection, or mutation.
   - No second Task/Run/Approval store is created, no state machine is changed, or Run is automatically started.

3. **Product surface**
   - Enables search, true state filtering, compact grouped lists, unique master states, on-demand Inspector and clear next steps.
   - initial empty, no-result, selected missing, long list, capped/stale and mutation failure are presented independently.
   - Channel only reuses the filtering results of the same projection; after private chat creates a Task, it only navigates and does not execute automatically.

4. **Actions**
   - claim/heartbeat/release/complete/fail only has the ability to use durable WorkItem.
   - Approval, Run, Task, Channel and External Work navigate to the real owner and do not duplicate the approval, diagnostic or editing interface.
   - The destructive/failure process uses a shared Dialog/InlineFeedback to preserve authoritative data and user input.

5. **Release gate**
   - Web typecheck, i18n, lint, focused Work Board and related regressions passed.
   - Real browser verification `1440x960` Light, `1280x800` Dark, keyboard, reduced motion, internal scrolling, console.
   - Evidence goes into CI/Release artifacts. After all are passed, the Sidebar entrance will be restored and the status of this contract will be updated.

## Hard Stops

- It is necessary to add a new database, a second set of ledger, route, permissions or approval engine.
- You can only rely on selected-channel data to disguise the full amount of workspace.
- It is necessary to copy the complete Run/Approval/Task capabilities in the Board or weaken the server status constraints.
