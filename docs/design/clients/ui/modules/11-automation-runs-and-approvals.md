# Automation, operations and approvals

Status: active UI2 product contract
Owner: Automations, Runs and Approvals surfaces
Last verified: 2026-08-03
Code anchors: `apps/web/src/features/automations/`, `apps/web/src/features/runs/`, `apps/web/src/features/approvals/`
Test anchors: `apps/web/e2e/ui2-automations.spec.ts`, `apps/web/e2e/ui2-runs-threads.spec.ts`, `apps/web/e2e/ui2-approvals.spec.ts`

## Shared Boundary

The three pages share the compact list, status, filtering, details Inspector and scoped feedback, but do not share the domain state machine.
The UI only projects daemon authoritative data and does not guess success, failure, or approval results based on time, log text, or local requests.

## Automations

- The list shows name, schedule, next run, most recent results, and enabled status; normal items are not stacked with health labels.
- Create/edit using structured schedule controls that do not require users to write RRULEs; raw expressions go into technical details.
- Start, stop, run immediately, edit and delete each have busy/error. Refresh preserves the existing list, old requests cannot overwrite the new state.
- Removed Dialog using explicit effects; automation runs continue to appear in standard Runs.

## Runs And Threads

- Runs are execution facts and Threads are session facts; associations can be navigated but cannot be merged into a life cycle.
- The list highlights the object, status, start time and action required by the user; provider ID, raw tool payload and internal route collapse.
- running, waiting, approved, failed, canceled, completed use the only main state; partial/stale does not pretend to be completed.
- Cancel, retry and intervention only appear when the API actually allows it, and the original authoritative state will be retained if the operation fails.
- Long output, event and technical metadata scroll inside the details without stretching the page.

## Approvals

- Pending approvals prioritize the request subject, risk, scope, and allowed selections; decided records are read-only.
- Approve/Deny/Ask uses real policy capabilities and does not add a third set of front-end approval rules.
- Repeated actions for the same approval are locked during mutation; the request and user input are retained on failure, and the back-end status prevails on success.
- High-risk impacts must be continuously visible and cannot rely on tooltips, hovers, or colors; secret and unrelated raw payloads do not enter the default UI.

## Acceptance

Covers first load, retained refresh, empty state, long list, stale, concurrent responses, cancel/retry/approval failure, keyboard, Light/Dark and
Desktop package. Web Verified Facts do not replace [Desktop Publishing List](../release/01-desktop-cross-platform-release-acceptance-checklist.md).
