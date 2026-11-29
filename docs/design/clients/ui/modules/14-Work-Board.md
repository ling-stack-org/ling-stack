# Work Board Product Contract

Status: pending and hidden from released navigation
Implementation: [Work Board plan](14-Work-Board-implementation-plan.md)

## Purpose

Work Board is a workspace-level execution ledger that answers what tasks are currently available and what Task/Run/Approval/Channel/External Work
load, what's next, and whether the data is complete and fresh.

It's not a second Task/Run/Approval/Thread database, it's not an automatic scheduler, and it's not a drag-and-drop project management dashboard. stay until reopening
Hide from Sidebar, Keyboard Order, and Assistive Technology Tree.

## Authority

- Task, Run, Approval, Workflow Step, External Work and durable WorkItem continue to be persisted by their respective realms.
- Board only builds discardable read projections, merges, deduplicates, filters, sorts and navigates by stable ID.
- durable WorkItem has priority over derived rows from the same source; duplicates are not guessed by title.
- When any source reaches the server limit or refresh fails, it is marked capped/stale, and local data is not described as full.
- Board does not approve, cancel runs, edit tasks, or perform external mutations within the list; actions navigate to the real owner.

## Surface

- Defaults to on-demand processing, in-progress and ended grouping, with search, status filtering, compact rows and on-demand Inspector available.
- One line only shows a main status and an explicit next step; raw diagnostics, routes and full event entry details.
- Initial loading, true empty state, filtering without results, selected missing, retained stale and long list are handled separately.
- The list and Inspector scroll internally, the page does not scroll; no marketing card wall or drag column is used.
- Only bounded filtering results of the same projection can be displayed in Channel, and no per-channel ledger is created.

## Mutations

- claim, heartbeat, release, complete and fail are only for durable WorkItem and follow token/dependency semantics.
- busy/error binds specific items and actions; failure retains the authoritative row, and late responses do not overwrite new selections.
- After private chat creates a Task, you can navigate to the Board, but it is not allowed to automatically create or start a Run.
- Approval only navigates to the approval owner; External Work only uses the existing route capability.

## Reopening Gate

Before re-displaying the entrance, you must complete the workspace full projection, race conditions, internal scrolling, modeling errors, etc. in the implementation plan.
Light/Dark, dual viewport, keyboard and browser acceptance. Evidence of historical web closures cannot replace verification of this reopening.
