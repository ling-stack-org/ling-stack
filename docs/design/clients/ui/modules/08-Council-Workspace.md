# Council Workspace

## Product Boundary

Council is a managed collaboration configuration, not another running engine. The current UI only projects Core/daemon's existing list, health,
create, clone, members, channel policy, settings, pause/resume and archive capabilities.

- Council of `source=user` is editable; `builtin/template` is read-only and can be cloned to produce a custom copy.
- Health is the authoritative report with `generatedAt` and completeness; Ready must not be displayed if it is missing, expired, truncated, or has not been refreshed after mutation.
- There is currently no stable Council runtime provenance and no runs, success rates, or schedules can be inferred from members, channels, timestamps, or Health.
- No new Delete, Restore, Archived catalog, approval engine, permission state machine, or database/API fields are added.

## List And Selection

- Search matches user-visible name and description; filter uses only true source/lifecycle/readiness.
- Only one main state is displayed per line. partial Health can show a clear finding, but cannot prove that other objects are healthy.
- initial loading uses Skeleton; refresh retains the old list and marks it as stale; old requests must not write new objects when switching Council.
- The long list scrolls internally, and the operation column is fixed; select a row to open the Workspace, and no duplicate "Details" button is added.

## Create And Clone

- Create only collects the names, descriptions and member configurations supported by the current API; verify required fields and duplicates before submission.
- Clone explicitly copies what configuration, not runtime, health, approvals, or history; the response is the authoritative source of new objects.
- Retain user input on failure to save; select a new Council on success. Managed Council editing actions are always directed to Clone.

## Members

- Member order only expresses management order and does not imply scheduling priority. The first version uses up and down arrows without adding drag semantics.
- Add, enable/disable, reorder, and remove all pass PUT through the complete member array; read the latest fingerprint before submitting, and detect
  The remote end is not covered in case of conflict.
- Wait for the updated Health generation after PUT is successful; the saved member configuration will not be rolled back if Health refresh fails.
- Removal only cancels Council membership, does not delete teammates, and does not change direct channel membership.
- Builtin/template members are read-only; the status will first display clear findings such as missing, hidden, and not enabled, and then pending/ready.

## Channels

- Channel policy only manages existing references to Council and channels, and does not cover direct members of the channel or individual teammate models.
- Save with server response as authoritative; use identity guard when switching channels, council, or old requests return.
- When Council paused/archived or readiness is incomplete, the UI clearly states the impact and does not fake the runnable state.

## Settings And Archive

- Customized Council can edit name, description, pinned and active/paused; dirty draft is separated from authority.
- If saving fails, the draft will be retained, and reset will return to the latest authority. Lifecycle actions use independent busy.
- Archive uses a shared Dialog; duplicate submissions are prevented during submission, the Dialog is retained upon failure, and is removed from the active list upon success.
- Archive is not permanently deleted. Core is responsible for cleaning up channel references, and the front end does not send a second pseudo cleanup.
- The managed Council does not send PATCH, only shows read-only boundaries and Clone.

## Presentation

- Page uses list + on-demand Workspace/Inspector; default layer does not display raw ID, workspace ID, payload, route or timestamp.
- Failure is close to the owning panel; obvious list changes no longer append successful Toasts.
- `1280x800` The form has a single column and the action does not obscure the identity; Dialog, list and Inspector each have a unique scrolling owner.
