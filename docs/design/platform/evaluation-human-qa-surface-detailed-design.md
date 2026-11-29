# H09 Visible QA vs Fixed Labor Report: Implementation Contract

Date: 2026-10-10. Inherits `29ed9745`, does not reimplement 159/160.
Only desensitized products reviewed by QA enrollment and Host; the user policy has been confirmed and there are no new options to be added.

## module boundaries

- Contracts/Core: Fixed pagination after enrollment JOIN under namespace, and real SQLite atomic report readback.
- Daemon: Private Main ingress, trusted lineage checksum and report-only producer; does not open ordinary API.
- Desktop Main/preload: fixed canonical workspace, exact owner/URL, cleaned epoch fence,
  Expose narrow `list` / `generateReport`, reuse single `submit` / `cancel` / `inspect`.
- Web settings: independent QA panel within startup and diagnostics, pure asynchronous controller, view and focused testing separated.
  No feedback forms or reports will be inserted into the running timeline, and no session copy/summary will be added.

## Listing and Quarantine

The list has a default of 25 items and a maximum of 50 items, including completed/unknown and all tasks with clear enrollment.
Cursors must belong to the same fixed namespace; filtering and JOIN are completed before LIMIT, and worker queued selectors cannot be used.
The Renderer does not select a workspace/namespace, provide arbitrary paths, or review artifact content.
Main returns the trusted binding of fixed configuration workspaceCwd and canonicalWorkspaceCwd; check before and after each read operation
The configuration path realpath still points to the fixed canonical workspace, and invalid/alias redirects refuse to return. The UI only accepts these two
One of the Host validation paths, the other cwd rejects the entire page; does not relax isolation through Renderer self-reporting aliases or just removing comparisons.
Workspace/capability/ Select task switching to immediately erase the old snapshot. Late success, errors and reports cannot be written back to the new scope.
List reading only occurs after the user expands the QA area; bounded paging is triggered by the user, without background collection or automatic full loading.

## Single feedback and unknown submissions

After selecting the registered task, inspect first, and do not open the submission before obtaining the trusted current head.
No head only adjudicate; active head can correct/revoke, bound to exact event; revoked head does not re-adjudicate.
Only a clear submit click creates a new requestId and calls the native single-item confirmation; the UI form itself is not identity authentication.
Submit, report and inspect serially; duplication is prohibited during submission and exact requestId can be canceled, but canceling the return does not mean that it has been rolled back.
When there is no response or submission_unknown, the requestId will not be changed and the requestId will not be changed and re-authentication will not be performed automatically; inspect will be read-only first.
The pending/unknown status prohibits new submissions. Also inspect the fact first after a successful commit, rather than infer persistence with a button click.
Exceptions only display the fixed security error code/description, and do not render the original error, stack, key or server body.

## Fixed report-only producer

Users explicitly generate reports with `{taskId,eventId,revision}`. Report binding complete enrollment/event/consumed intent,
payload digest, durable audit seq/action, five artifact byte pins, configuration, and rubric lineage.
The readback is missing, audited inconsistently, or sealed bytes drift to unavailable, which does not rely on the existence of fields to prove trustworthiness.
The report does not forge 137 humanGrade, does not increase promotion samples/thresholds, and does not consume model quota.
Does not leak OS bindings, confirmation keys, original artifact bodies, credentials, or normal session content.
What is obtained during generation is fixed report content; subsequent inspect only changes the independent currentness (current/stale/unavailable).
Correction/withdrawal does not overwrite the old report, does not roll back the old pass, or silently generates a new report; generating a new report must be explicitly clicked again.
This report is a read-only derived product and does not claim to add durable report tables, background report storage or historical automatic migration.

## Verification and remaining thresholds

Core: real temporary SQLite, paging common prefix/foreign cursor, final task, lineage/pins/audit drift and read transactions.
Daemon/Main: true private HTTP, strict DTO, scope/owner/epoch, response budget, no-auth escalation.
Web: scope/selection late results, duplicate submission, unknown read-only recovery, paging, correct/revoke, stale report retention;
Real TSX rendering checks for visible states/unauthorized fields/bounded lists and does not call surrogate tests packaged acceptance.
Native window scrolling/cancellation and real user authentication, subject to budget Provider completion, official Office source approval,
Mobile native and owned macOS12 type acceptance still requires independent and real evidence.
H10 The root budget is not answered and dynamic children are not enabled; the overall goal is active. Root checkout and independent writer WIP are not modified.
