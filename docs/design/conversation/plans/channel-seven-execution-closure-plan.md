# Seven Execution Blockades: Confirmed Boundaries and Closed-Loop Planning

2026-09-09: The user clearly replied "Okay, let's deal with it according to your suggestions", confirming the following cancellation and HTML
Product Rules. This document replaces the previous status of "these two items are subject to user decision" and does not mean that the capabilities have been implemented or that the test has been passed.
Continue to use dedicated recovery working tree, retain WIP; no commits, pushes, merges, no changes to real SQLite/credentials.

## 1. Cancellation is not a rollback, nor is it proof that any descendant will stop

- Cancel this task and its sub-Agents, no new operations will be dispatched, and other independent tasks will not be canceled.
- The Host tries its best to send termination signals to the execution process/process group it holds, and there are upper limits for upgrade killing and waiting for output.
- Separate logical cancellation, leader exit, stdio close, cleanup request results and descendant stop determinism.
  `killpg` returns, SDK idle, leader exit, and pipe closing do not prove that all detached descendants have stopped.
- When the stop cannot be confirmed, "Task has been cancelled, background process stop has not been confirmed" will be displayed; "All stopped" cannot be displayed.
  Retains generated output/modifications and diagnostics; does not automatically undo files or external requests.
- The unconfirmed state must be persisted and bound to run/attempt/toolCall/workspace, and cannot be cleared upon restart; automatic operation is prohibited
  retry/successor/The new write task and this unconfirmed execution result in overlapping writes. Read-only viewing and other isolated workspaces are not affected.
  Revalidation/user processing must be traceable and cannot be dismissed solely by expiration time or clicking retry.
- This cancellation of boundaries does not relax file and network permissions. There are already cross-directory hard link counterexamples that are still security issues that must be fixed.
  The user has accepted the risk that background descendants may continue to have access to their original approved resources instead of accessing unapproved resources.
- To safely surrender `yielded`, you still need to independently judge whether it can be continued; "cancel accepted" cannot be regarded as a stop receipt.

## 2. Three operations of HTML

| Intent | Default Handling | Authorization/Facts |
| --- | --- | --- |
| View source code | File viewer/code renderer | Do not execute page |
| Run web page preview | Ling isolated interactive preview | Project resource scope is limited and does not inherit daily browser sessions |
| Explicitly use system browser | Host-independent open action | User explicitly selects or binds approval for the call; does not pretend to be a restricted preview |

Isolated preview allows page scripts, but no Node/Electron/Ling bridge, any local files, default external network.
Project resources are served via controlled reads; path escapes, link aliases, MIME, navigation, popups, downloads, permission requests, and
There must be a clear strategy for closing windows. Intercepted resources/script errors/loading failures must be visible, and do not pretend to be running normally through static downgrades.
Starting the development server or installing dependencies is an independent command execution and cannot be a hidden side effect of "open".
The Host launch receipt only proves that the launch was accepted; additional UI proof is required that the page/window is actually visible.
Explicitly click on the system browser as the authorization, and there will no longer be repeated pop-ups; model requests use the existing independent approval link.

## 3. Module boundaries and implementation order

1. **Execution life cycle**: Independent process observer manages cancellation, timeout, cleanup and upgrade, limited output waiting.
   unified-exec only wires and saves structured observations; it must not further push platform process logic into the orchestrator.
2. **Persistence and Recovery**: Reuse existing SQLite fact bearers, compensate for stop risks and execution access checks; cover ordinary execution,
   Approval recovery, automatic retry/Q&A continuation. Model literals or error strings are not credentials for derisking.
3. **Restricted Commands**: Turn on Host policy, native executor, hard link protection and runner tool-before,
   Failure to do so explicitly fails without original spawn fallback, not only removing the readiness gate.
4. **Target and command binding**: User explicit commands maintain exact constraints; natural language targets allow model generation
   Specific call, but the lineage between the original target and the specific call must be saved, and the file/function/parameters and real execution results must be verified.
   Instead of disguising model commands as user original text, use Node executable whitelisting to complete it.
5. **Host Open**: Connect isolated preview/explicit system opening, approval, and production consumers with host-open receipt.
6. **Participants and Closure**: After launch, continue to verify owner, required participant, fan-in and final report release.
   Co-initiating blocking unblocking does not mean that these post-assertions have passed.
7. **Actual Acceptance**: Seven goals, exception/recovery regression, and then update the dedicated macOS QA package to leave behind with real models
   Checkable history and screenshots of general/private chat/channel/multi-agent/small projects. Do not replace the real app with static provider tests.

## 4. The original seven acceptance items will not change the business objectives.

Implementation record: After the executor is bounded and canceled, the Host command journal, preparation/start/completion boundaries, and shared tools have been connected.
Write risk checking and approval recovery; SDK no longer falls back to Bash execution on its own. 54 special projects have been passed.
This is still not seven or complete cancellation of security acceptance: atomic reservation of other write effects, coordination across Store physical scope,
Client display and traceable handling of risks, restricted commands and Host opening still need to be completed.
For details, see the previous stage of process observation (`cancel-process-lifecycle-handoff-20260909.md`) and
Host journal stage evidence and follow-up boundaries (`host-command-journal-handoff-20260909.md`).

| Number | Original target | Key points for acceptance |
| --- | --- | --- |
| 1 | Specified commands are not replaced by semantics | Original command constraints, real tool evidence, incorrect commands are not completed |
| 2 | Subsequent sessions open recent files | Historical target accuracy, authorization, actual opening and visible verification |
| 3 | Run Node after creating the file | Create dependency sequence, running evidence, partial failure will not falsely report success |
| 4 | Natural language Node verification | Files/functions/parameters are not lost, and users are not required to handwrite complete commands |
| 5 | Specify a custom Agent | Not to be replaced by the default Agent of the same role |
| 6 | Multiple Agents with the same role | Independent required participant, no evidence leaked |
| 7 | Finish after publishing the final result | callback publication source before completion turn not end |

The original detached counterexample remains. Product cancellation testing adds "clearly unconfirmed + prevent overlapping execution" based on contracts that have been confirmed by users.
Assert that the surviving process cannot be changed to stop successfully. Hard link out-of-bounds tests must still reject out-of-bounds.

Pending product selection: These two items have been confirmed, and there are no items to be confirmed by the user again. Implementation and actual machine acceptance have not been completed, and the project failed.
Continue to locate and repair; only make new specific decisions when it is really necessary to add system services/VM/permissions or expand boundaries.

## 5. Host command cancellation facts and execution access details

- Before the command is started, submit `host_command_prepared` in the original Run's `run_events`. bound captured
  workUnit/attempt/runtime/fence, toolCall, workspace logical path and physical path, actual cwd and command summary;
  Credentials from the original command are not written to the journal. Complete conflict checking and prepare records with the same `BEGIN IMMEDIATE`,
  Parent-child directories and symbolic link aliases within the same database are considered overlapping scopes.
- Preparation and activation are two boundaries. Prepare to persist first; verify the original owner in the write lock before physical spawning, use
  A one-time ticket in Host memory. Copying the public executionId does not gain launch or settlement capabilities;
  The SDK/model normal event API refuses to write these two specialized events.
- `host_command_settled` is released independently of Runner/SSE, allowing old processes to make up for post-final state diagnostics, but not allowing
  It relieves risk. `completed` Only for current owner, leader has exited, stdio has been closed, no stop reason and
  Signal exception; it does not prove that any detached descendants have all stopped. Other termination observations retain `stop_unconfirmed`.
- If pre-spawn synchronization fails, `not_started` can be recorded; if Host/database exception occurs after spawn, the actual child must be cleared.
  It cannot be regarded as not started. Settlement retains the committed prepared when the write fails. The first settlement is idempotent,
  Conflict rejection; use unique expression index constraints on the existing table, and the index is created during the migration phase after the table is created.
- Prepared without settlement is still blocked after restarting. Verify the settlement first before reading and then exclude the normal completion.
  Corrupted "Complete" records cannot be unlocked. There is no TTL, automatic retry, or model text unlock entry.
- Ordinary/Private Chat/Channel check risks uniformly during tool admission, after approval, and when approval is restored; known read-only tools can continue.
  Unknown tools are not automatically considered read-only. This check does not grant new file, network, or host permissions.
- Host command execution is on by default; turning it off explicitly means rejecting Bash instead of falling back to undocumented SDK execution.
  The Runner always registers the Host Bash wrapper to avoid the default /false switch bypassing authoritative results.

The current boundary of the unclosed loop is clearly defined:

1. The journal's atomic reservation coverage command; files/MCP, etc. are currently tool boundary risk checks and cannot yet be
   Actions that "pass the check and are actually executed later" are considered to have full atomic reservations. Need to be combined with existing lease/owner
   Link completion cannot claim that all write concurrency has been resolved.
2. The journal query belongs to the corresponding RunStore. When the same physical directory is accessed through different project stores, it still needs to be verified and
   Complete cross-Store coordination; different Stores do not automatically equal physical isolation.
3. The client needs to display "stop unconfirmed" and traceable independent verification/user disposition. The current security default is to retain blocking,
   There is no interactive dismissal process yet; it cannot be replaced by clicking retry or modifying history.
4. The above are all internal link implementation matters, not cancellation/HTML product selection yet to be confirmed. Restricted executor vs.
   The HTML isolation preview continues in the aforementioned order, and finally the real macOS acceptance is completed.

## 6. Native input snapshot link for restricted commands

2026-09-09: Native file-level input capture and Daemon consumer have been implemented, but channel command scheduling has not yet been connected.
This is not the completion of the original seven items, nor does it change the executor, target binding, host opening and real client acceptance scope of §3.

- The original workspace cannot get unbounded writes directly just by running the command. The input to the execution copy is pressed by the Host
  Verified range selection; native helper reads step by step using directory FD/openat, fixed root directory dev/inode,
  All directories and files refuse to follow symlinks. Unknown multi-hard link input refused read because of new inode copy
  Only subsequent writes can be protected, but previously unauthorized reads cannot be made legal.
- Only ordinary files are accepted. The default call budget is specified by the Host, with an upper limit of 64 MiB; after the FIFO is opened using non-blocking
  Reject to avoid waiting for the write side. After reading, compare inode, size, mtime, ctime, link count, and then restart
  Verify root and directory entries; any changes are rejected entirely and partial content is not output.
- Private pipes transport closed requests, chunks, and completion records. Host checks the identity of the helper, requests a random ID,
  Raw Run/Attempt identity, order, byte budget, metadata, process exit and final owner check.
  Cancellation, timeout, truncation, and error responses do not result in publishable input. Wire identity is not authorization,
  The hash provided by the configuration cannot authenticate the configuration by itself; subsequent connections must use the Host trusted packaging identity and real
  sourceFence verification, test callbacks cannot be moved to the production default implementation.
- Authenticated Host → Native Read → New inode copy → Temporary fixture for real Seatbelt/Node,
  Node outputs proof:7319, and direct reading of origin is rejected by the OS. This fixture does not prove complete dependency replication,
  Output writeback, multi-Agent, channel scheduling or packaged GUI are available.
- During subsequent access, it is necessary to distinguish the user workspace/original command and the actual copy cwd, and retain the input hash and source reference.
  Reuse existing command journal and atomic start guard; failure in preparation phase must be settled accurately,
  Risk records that are not started but never released cannot be generated. You cannot just remove readiness/approval gates.

For the actual code, red and green evidence and remaining range, see
Native input capture phase logging (`native-input-capture-handoff-20260909.md`).
There are no new product options for users to decide. Production scheduling, dependency semantics, and output publishing are still unfinished implementation matters.

## 7. Natural language Node calling target and specific command layering

2026-09-09: The production selector command, Host binder, and public binding verification have been connected; original item 4
It has progressed from "missing original command" to restricted command readiness blocking, but the scene is still not passed as a whole.

- Explicit commands still use `command`, and the complete command and its quote must belong to the original text scope of the current operation.
  Natural language Node calls use mutually exclusive `commandGoal`, retaining module, invocation and canonical
  source refs. The model cannot provide or authenticate itself to the Host's final binding.
- The first structured target is `node_function`: the module is the relative path of the bound workspace and the call is the current user
  Exported functions and JSON-literal parameters in the original article. Modules from other directive scopes must have unique explicit
  file_read/file_create/file_edit depends on; binding and saving inputOperationId, you cannot select only the first file.
- Host generates the actual command determined from the target, using dynamic import, named export/CommonJS own property,
  A single await call and the actual return value. Missing functions, failed imports, or rejected Promise all retain non-zero failures.
  Host does not eval user expressions and does not disguise the generated shell commands as user original text. URL encoding and shell
  Quoting is handled hierarchically, rejecting unencodable paths, arbitrary expressions, non-finite numbers, and over-budget inputs.
- The original goal is saved in commandGoal; the generated exact command is saved in effectScope and the existing
  commandMatchPolicy. Shared protocol check recalculation generation command and input range, check dependencies and fingerprint,
  Therefore, you cannot just recalculate the plan fingerprint and replace the parameters, modules, or final commands with another target.
- Reuse the original exact match before approval and the real commandEvidence verification after completion, without adding a shortcut for success determination.
  Even if a command prints the same result, it cannot replace the original function call. The measured Host results enter SQLite
  Afterwards, reopening the Store still retains the target, Run/Step/participant ownership and evidenceActionIds.
- This only closes the binding for the defined Node function target and does not replace normal shell capabilities, arbitrary natural language targets,
  Dependency tree parsing, input isolation or output publishing. Without full execution the backend is still explicitly blocked and environment/network permissions are not relaxed.
  The internal wiring of other target types remains as planned and does not require the user to change to handwritten commands as a permanent solution.

The evidence is shown with the unfinished production execution entry.
Node target binding implementation record (`node-goal-binding-handoff-20260909.md`).
Pending product selection: No new additions; executor, host opening, and real macOS App acceptance remain pending.

## 8. Restricted command backend, real permission re-verification and channel scheduling wiring

2026-09-09: "Not yet connected to production scheduling" in §6/§7 is the status at that time. Update to this section: Configuration injection has been completed
Real backend and channel call chain, 10 native exception/isolation tests, Node evidence/SQLite reopen,
Real Pi Channel natural language Node scenarios all pass. The original seven-item default matrix and packaged GUI are still not complete.

- Trusted Host bootstrap provides fixed path and hash of helper/executable; runtime does not depend on project,
  model or PATH to select the backend. If not configured, it is still explicitly rejected and does not fall back to raw spawn.
- Unified Bash entry revalidation unique owned exact command, immutable Run/Step/participant, dependency
  evidence, original sourceFence, current policy and durable approval. Before preparation, after asynchronous capture,
  Repeat the verification in the atomic start callback; resume approval through the new Attempt lineage of the real resume_pending.
- The original workspace is separated from the execution copy. Only new inodes that are explicitly authorized to be copied are copied. Input is read-only and scratch is writable.
  The Host environment is not inherited and the network is not granted. Keep the original command/cwd and actual argv/cwd, enter hash/source refs,
  Use existing masking rules for actual argv. The copy does not change the semantics of the conversation context.
- The journal first persists prepare, then prepares a copy, and finally checks and spawns within the same write lock.
  Failure before preparation/startup is accurately recorded as not_started; cancellation after preparation cannot leave permanently prepared.
  Unknown stops keep quarantined files with risk records and do not claim all background descendants stopped.
- Dependency evidence reads within atomic launches use an explicit read-only transaction window. Nested projection cannot be written, cannot be opened or
  Commit another transaction; foreign transactions not explicitly identified still refuse to be compiled.
- This round does not add SQLite tables and does not modify the real history. runtime, authority, UI/projection maintain module boundaries.
  Actual resource packaging, full dependency/output publishing, Host HTML opening, and macOS GUI acceptance are still within the scope.

For complete evidence, test migration instructions and remaining scope see
Restricted command wiring implementation record (`restricted-command-dispatch-handoff-20260909.md`).
Pending product selection: No new additions; the above-mentioned special projects shall not be expressed as completion of the original seven projects or the overall plan.
