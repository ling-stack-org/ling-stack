# C01 path reference and command working directory boundaries

Status: Source code fixes and four read-only regressions for the new packaged GUI have been passed; the full mini-project and the entire packaged acceptance have not yet been completed.
The only implementation tree remains `ling-e6-continuation/ling-stack`, do not change the root checkout.

## R8 input coordinate contract closing (2026-10-25, under implementation)

R8-C1 actually stops at `inputs.path`, the original rejected candidate is not persisted and cannot claim to have restored its specific fields.
Standalone temporary directory probe capture030/031 Confirms representation ambiguity of existing candidate contract: None `relativeTo`
The canonical input will be spliced ​​into cwd again; mixing operand surface references with canonical references will be rejected.
This is not an authorization expansion issue and cannot be resolved by re-issuing the prompt word or removing the source check.

Starting from this slice, the candidate path is consistent with the coordinates of the existing persistent binding:

1. No `relativeTo` of `inputs[].path` / `commandGoal.module.path` Always relative to workspace,
   and `workingDirectory` Existence is irrelevant; the Host does not guess coordinates by file existence, basename, or prefix.
2. only explicit `relativeTo` Change the path anchor point. command input/module can be quoted verbatim
   `cli.js`、`../records.csv`, respectively refer to independent canonical workspace-relative directory anchors.
   The anchor origin directory must be checked before normalization and cannot be allowed to `../` Erase symlink or non-directory.
3. Paths and anchors each have true source references; the current source must belong to the responsibility block of the current operation.
   Historical materials are still only obtained from the canonical source registry, and no new execution intentions are obtained from this.
4. `workingDirectory` Only determines the process startup location. Original command, owner, projectInputRoot,
   sandbox/approval, producer dependsOn, Run/Attempt/fingerprint/evidence check unchanged.
5. Only explicit anchor form normalization of command input/module `..`; Ordinary file targets are not relaxed.
   Persistent inputRefs/modulePath remains canonical workspace-relative; does not change tables, history, or freeze Run.

Synchronously modify selector prompt, binder and native regression. Old cwd regression changed to explicit anchor point fixture, retaining its
argv, canonical input, out-of-bounds and import assertions; new counterexamples cover canonical without repeated prefixes,
No anchor does not implicitly match cwd, source/directory verification and producer exact matching. Old capture and true failure retention.
This slice cannot be recorded as C01/packaged acceptance before the new package real project is passed.

## The latest real GUI return (2026-10-25)

New package ASAR `ffc306b6660098034c5054fa780f73ed56de96dcafebc8eaebb386ec9451cbc0`，
UI tasks `E6-C01-CWD-R6-20261025-1453`，Host workflow
`workflow_9f30e6f6-3113-4ff8-9348-62c51cd6e0aa` Has succeeded.
The two independent Runs of Engineer/QA each actually read the constraints and execute their own precise Node commands;
Host cwd, staging topology, original argv, exit0 and input source are all documented. Prepare/settle once for each command.
The SHA of the original 8 files remains unchanged; the parent task is still running before the QA final state, and there is only one valid parent result in the end.
The evidence is located `output/e6-20260928/p3-bash-cwd-contract-live-20261025/`：capture010/011、
`r6-after-qa-approval-host-lineage.json`、`r6-terminal.png`、`r6-terminal-full.txt`。

Scope limitation: Only four read-only static collaborations and this cwd repair are certified, and the complete two-file project is not certified.
Dynamic delegation/whole tree stop or full resume pass. Successor R7 real failure: Intent JSON parsing error was
The accepted reply fallback swallowed, the workflow was not created, and the normal reply error claimed that there was no tool.
Failed screenshot, AX, capture012 reserved; cannot overwrite it with R6's success.

R7 successor repair contract: compression retry, format correction, and source binding correction share up to two selector calls;
Published when still unresolvable Host-owned `channel_intent_selection_failed` blocked result,
No normal reply model is called, no execution plan or additional permissions are generated. The diagnostic item is a semi-persistent recovery anchor,
Replay/restart of the same source does not duplicate selections or releases. Host apply/persistence exceptions must be retained upwards,
Selector exceptions cannot be mixed in, and diagnostics cannot be used to cover up lineage gaps in created proposals.
The error-proof clarification of legal ordinary replies and independent answerable content remains unchanged.
Verification: New exception regression 14/14; complete clarification, operation bindings, and capability blocker documents 47/47;
The channel-workspace public entrance is directed to 1/1; compilation and diff-check passed. Four complete regression files plus one entry
62 items in total, no failure/cancellation/skip; not channel-workspace full file, Daemon full set or real external model verification.
Independent incremental review of three files with exact bytes 0 unclosed loop finding, evidence capture018–022 and
`intent-failure-independent-review-20261025.md`. Haven't repackaged it yet for re-inspection.

The R5 requirement restatement is confirmed to be a current-turn sourceQuote constraint, not a SQLite history loss;
Subsequent design must be based on the user's explicit acceptance and canonical historical sources, and the source authority cannot be directly canceled.
R6 approval pending prompts independent investigation; each real command is only executed once, and the original failure history is retained.

The following is the original design and implementation history. The current execution sequence is based on the above checkpoints.

## 1. Recurring root causes

The real C01 request is executed in the project subdirectory `node cli.js ../records.csv`, get it in advance
"The path is not within the current workspace" reply. The root cause chain is as follows:

1. `composer-input-parts.ts` From the text recognition path, the original mapping submissions all included the lexical recognition results.
   marked as `source: composer`, mixed with explicit file references.
2. `ling-agent-turn-envelope.ts` All these references are resolved against the workspace root,
   The command operand `../records.csv` Marked as blocked even though the real command working directory should be within the project.
3. `channel-intent-selector.ts` Check blocked file refs before model intent selection,
   The entire round of requests was therefore changed in advance to document out-of-bounds clarification.
4. Ordinary conversations and private messages canonical ingest will also uniformly rewrite the original source as `explicit_text`，
   Simply changing the channel judgment is not enough to preserve the same semantics.

This is two different things than tool boundary refusal to truly cross the boundary, which cannot be achieved by allowing arbitrary `..`, delete approval,
Give the command read access to the entire workspace or change the shell command to `cd ... && ...` to bypass.

## 2. First slice: Text lexical references are not upgraded to file read requests

Achieved this round:

- New `source: inferred_text`, only represents the display path identification of the main text.
- The actual submissions and channel previews of the three conversations are written to this source uniformly; the text, path labels and jump information remain unchanged.
- HTTP verification, Core SQLite parser, canonical ConversationItem, normal prepared
  request and private chat ingest retain this source without downgrading it to unsourced or upgrading it to an explicit request.
- Channel turn envelope does not do stat, cache content loading or out-of-bounds clarification on inferred refs.
  The original literal content remains intact in the body for the model to understand.
- The model context of normal and private chat no longer lists it as "Workspace file references" repeatedly.
- `composer`(explicit submission),`explicit_text`、`api` The original file boundaries remain unchanged;
  independent `file:` / `path:` Explicit syntax is not obscured by same-path inferred tokens.
- No historical records will be migrated, no new tables will be added, the allowed range of commands will not be changed, and frozen runs will not be modified.

Verification: New `inferred-file-reference-boundary.test.mjs` true on original dist
5 fail / 3 pass; 8/8 pass after repair and compilation. Failure covers errors materialize, HTTP enum,
Canonical source upgrades, model selections are blocked early, and explicit references are obscured by same-path tokens.
After the repair, all three types of explicit out-of-bounds rejections are still passed.

Currently 6 adjacent Daemon files 88/88 pass, no skip, including normal request, private chat
ingest/context, intent clarification, prepared execution/no-replay. Web typecheck exit0;
Contracts Continuity v2 14/14, private chat timeline 23/23 both exit0.
Expand the adjacency's process/log to
`output/e6-20260928/run-inferred-reference-adjacency-20261025.mjs` and
`inferred-reference-adjacency-20261025.log`;The actual exit1 of this batch: additional Daemon 291/291,
Core persistence 29/29, Contracts full set 95/95 passed, Web 775/797, 22 fail.

### Web adjacency failed and closed (not new package GUI)

22 failures were reproducible reliably in a single three-file combination, actual exit1. Two types of reasons:

- `workspace-client-view.types.ts` Import using Core root entry `AiTeammateTemplate`，
  Violates browser boundaries; use existing ones instead `@ling-stack/core/skill-types` Subpath, no new export or run logic is added.
- #584's combined model control replaces the old inference button, but old C011 tests still require the old button class,
  The new control also does not retain the original inference closing instructions and dedicated accessibility labels. Keep the combination control,
  Make up for it `Thinking off`, closing description and `Selected thinking mode`, the test is changed to verify the real new control,
  Instead of restoring the old UI. Off does not send thinkingLevel, high sends the original value, and the verification that cannot be submitted due to locking is retained.

Repaired three-file orientation 75/75, Web full set **797/797**, zero fail/cancel/skip, actual exit0;
Web typecheck exit0. The new full set only reruns the affected web and does not repeat the passed Daemon/Core/Contracts.
runner `output/e6-20260928/run-web-boundary-repair-20261025.mjs`，
log `web-boundary-repair-20261025.log`，SHA256
`34d8bad72bfe379e7de73d0ac7ba258908624b6c4eb0b58cb0cf80a56dd6eda8`。
1867 The fingerprints before and after input are the same:
`aca0ee3c0b0cdd30fa774eae1a2be10560c3fae79123e89cea63d304b289edfc`。
session58138 has actually exited 0, no longer waiting. This is evidence of auto-regression and SSR consumer, non-packaged GUI.

## 3. Second slice: source-bound cwd of each command

The source code link has been connected and is undergoing expanded regression and independent delta review; it has not yet entered the new QA package or GUI acceptance.
The first slice only corrects early false stops. Originally, there were other features such as Run/tool ​​cwd to force equality, command input to prohibit parent operands, and
Staging is always executed from the workspace root. The Pi still passes session cwd, there is no assumption that it supports per-command cwd.

The current implementation remains `Run.cwd` Is the authoritative root of the workspace, and separately freezes the working directory of each command:

1. Candidate/Host binding adds optional workspace-relative `workingDirectory`，
   Comes with the user sourceRefs of the current operation. The default indicates the original workspace root, and the directory is not inferred.
   Directories cannot come only from script path prefixes, historical model text, or candidate `verified=true`。
2. The original command remains matched verbatim and argv is not silently rewritten. Input can be parsed relative to this explicit directory,
   But persisted inputRefs must still be canonical workspace-relative paths.
   `project/../records.csv` can be normalized to `records.csv`;over workspace
   Changes to the path and symlink/directory identity continue to be rejected and the path validator cannot be relaxed globally.
3. Host selects the cwd from the only matching immutable operation and does not trust the model's arbitrarily specified tool cwd.
   If the tool explicitly contains cwd, it must be consistent with the directory it is bound to. Approval of the original working directory displayed,
   normalized action / similar-command grant, operation fingerprint and journal
   This directory must be bound, and the original approval cannot be reused after changing directories with the same command.
4. Preserves staging's workspace topology; actual processes are in `staging/workspace/project`
   At startup, reading parent input can only hit independently authorized and captured `staging/workspace/records.csv`。
   Do not change the staging root to project before copying externally. `../`, nor expand the project input scope.
5. sandbox policyHash, operationHash, real original/execution cwd, input capture and
   action evidence records the same choice. Directory identity is rechecked after asynchronous preparation and before atomic start.
6. Approval recovery, SSE reconnect, and Daemon restart only use frozen binding and do not reinterpret the original text.
   Stale writer, directory replacement, and unsettled effects continue to be blocked and executed tools are not replayed.

Implementation location: Contracts binding/goal/validator and Host selector retain source and canonical input;
`workflow-command-cwd.ts` At the entrance of approval, Broker, unified exec and restricted dispatch
Unified binding of frozen directories.`restricted-command-directory.ts` Capture and review before asynchronous boundary, spawn
dev/ino of the directory chain. The original Host protected actor still uses the Run workspace root and does not expand its permissions.
The fingerprint of the similar-command proposal is incorporated into the cwd; the persistence rule derives the cwd from the original source approval,
No trusted source mismatch, no new SQLite table or column. Run directory for approval and setting UI display rules.
Fixed the Office authored list to explicitly add two new modules, which only register input and do not automatically update approved.

Directional evidence: new binding test 6/6; runtime/SQLite/Broker/fan-in 5/5.
Five scenarios of real native conformance have been executed and passed: approval/directory/journal consistency, unauthorized parent input rejection,
Directory replacement rejection after preparation, force replacement rejection during async capture, cwd-relative import for Host function target.
Using the current dist and the unchanged helper/Electron resources in the old signed QA package, bootstrap actually executes the codesign,
verifyBundle is not overridden. It is not proof of the new packaged GUI; the official package regression is in the process of saving non-overwriteable logs.
Previously, the new fixture leaked Run owner, mistakenly required any node script to have a prefix rule, and did not differentiate between macOS canonical
`/private/var`, synthesis tool_end The problems of missing formal result fields have been corrected in testing, and product inspection has not been relaxed.

Necessary regressions include: actual subdirectory Node command with explicit parent data; error/no source quote;
Unauthorized parent file, workspace escape, symlink/directory replacement; same command with different cwd will not be reused for approval;
Approval pending/retry/restart does not change cwd; there is no original root behavior of workingDirectory.
After completion, perform an incremental independent review of the corresponding runtime/permissions/packaging input, update the accurate QA packet, and repackage the new package.

## 4. Complete boundaries and connections

### Third slice: Approval consistency between model-visible cwd and three sessions

Subsequent QA packets are initiated and C01 R4 is actually sent. Engineer is explicitly blocked after reading: Bash schema
Without cwd, the model cannot simultaneously satisfy "subdirectory execution" and "command verbatim unchanged". This is not a successful execution of the tool,
Run succeeded cannot be used instead of workflow/step evidence; QA has not been run yet, and the original failure is retained.

Runner is now publicly optional `cwd`, the relative path is still based on session workspace, and the parameters are handed over as they are.
Host, do not change command, do not change `Run.cwd`, no SDK local Bash fallback. When parameters are omitted,
Typed workflow uses the immutable operation directory; ordinary/private uses the session root directory.
The typed explicit parameter is only a consistency check with the frozen directory and cannot grant permissions to another directory or additional files.

To expose this parameter, you must also complete the Host entry for normal/private chat. The original legacy branch directly returns session cwd.
The subsequent execution normalizer consumes input.cwd, resulting in approval display, approval fingerprint, and similar command rules.
Forked from the actual process directory. Real temporary SQLite/native producer return has reproduced the root directory once approval and rules
The subdirectory command can be started incorrectly, and the channel cannot be repaired or the directory can only be displayed in the UI.

shared `normalizeBashWorkingDirectory` Select effective cwd before approval; same result throughout
approval payload/proposal, rule matching, Broker identity and original launch checks.
The final execution normalization reuses the same function and rejects non-strings, blanks, and directories outside the workspace.
Maintain the Run workspace authoritative root, original command/input, typed immutable authority, and original permission policy.
Directory selection is not read authorization, nor is it Full Access; the original file /sandbox/launch verification must still pass.

The new regressions respectively cover: idempotent binding of ordinary and real teammate Run; approval events, persistent payload,
The new rule is consistent with the actual result directory; the root directory is approved once/the rule cannot be used for subdirectories; zero producer,
Real Host no-start; can be executed after valid subdirectory approval; original typed consistency/malformed rejection.
Runner 17/17 and full set 569/569 passed; Host final 10 complete files 215/215, real macOS
Native conformance 5/5 are all actual exit0, zero failure/cancellation/skip; regression freeze input is consistent.
9 files were finally independently statically reviewed with 0 unclosed loop finds, and the original source factory was prevented from directly calling the root grant.
The new ordinary raw example uses Node's default file process isolation and does not clear the product's sticky actor history.
This is not the entire Daemon set or the new package GUI result; the next step is to update the specific QA packet, repackage, and recheck C01 with the new nonce.

### Internal boundaries completed after independent review

The previous expansion returns (444 Daemon / 183 Core / 95 Contracts / 797 Web / 5 native) and
1,466 Office source closures were actually passed, but an independent review still found three uncovered entries.
The default directory of the typed command must be the same as the explicit directory to verify the real evidence cwd; private chat shared admission
Inferred refs cannot be treated as real file requests; the source of normal queue/interrupt must run through
HTTP, SQLite, pending projection and continuation request cannot be upgraded in subsequent rounds.
The file list of intervention prompt must also exclude inferred refs, and the original body remains unchanged.

The cross-run dependency command has also been reproduced using formal SQLite/action projection: the consumer cwd verification will be rejected
Proof of correctness from the producer may also result in the wrong catalogue. typed dependency now click frozen cwd of owning Run
Verify that you cannot rely solely on the action command and exit0. The generic rules of history without typed binding remain unchanged.
All of the above have RED→GREEN, the current orientation is 64/64; the full set of new bytes and the difference are yet to be independently reviewed. For details, see
`output/e6-20260928/cwd-boundary-review-repairs-20261025.md`, do not regard the previous one as completely green as the proof after repair.

`7f214629` It has been pushed and read back according to the remote exact hash, which is the evidence checkpoint before the first slice.
The original Daemon returns completely 7534 pass / 0 fail / 12 existing skip only overwrites the old frozen input.
It cannot be directly claimed to cover this round of new source code. The original raw evidence log has not been rewritten.

In this round, the QA package has not been re-released, the above-mentioned new source code GUI acceptance has not been done, no PR has been created/main has been merged, and it has not been released.
Recently built-in Cua request timeout, old Main/Daemon PID and 17928 listener are no longer there;
This does not mean that the client has passed, nor can it be claimed that the screen is still locked. When restarting, use the original owned-profile first.
Parameters and isolation port, and then check the real process ownership. Daily instances cannot be launched without parameters.

Continue the second slice to expand the regression, independent review and new package retest, as well as the new real two required participants/full project C01, and then continue the overall plan
Disconnect/restart, dynamic delegation, Office GUI for P3, and P4 H09. Do not repeat P1 resource reconstruction,
Duration formatting, old CPA cap surveys, or old completed tests.
