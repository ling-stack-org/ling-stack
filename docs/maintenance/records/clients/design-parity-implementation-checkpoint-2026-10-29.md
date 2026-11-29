# Design Reference Implementation Checkpoint — 2026-10-29

correspond [Design reference list](../../../research/codex-claude-borrowing-matrix-2026-10-28.md)。
The current implementation tree is `ling-design-parity/ling-stack`, branch `codex/e6-safe-continuation`，
HEAD `071cbb8514b03d08154052153954c64045d142dc`;The following increment has not yet been committed, pushed, or merged.
This record continues the original packaged acceptance owning plans and does not change the research, prototype or test pass into full product acceptance.

## Current implementation

- A03: A single command can be viewed and copied completely; command-only history can be expanded. Full log entry only accepts
  The owning item already has an artifact source ref, and the real operation lineage is retained; it is explicitly unavailable without evidence.
  The action identity of command replication feedback is preserved with recursive Timeline reconciliation.
- A06: Read anchor point, relative offset, tailing and explicit expansion preferences to enter the local view snapshot, press Daemon, cwd,
  Surface and thread isolation, limited capacity and TTL, no text, keys, permissions or execution status saved.
  Restoration preferences are separated from the current interaction: the collapse of restoration cannot cover subsequent running/attention details, and is automatically expanded
  Persistent preferences are not overridden; the current explicit action replaces the restored intent.
- A07: File "More" uses a shared view store, virtual remount and reload retain user preferences.
  The real first private chat also reproduces the persistence gap when metadata arrives late: canonical can already display the file card.
  Feed's `threadId` The prop has not yet arrived, resulting in no persistent scope for the first expansion. Now changed to priority
  prop, otherwise use verified `canonical.directThreadId`;Do not borrow canonical thread id.
  Delayed workspace/canonical GET + actual browser use case for Composer SSE has obtained RED→GREEN,
  This subsequent fix has not yet made it into the real QA package described below.
- B06: The original bounded writer is connected to Run, normal conversation, channel and private chat entrance; pre-header failed
  Still returns JSON, post-header fails and goes to SSE. Slow reading/disconnection only closes observation, Host-owned Run
  Continuous unique settlement. It does not claim to have completed all SSE entrance audits for the entire warehouse.
- Ordinary checkpoint: only for canonical `unifiedExec` Corresponds exactly to Host normal-close
  A positive non-zero exit from bash, allowing the original failure results to be saved and progress to the next model boundary. Verify command/digest,
  cwd's persistent lexical/real path mapping, run/task/call, observation and ownership history Attempt;
  reserve `isError:true`, the synthesis is not successful. Pending approval, missing receipt, old owner, unsettled or
  The unknown Host operation continues to be denied; compaction does not enable this exception.
- CodeBlock: The real Chinese log once mislabeled the UTF-16 length as bytes; now it displays the size in UTF-8 bytes.
  The number of characters is still used for the original folding threshold, and the copied content remains unchanged. Actual component rendering checks for empty text, ASCII, Chinese and
  emoji, adjacency blocked narration 12/12 passed; pending new package verification.
- Native Write: Fixed inline worker built with CLI single bundle, model data only goes to stdin.
  Electron Node-mode uses the original Supervisor's trusted pin to verify with existing resources when running. If it is missing,
  Denied; the sandbox only adds verified fixed runtime roots and does not open the entire App.

## This real verification

Local logs are located at `.gstack/tmp/`. Different inspections have overlapping coverage and are not added to the total acceptance quantity.

| scope | actual results | Logs and borders |
| --- | --- | --- |
| Core full set | 4572/4572，exit 0 | `design-parity-core-unit-final.log`;The historical library fixture removes the subsequent overlay and does not change the production migration. |
| A06/Command feedback adjacency single test | 49/49，exit 0 | `design-parity-reading-feedback-green.log`;The original attention, same value set, and retain failure logs are saved as |
| command/file/read-browser combination | 14/14，exit 0 | `design-parity-reading-attention-browser.log`;Production components + synthetic fixtures, not packaged GUI |
| A03/A06/A07 Independent content review | There are no unresolved findings for the current qualified increment. | `design-parity-ui-independent-review.md` With 34 files hashed; not full PR review |
| B06 normal dist | New test 8/8, channel stream 3/3, both exit 0 | `design-parity-sse-canonical-*.log`;Real HTTP/SQLite, Runner is a network-free synthetic execution |
| B06 life cycle | 14/14，exit 0 | `design-parity-sse-lifecycle.log`;Isolate dist, and also have the first 87/87 combination, do not pretend to be a unified matrix |
| Native Worker Returns | 272/272，exit 0 | `design-parity-inline-worker-regression-replay.log`;The original 271/272 failure and the original singleton replay are retained, and the deadline has not been changed. |
| Node/Electron Seatbelt | 2/2，exit 0 | `design-parity-inline-worker-runtime.log`;Electron runtime pins are mechanism fixtures, not production authorizations |
| Actual esbuild converted Worker | 2/2，exit 0 | `design-parity-inline-worker-bundle-recheck.log`; dist/source two-mode single ESM, Node/Electron true execution; non-complete ASAR |
| Codesign Test Fixture Consumer | 130/130，exit 0 | `design-parity-codesign-fixture-verified.log`; Fixed preloaded module to resolve accurately and not open real FS passthrough |
| CLI bootstrap | 3/3，exit 0 | `design-parity-daemon-cli-bootstrap-recheck.log`;Real CLI/FD3/FD4, resource and service side effects are fixtures |
| Codex lifecycle / workflow path | 91 pass、5 skip，exit 0 | `design-parity-native-lifecycle-path-recheck.log`;skip is retained as is, regardless of passing |
| Office source-input guard | 1405/1405，exit 0 | `design-parity-office-source-inputs-final.log`;Real esbuild, native/compiler/signature is synthetic |
| Local documentation link | 509 copies of Markdown, exit 0 | `design-parity-doc-links.log`;Only verify that the local target exists |
| First private chat scope | Browser 2/2, Neighbor 37/37, Web Type Check exit 0 | `design-parity-a07-private-scope-receipt.json`;The actual first expansion of the lost RED and the first save after repair, Diff/switch, explicit collapse and reload GREEN are retained respectively, and the new package GUI is not replaced. |
| Ordinary failed bash checkpoint | Core adjacency 269/269, Daemon continuation whole file 48/48, final SDK crash/recovery 2/2 | `design-parity-closed-failed-bash-receipt.json`; The Core positive example and the original RED of the real SDK are retained, and both exit0/exit7 examples passed in the end. exit7 The original error enters the recovery SDK/provider wire once each, and the marker is always 1 line; there is no repeated command or rewriting of the original terminal Run |

The two complete set of failures of Terminal have not been reproduced in the original file 28/28. There is no stable root cause and it is not said to have been fixed.
The entire set of old Daemons are rebuilt across dist, and are only retained for diagnosis; failures cannot be erased, nor can they be used as current
Freeze the candidate's full set of passing evidence.

The subsequent formal freezing of the entire set has ended naturally:`node --test --test-concurrency=1 test/*.test.mjs`
actual **exit 1**，8,009 tests / 7,993 pass / 3 fail / 0 cancelled / 13 skip，
It took 3,330,145 ms. The input of 8,215 items and 248,189,937 bytes before and after is exactly the same.
The identities of the 568 test inventories and Node are consistent, with no new additions, deletions or changes; this is not a cross-build result.
full log `design-parity-daemon-unit-frozen-candidate.log` The SHA-256 is
`2f6c89fe7823fa03c260c87caea59539a95990e8f0ad9ff7e4891e92bdef16a2`。

The three failures are engine lifecycle. `detected/unsupported` and native Codex
two parts of candidate `not_run/passed-or-failed` assertion. Two original files are sequenced under the same input
Replays 6/6, 7/7, exit 0, not reproduced; original full set of RED retained. Existing logs are not enough to distinguish
The underlying probe, connection, pre-scenario and abort path, no specific race condition has been proven, and the deadline is not modified.
to eliminate failure. Diagnosis see `design-parity-daemon-frozen-three-failure-diagnosis.md`。
Subsequent Core fixes have changed the input, and the above results do not pretend to be the full set of post-fix results.

## Measurement and Prototyping

Real Daemon/SQLite/HTTP synthetic read measurement for B08 completed, model call 0, existing local retained
Scheduling, global sharing is not enabled. Private GET has the side effect of creating thread/flush notifications.
Actual data and limitations see [read probe](../../../../packages/daemon/experiments/read-scheduling/README.md)。
See the MCP reuse of C01 and the two real minimum VM experiments of C05 [Independent prototype record](../../../research/codex-claude-prototypes-2026-10-29.md)，
None are connected to production.

## Office frozen balance is bound to quarantine QA

This independent content review covers 2 new additions, 18 non-catalog changes, and 55 generated catalog changes.
There are no unresolved findings within the qualified balance. 1,569 unchanged packaging inputs and 15 unchanged native inputs
Reuse original content for review; 1,644 current and frozen source codes are checked byte by byte. reported as
`design-parity-office-independent-review.md`，SHA-256
`0c76614ef0b510e6233a7cf4b1a5c151966f0613baeb97d349f33de48aaac955`。

According to the original isolation QA standing authorization, the reviewed packaging map is accurately applied: 1,642→1,644,
2 added / 73 changed / 1,569 unchanged / 0 removed. Original
`readReviewedPackagedOfficeSource()` Actual read passed; officially recorded SHA-256 from
`d9614f8fac98b80ad5574513b5cfb12cd242a2d7d0491e0f2b2578944a9c4410`
become `7c3b1e0e7bf2f3c163904e17532f9a7bb3e618c925452b198db000c5590e9faa`。
All non-map fields and native inputs remain unchanged, and proposals remain `approved:false / approval:null`，
Freezing the manifest keeps the original bytes. The actual receipt is `design-parity-office-application-receipt.json`。
This does not constitute full PR review, actual Office implementation, new package GUI acceptance, or public release approval.

The old GStack generation remains unchanged. This time it is in the new private `local-bounded` Resource directory completed
Formal source-fetch, native, reviewed-sdk-only stage, assembly and selection, all actual
exit 0; the current 30 toolInputs all match. Fixed upstream remains
`47d639abffa882b8cbb641d7d1dedf08ecada9ec`，source manifest
`46d0b73ac3efa12039ea2332f03782b9d940cdd47c3798bf99cd75406166f866`
Exactly matches the current pin,`reconstructed:false`. The new executable manifest is
`6f0bc3de145298da881fae8d77acd681b9db8ecb2ff219ece5e0c7c318773bdf`，
29,996 files, resource directory logical usage 5,917,328,287 bytes, less than 12 GiB.
The original Desktop reader/readExecutableBundle passed independent readback; the process group was emptied and the lease was released.
See local for complete evidence `design-parity-gstack-current-generation-review.md` with read receipts.

This generation adopts `model:download-required / browser:bundled`, not downloaded or run this round
TestSavant model, does not inherit the passing declaration of the old bundled-model. license/notice release blockers
still,`releaseEligible:false`, does not constitute approval for distribution.

New macOS arm64 isolation QA package from the same input has actually been packaged exit 0, ad-hoc
`codesign --verify --deep --strict` pass. ASAR SHA-256 is
`fb03cb450d956b53c068980208680b4823ec1f1b39f130d5c2f3985130c72409`；
The actual packaged CLI binds the above Office review SHA and GStack identity. New private profile
The ownership of the App and sub-Daemon has been checked.`/health` return `readiness:ready`, actually visible above the fold.
These demonstrate build, launch, and first-of-fold readiness; joint acceptance of three Surfaces, Office, and Recovery is still in progress.

Based on the user's selection, the local CPA has accessed the new private workspace through the official Provider API.
Public readback confirmation `apiKeyConfigured:true`; Credentials did not enter the command line, environment, or acceptance body,
The shared CPA configuration has not been changed.`gpt-5.6-terra / openai-completions` An official real preflight
HTTP 200、`ok:true / code:ready`, taking 4,339 ms. Two teammates, Engineer and QA, are already here
The interface is fixedly bound to the preset and saved; the shared CPA configuration remains unchanged.

## Real sessions, products and the same profile reopen

The following all use the above ASAR and the new private profile `design-parity-packaged-qa-Xd51j0`，
Credentials are only saved in that isolated workspace. The evidence is `design-parity-real-three-runs-evidence.json`，
Contains content/hash of canonical events, lineage, real cwd and all 13 artifacts.

| Surface / Run | real results | Verified and restricted |
| --- | --- | --- |
| ordinary `run_82d1100f-72b4-495f-a9f2-8b5be2027bd1` | failed | 35 lines of Chinese log command exit 0; independent expected failure command exit 7. The UI display fails, and the complete log can be opened; copy and paste a single command to verify consistency. The next model boundary is `checkpoint.effect_unknown` Blocked, nine files are not executed in this Run. Failed to retain, do not resurrect or rewrite the final state. |
| ordinary `run_09240884-455c-4304-ac67-f9d66605a9d5` | succeeded | Independent new task creation and verification `qa-results/result-01.txt` to `09.txt`; The actual preview of the ninth file is correct. These are text source links and do not count for "More Files" card acceptance. When reading the old long log, the end of the new round is not forced to the bottom, and explicit Jump is performed to the bottom; the pixel deviation is not measured. |
| Engineer private chat `run_9eb24c04-337f-4e78-bf14-9b0e4fc9be0b` | succeeded | Four writes are created in the private chat exclusive managed worktree `qa-private-a.txt` to `d.txt`. The card shows four files, +4/−0, and the default is the first three + "File +1"; expand the fourth and open the real Diff, and the contents of A–D are correct. |

After the private chat is completed for the first time, expand → Diff → Close → Normal Conversation → Return, and the expansion preference has been lost. Later re-
After expansion, reload, actual exit, reopen and switch again are all retained. Subsequent passes cannot overwrite the first failure;
Corresponding to subsequent minimal repair and controlled RED→GREEN, see A07 above. The re-inspection of the new package after repair is still to be done.

The old App/Daemon has been exited normally, and the process and port have been confirmed to be drained before reopening.**same profile**, data is not reset
or marker. The ID/status/endedAt of the three old Runs and all 13 file hashes remain unchanged, and the restart has not
Create a new Run; the home page, general history, Engineer private chat, and four-file card are all actually reopened. The return receipt is
`design-parity-reopen-readback-and-startup-baseline.json` and
`design-parity-packaged-reopen-1-{launch,readiness}.json`. Screenshot/AX is located in Tools Log,
No independent local PNG was saved in this round, so it cannot be claimed that a deliverable screenshot file is available.

channel `channel_9d9e4003-e866-4824-a4c0-7c1b7bcb685e` The real @Engineer
The request was consumed by durable dispatch, but the operation plan was `channel_operation_plan_invalid`
Denied, canonical Turn is blocked, teammates or Run are not started, and the UI has shown the reason for blocking.
The workspace API confirms that the execution directory is a channel-specific managed worktree; you cannot just check the boundPath.
This case failed the four-document acceptance. Both the initial and first repairs passed the schema, and subsequently due to
`contentSource.text` The source binding is rejected; the candidate body is not persisted, and it cannot be concluded that it is caused by line breaks.
Read back and diagnose as `design-parity-channel-stuck-readback.json` and
`design-parity-channel-plan-binding-diagnosis.md`, retain the original rejection and source verification.

A second independent request uses an explicit file-by-file literal, and the source binding passes through once to generate the same proposal.
`proposal_671c0ebc-88a1-481a-869b-64394d465ab1`. When the channel is created, there is only read/grep/find/ls,
The first time Allow was rejected by the Host due to lack of write; only write was explicitly enabled through the real setting interface, and again
After Allow, the same proposal is accepted and the task is not reissued. Successor
`run_83f2aa0f-1fc0-4940-8ab5-d59a81318eb3` is succeeded, but no tool is called,
None of the four files were generated, workflow/step was finally blocked, and the end of the model could not be regarded as task completion.

Run request, prepared input and runner input all contain write; the actual tools and policies are not missing.
Also confirm that the dynamic "missing write" description is spelled into proposal.riskSummary, and only error/blocker is cleared if the approval is successful.
Subsequent step prompts still use the old description as the current Risk summary. It is a confirmed error context,
It cannot be determined as the sole reason why the model does not call the tool. Dynamic risk attribution and interface capabilities are being repaired respectively.
The entrance is restored, and the old Run/approval/failure evidence remains intact; the new package’s real model re-inspection has not yet been completed.
read back as `design-parity-channel-approved-write-readback.json`。

## successor baseline integration

remote main has advanced to `c128146c5cf874fa4717dbb23b5743c31be27e27`, including document products,
Interactive forms and API/business data compatibility switching. The current HEAD does not yet contain these commits; completed read-only
merge-tree preflight, not merged yet. After waiting for the current narrow repair and testing to stop, back up all WIP first.
Then integrate the main, retain the compatible logic and copywriting on both sides, and then refreeze Office input, build and actual machine testing.
Existing packages with a full set of evidence do not pose as candidates for subsequent integration.

## C06 first batch of real start-up observations

Read two samples from the Desktop phase log of the same package: the first startup of a new profile and the restart of the same profile:

| stage | First new profile | Reopen with same profile |
| --- | ---: | ---: |
| module loaded → window loaded | 32,026 ms | 24,134 ms |
| resources preparing → ready | 31,335 ms | 23,448 ms |
| resources ready → Daemon ready | 450 ms | 382 ms |
| Daemon ready → window loaded | 177 ms | 232 ms |

Restart spawn→HTTP health ready is 24,247 ms. There is a full set of test loads during the measurement, the above are
observation sample,**Not a controlled cold/hot benchmark, nor an optimization benefit**;First frame, real input time
and RSS have not been measured. Resource preparation is a candidate for next step positioning, and the integrity check or electron replacement will not be skipped based on this.
The original timestamp and difference are saved in the reopen/startup-baseline receipt above.

## Still to be closed

Continue to close the discovered ordinary failed command checkpoint and fix the first private chat scope.
Differentially review Office input and generate subsequent new packages, completing three surface/approval/restoration/Office joint acceptance,
Channel plan rejects diagnostics and C06 remaining measurements, press `/ship` Complete total accumulation
PR scope review, validation, push, CI and actual remote merge. H09 still requires provable reasoning/visible
Provider path with a hard cap on total output; having a budget delegated does not mean that the technical condition has been proven.

Do not access the real packaged acceptance DB/marker involved in the previous incident. Only use the new isolation QA profile; do not publish,
Do not enable or manually trigger main CI, do not do Windows acceptance, and do not upgrade global GStack.
