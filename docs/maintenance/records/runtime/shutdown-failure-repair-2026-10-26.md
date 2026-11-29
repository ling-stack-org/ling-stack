# packaged acceptance R03: Stop failed path repair and connection points

Status: Host/Desktop/shared UI source code repair and isolation combination regression passed;
**The difference between the new package freeze and the real packaged R03 has not yet been completed, and the overall goal is not completed.**。
The only implementation tree remains `ling-e6-continuation/ling-stack`, branch `codex/e6-safe-continuation`。

## 1. Original and real scene: retained and not reissued

- Old frozen QA ASAR:`4db75650e50300c45fdc033f715ef231fa41dc1db0d670eaf1f34c1dfeb70c35`。
- Case：`E6-R03-RESTART-20261026-0334`；Run `run_293abe6c-730f-4128-93b6-87930d891b85`。
- Attempt：`work_unit_attempt_47eb4069-19b3-4618-9c1b-b2d9d44db581`。
- Unique tool call:`call_MoyChCBe8Pq8AJ3bzc7CdiR9`;The only true approve_once has been completed.
- The original Main 67490 directly owns Daemon 67495; only one SIGTERM was sent to the Daemon when the tool was running.
  These are current identities and are not authorized targets for future signaling; PID/PPID/argv must still be rechecked before operation.
- Tool PID 68832 has not been killed: it naturally runs for 60 ticks and has a total of 62 marker lines (one start and one done).
  Host prepared/settled、tool_start/tool_end once each. It is not allowed to reissue the task, re-approval, or delete the marker and rerun.
- SDK/local writes are drained,`host_attempt_completions.drained_at` Already in storage,
  But the effect coverage is still `unverified`;suspension has been sealed, stop is still stopping, and there is no stopped receipt.
- Old clients show Running and Failed to fetch. The old Daemon did not exit, so Main did not actually start the new instance recovery.
  **R03 The original true judgment is failed/incomplete and shall not be colored green.**

The original evidence is located at `output/e6-20260928/r03-daemon-restart-packaged-20261026/`。
This round only used read-only SQLite/process/source code forensics; no changes were made to the real database or signals were sent to the instance.

## 2. Confirmed root cause, no more guessing about SDK stuck

1. Core currently explicitly only accepts applicable certificates such as journalled no-launch for host command.
   `completed` The leader exit/stdio close still takes `descendants: unverified`, descendant containment cannot be derived.
   `user-input-durable-quiescence.ts` and `run-suspension-stop-store.ts` Rejecting that stop proved correct.
   This round does not change completed to safe, do not forge effectCoverage, stopped or successful final state.
2. The real infinite waiting is located in the outer layer of Daemon:`server.close()` has begun, continuation settle awaits it;
   After run shutdown is rejected, the original code skips control plane SSE and HTTP connection cleanup. Active SSE thus prevents close from completing,
   Harness lifecycle never gets failed receipt.
3. After fixing the above wait you also have to deal with the CLI: original `void stop()` The rejection is not caught.
   Real CLI child process regression proves that it will exit 1, possibly triggering Desktop auto-recovery; the security rejection cannot be turned into an implicit crash/restart.

## 3. Repair the boundary in this round

- run shutdown Closes only passive observation connections after rejection: ControlPlane SSE, RPC subscriptions, and HTTP sockets.
  Do not clear Computer Use private descriptor, do not dispose Chrome/Office/capability executor,
  Does not close the writable store, does not release leases, and does not claim that the unknown execution transport is closed.
- continuation network wait is also rejected when the original run shutdown is rejected; even if the reserved upgrade connection is still alive,
  It is also possible to return failed lifecycle instead of waiting in a loop or pretending that the network is drained.
- CLI signal shutdown solos and handles final rejections explicitly, preserving Host and static blocked diagnostics.
  Only the original real drain will exit 0 if it succeeds; failure will not fall into unhandled rejection/automatic restart.
- An independent review found that limited media observation timeout cannot be permanently cached as a final failure, and the layer has been supplemented:
  `Daemon.stop()` 5000ms media observations remain by default; used explicitly by CLI
  `stop({ waitForOwnedDrain: true })` Wait for the original actual drain without using huge timeouts or timeout-as-proof.

## 4. Verification and evidence boundaries

- 009/010: The original network failure path times out stably in real bash+SSE isolation regression, and the command is only executed once.
- 011: Mutual equality has been released, exposing the isolation fixture in an earlier `checkpoint.effect_unknown` reject;
  This phase assertion has been fixed. It is not a late version of the original packaged approval-resume `host_not_drained` scene.
- 012: Single isolation regression passed; 015: After adding reserved upgrade connection and actual CLI signal, adjacent 51/51 passed.
- 013/014: Old CLI exit 1 under real signal from controlled startup fixture; success path still exit 0.
- 016/017: The limited observation issues raised by the independent review were confirmed by two-layer red regression of the real Media registry + Daemon and the actual CLI.
- Final 018: 8 file combination **83/83**, zero fail/cancel/skip, actual exit 0; full stdout/stderr
  Read. Daemon TypeScript compilation and diff-check passed. The independent read-only differential review has been reviewed and fixed.
  Selected final diff has 0 unresolved confirmed issues; this is not a new package or full product review.
- The model transport is a deterministic loopback, with no real model calls/costs; bash, SSE, upgrade socket,
  CLI subprocesses and signals actually run. Upgrading the connection is only a preservation of the transport fixture, not proof of actual Chrome execution.

## 5. Work that must continue

1. The final differential review and source code combination verification have been completed, and the source code and evidence checkpoints are saved; there is no duplication of 018 or the old complete set.
2. Complete the explicit stop blocked state of Desktop/Shared sessions. Currently CLI stderr is ignored by Desktop spawn,
   static diagnostics**not equal to**The user has already seen blocked in the GUI; cannot just change the plain description to pretend to be the Host fact.
3. Clarify and implement trusted host projections for this blocked state, preserving fencing, no-replay, and unknown effect blocking.
   This round does not add persistent stopped/blocked proofs, nor does the original Run history change.
4. Perform additional Office/package reviews on affected frozen inputs, then create new QA packages and verify affected links with new unique cases.
   Original failure evidence and history are retained; old package screenshots or current round of native green must not be used in place of packaged acceptance.
5. Continue the unfinished items of P3/P4/P5 of the master plan, and do not rerun R02, duration format, old copy, etc. that have passed and are not affected.

The authoritative master plan remains [remaining target plan](packaged-acceptance-history.md)。
This document does not authorize a release, enable the master CI, upgrade the global gstack, or mark the overall goal as complete.

## 6. Host → Desktop stops observing the contract (subsequent implementation)

The successful stop still only comes from the original Host being completely drained and exiting normally; the new channel**no** effectCoverage、
stopped receipt, Run final state or replay authorization, no new tables will be added, and no old history will be changed.

- Main inherits private FD5 from the Daemon it directly owns, which is separated from the FD3 engine authority and FD4 resource preparation.
  stdout/stderr, HTTP, model text, and files are not substitutes for this channel. Environment variables only accept fixed FD5,
  The CLI deletes the variable before starting the spawned executor, and the writer verifies the FIFO/socket.
- The agreement only `draining`、`blocked`, fixed schemaVersion/PID/phase three fields, strictly monotonic at most
  Two newline-delimited JSONs, total bytes delimited, carrying no commands, paths, keys, or raw errors.
  `draining` Release before the original stop; release only after final rejection `blocked`. Repeating signal does not repeat stop/event.
  If observer I/O fails, the original stop must not be skipped, and the reserved Host must not crash.
- Main reads from the child/PID/FD5 bound when spawning; invalid, truncated, too large, out of order, inconsistent identity or lost channel
  Neither proves that the stop was successful. EOF does not equal success; it needs to be paired with the actual exit of the original child to avoid normal exit.
  When pipe EOF arrives before exit, causing an error restart. The late event of the replaced child must not change the new state.
- The stop/restart of the served Host must retain the child owner. The observation timeout only means that the stop is not confirmed and cannot
  SIGKILL, releases old execution resources or starts successor. Failed cleanup before startup is reviewed separately from the served Host.
  Do not apply the old 3-second force kill rule to running/effective Hosts.
- To exit preflight, request the original Host to drain before destroying IPC/Window/Office/Computer Use. only precise
  Blocked stop/unconfirmed refusal to exit, and other common cleanup errors maintain the existing failure exit contract; errors cannot be generalized.
- DesktopRuntime retains the transport required for draining when draining/blocked; new provider calls are prohibited.
  preload supplements the existing daemonStatus IPC subscription and is consumed by the connection status bar shared by the three sessions.
  Regular browsers still maintain the HTTP offline contract. Stop blocking and display static Host status. If not provided, it will start implicitly.
  Reconnection of successor; does not insert agentMessage or forge task final summary.

Step-by-step verification: first isolate and verify the private protocol, signal solo flight and error path; then verify the Desktop owner/exit/restore,
Shared UI subscriptions and adjacent graceful exits. Only after completing the differential independent review will the new nonce be repackaged for real client acceptance.
This design and new protocol source code does not mean that Desktop/UI or packaged R03 has been completed.

### 6.1 Host slice completed this time

- Core private FD5 reporter/observer, CLI environment entry and pre-draining notification of signal have been implemented.
  The reader does not infer success from EOF, the writer does not send stopped, and the original drain/keep-alive threshold remains unchanged.
- 019 Two items of red regression in the original code: missing pre-draining; after repair 021 Five-file combination 33/33,
  Zero failed/cancelled/skipped, actual exit0, full stdout/stderr read. Contains real FD5 child processes,
  The actual CLI signal/observer is lost, only the irrelevant server startup is replaced, and no real model calls are made.
- 020's 32pass/1fail is a new non-pipe fixture that sets the extra fd to ignore and is reused by Node;
  It has been changed to explicitly inherit the read-only ordinary file, and asserts fstat.isFile, retaining the original rejection assertion, 021 all passed.
- Core/Daemon TypeScript compiles and diff-check passes. An independent read-only differential review did not identify remaining issues,
  Accurate source code SHA prefix: observer `97586c0f`、CLI `0e7a8389`、signal `30fc8f13`。
  The review and 33 results only cover this slice, not the unwired Desktop/UI.
- The next step is only to connect Desktop owner/stop observing/exit preflight and shared status; this slice cannot be regarded as corrected
  The old 3-second forced kill, exiting after failure, or GUI display. The original failed case will not be re-run, and the original 83 items will not be re-run without reason.

### 6.2 Desktop, connection preservation and final source code integration checkpoint

This section covers the "not yet wired" of the previous slice and does not change the original real failure record.

- Desktop default spawn retains the fixed position of FD3/FD4 and connects to private FD5; press the directly owned child/PID
  Observe the stopping phase. Observation timeouts, rejections, or abnormal exits all retain the owner, do not send SIGKILL, and do not start replacement instances.
  EOF itself is not a success, only a real clean exit can lift the stop threshold.
- Stop Solo from being installed before publishing sync status; isolate status listeners and their diagnostic exceptions one by one, cannot be caused by observers
  Throw an error and skip SIGTERM, crash the timeout callback, or prevent other observers from receiving the same fact.
  There are two asynchronous races in startup. First, the generation is reviewed, and then the child error/exit is classified to avoid emptying the
  The original owner falsely reported a normal startup failure and displayed a retry/exit prompt.
- Runtime New `prepareShutdown()`: Synchronously close the new access and wait serially for the original Host to actually stop.
  Failure to retain coordinator, platform owner, continuation lease/heartbeat; unknown stop exception
  The specification is `stop_unconfirmed`. The failed memo can be rechecked by explicitly exiting next time, but it will not automatically retry or release new work.
- Main completes the above preflight before destroying any resources such as windows, IPC, Office, Computer Use, etc.
  Exit lifecycle only true typed `stop_blocked/stop_unconfirmed` Refuse to exit; stop after confirmed
  Normal cleanup errors still retain the exit-1 contract. When the stop confirmation is late, the user needs to explicitly exit again before cleaning.
  The restart sequence is also the original Host stops → the old coordinator cleans up → successor.
- Main coordinator/proxy/lease publisher has non-reopenable drain latch; retain accepted exchange
  Cancellation notification bound to its current session/in-flight requestId. Late readiness, SSE loss, DELETE,
  If the lease fails, you cannot reopen the door, dismantle the transport, or automatically start the provider during exhaustion.
- The Daemon pool stops new acquisitions synchronously; retired entries remain until actual final cleanup.
  `index.ts` only in `runShutdown` Final pool disposal is called after success and is no longer concurrent with the stop proof.
  The original durable lease fence, stale-result, effectCoverage and no-replay rules remain unchanged.
- Main IPC → preload first read/subscribe → public AppShell status bar is connected; normal/private chat/channel
  Use the same Host status. draining/blocked does not display the original message/baseUrl and does not provide implicit restart.
  Browser's original HTTP offline/reconnect remains unchanged.
- 55 Language directory synchronization completed: This time the 6 status keys and the existing 6 missing translation keys have been completed, and the existing translations have been retained.
  The newly added non-Chinese and English translations come from the warehouse's machine translation scripts and do not claim to be manually reviewed on a language-by-language basis.

Final verifications are counted separately, and intermediate reruns of the same use case are not accumulated as independent coverage:

| scope | final result | evidence |
| --- | --- | --- |
| Desktop owner/exit/ipc/initialsubscription, 9 files | 101/101，actual exit 0 | `output/e6-20260928/r03-daemon-restart-packaged-20261026/desktop-owner-exit-final-20261026.log` |
| Runtime + Main transport, 6 files | 102/102，actual exit 0 | Same directory `desktop-runtime-transport-final-20261026.log` |
| Daemon pool/original stop chain, 11 files | 213/213，actual exit 0 | `output/r03-host-lease-drain-20261026/qa-report.md` |
| Shared status bar actual authored component render | 4/4，actual exit 0 | `apps/web/test/app-connection-status.regression-1.test.mjs` |
| 55 Language Catalog/Compilation/Localization Test | Audit passed, 15/15, actual exit 0 | `corepack pnpm --filter @ling-stack/localization test` |

Daemon, Desktop Main/preload/renderer, Web type check and diff-check passed.
Keep the red regression: all 8 original Runtime items failed, 6 out of 9 original Exit/Preflight items failed, 1 observer exception failed,
FD5 startup error category 2 failed after draining, pool retirement and concurrent final disposal failed respectively.
All fixes are covered by the final combination above; no real user database manipulation, no external model fees.

Read-only difference independent review confirms observer exception and startup classification two items finding closed loop; UI/IPC slice
There are no confirmed findings remaining. Final review of source code SHA256:

- `daemon-lifecycle.ts`：`141c56041b382e90c3c6eefb4174dddaa83cea59a8af72074bb1bca68231d450`
- `desktop-runtime.ts`：`79c5db69ac9515e3553c264ab698ce23779cedd29b120e09a6f7ad86081a1f85`

**The only next step:** The correct Office/packaging input differences for this change will be frozen and reviewed, and then the new QA package,
Real macOS acceptance of read regressions and new unique R03 cases. Keep old unknown effect Host and failure history;
Do not forcibly kill old instances, do not delete security locks, do not resend old tasks, and do not pretend to be packaged through the isolation verification in this section.

### 6.3 Isolated subsequent QA build when retaining original Host

04:56 The local process reads back to confirm that the original Main/Host is still alive, 17928 no monitoring. Therefore cannot be run requiring the old PID
The original build runners disappear and cannot overwrite the ones they are executing. `release/human-qa` App。

- Only new closed set selections `LING_DESKTOP_PACKAGE_HUMAN_QA=retained-host-r03`, fixed use
  `com.lingstack.desktop.human-qa.r03-successor`、`Ling Stack R03 Successor QA`、
  `release/human-qa-r03-successor`. The selection and output of normal and original Human QA remain unchanged.
- Admissions, derived environments, and async config later use more precise lane identities rather than booleans common to both QAs.
  Continue to use original Office source/publication, resources, signatures and final-artifact checksums `publish: never`；
  Arbitrary name, output path, signature, or Builder config overrides are not accepted.
- The dedicated runner must check that the startup time/parent process/command of the original PID, the original App bytes and the new output path do not overlap;
  Do not operate the old process, and check that the original package has not changed before and after building. Independent single writers reject concurrent builds and do not overwrite unidentified old output.
- The new client only uses the newly created dedicated QA profile/workspace and does not copy or restore the original unknown effect Run.
  Before starting, confirm again that 17928 is not listening, and read back the Host, directory and port ownership directly owned by the new Main.
  This new client is not a successor to the original logical run; the new isolated instance must not bypass the original workspace's stop threshold.
- Fixed packaging list being explicitly added `daemon-shutdown-observer.ts` and `signal-shutdown.ts` two
  New runtime dependency; no runtime discovery or automatic approval. New frozen records retained `approved:false/approval:null`，
  After independent review of all affected differences, the official manifest will be applied according to the existing standing QA-only authorization and will not be released.

New lane/list return first red then green, five file combination 301/301, no failure/cancel/skip, actual exit0.
It only certifies orchestration, fixed identity, and validation boundaries, not the actual build, native signing, or GUI acceptance.

### 6.4 Diagnosis and new attempts after real packaging failure

The subsequent packaging at 05:14 actually failed to be verified in the final DMG sub-process, and the original log and ZIP/DMG were retained.
System hibernation/wakeup overlaps with this command, but the log has no signal or is time-consuming, and the precise cause of the kill cannot be traced.
The old Host is exiting 1 at the same time, and the old Main is still there; these two things must not serve as cause and effect or safe stop proof of each other.

- `runBoundedCommand` Failure to add fixed, bounded transport diagnostics: command basename, closed set
  hdiutil verb, PID, start time, monotonic time consumption, configuration timeout, exit/error code, signal,
  killed, stdin failed, the number of output bytes is the same as `outputComplete`. Diagnosis goes directly to the Error message,
  Avoid Builder only printing the hidden cause shell; no argv, input, output text, or environment variables are logged.
- Diagnosis is not the new stopping authority. The original error is still rejected,`outputComplete` The original predicate remains unchanged,
  Timeout/signal/overflow/spawn failure does not produce diagnostic attach ownership or security effects.
  New real subprocess assertion fails on 6 before fix; 138/138 combined with attachment custody after fix.
  Independent review of the difference between the two documents, 0 confirmed finding, no duplicate of the original 301/101/102/213 set.
- Packed recovery separate from original Run recovery: original failure log, artifacts, locks, App/profile and unknown effects
  Must be retained. Only after explicitly verifying that the current controlled build process/interpreter directory and related mounts are not occupied, and that the original App
  Only after the complete inventory is unchanged can the fail output and old build lock be preserved with a recoverable rename of the exact target.
  This verification only allows the next controlled packaging, does not retroactively stop the original historical descendants, and does not change the old run/effect/budget.
- New attempts to log direct build results must be checked before post-build invariant; postprocess identity
  Changes cannot erase the original exit results. An exclusive lease is released only after awaited succeeds and is retained on failure.
  Use process scope `caffeinate -i` Prevent idle sleep from actually occurring this time without changing system settings.
  There is no guarantee against manual hibernation/closing the lid/shutdown/forced killing, or extending the time limit or bypassing final verification.

Complete evidence is located at `output/e6-20260928/r03-packaging-successor-20261026/`。
This section is not a proof of completion for repackaging, the R03 GUI, or P3/P4/P5.

### 6.5 Observation layer gap after new package real R03

Subsequent builds and package identity readbacks were successful; the real GUI for the new standalone profile submitted the task once and allowed it once,
At tick8, only one stop request is made to the host it belongs to. The client actually displays draining→blocked, retaining the original Host,
Prevent successor; the tool's natural completion does not upgrade descendants/effectCoverage's unverified to safe.
Run is still running. This result only proves that the slice is safely blocked, but does not prove that R03 overall or restart recovery passed.

Found at the same site: After HTTP has been closed, the session/sidebar/input box/toast repeatedly displays Failed to fetch, the old action
and Agent placeholder are still treated as real-time status. Desktop still continues to poll for new claims. For complete evidence see
`output/e6-20260928/r03-packaging-retry-20261026/live-findings.md`。

Subsequent restoration contract:

- Only when the trusted Desktop has its own Host's stop status and the endpoint ownership matches, will new read-only observation/reconnection be suspended;
  The browser must not be suspended accidentally due to normal disconnection, external host or different endpoints.
- Observation pauses are independent of execution final states. Keep the snapshot and accepted submission, and do not change the Run/Attempt/Item fact.
  Submissions are not reissued, and failure/cancellation/success is not deduced based on disconnection.
- Error merging must retain the transport source and cannot swallow business/HTTP/verification failures based on error strings or scopes.
  Both late failures of started requests and new flushes after stopping should be subject to the current observation latch; accurate source readback is still required after recovery.
- The three types of conversations and nested sub-Agents share the observation pause display; the real-time animation stops, and the last observation status is marked, without creating a final reply.
- Main only closes the new claim access/availability; the accepted execution, lease, result receipt, and helper resources are still retained by the original stop contract.
  Claim returns in transit must be handled explicitly. Accepted operations cannot be directly discarded or shared abort can be used to pretend emptying.

Additional constraints on recovery and projection:

- Receipt query: The actual GET after each backoff rechecks the current admission and the original epoch; before the suspension`unknown`cannot
  It serves as proof that this submission was rejected after suspension or resumption, and the unconfirmed journal continues to remain query-only.
- The valid accepted receipt and the life cycle receipt of the originally accepted stream are still facts, and the corresponding anti-duplication pointer can be released.
  Close the local sending status; the message body/narration/details snapshot of the old epoch must not overwrite the restored projection.
  Observing interrupts cannot turn the actual done of the same stream into a failure; nor can it be deduced from the local settlement that the Run has ended safely.
- If the strict control plane refresh is not actually read due to navigation/paused/stale epoch, it must be deferred and cannot be advanced.
  invalidation cursor. The channel Run details of the new epoch must be re-read and cannot be skipped due to old cache or old load key.
- `loadRun`and`refreshRuntimeState`The staged read needs to be approved after each await; only the outer await
  Check after completion, cannot block internal subsequent requests or old WorkUnit/lease projections that have been released. Real business errors remain visible.
- Stop/undo accepted operations are not affected by the total disabling of new messages/new guidance admissions; they do not abort existing leases/results.

The source code/isolated regression and differential independent review are being closed; the current running package does not yet contain the fixes in this section, and the real GUI has not yet been accepted.
No duplication of already proven FD5 wiring, long sets or old tasks.

#### R03-OBS source code checkpoint (2026-10-26)

The source code and isolation regression of this section have been closed; the previous sentence "is being closed" is retained as a historical process, not a restart instruction.
Desktop/Office only suspends new claims and idle availability, and retains accepted execution, lease and result;
Only open a new generation after explicit new Host rebind, including legal recovery after rebind is interrupted by a newer drain.
Stopped state subscriptions no longer incorrectly rely on the Computer Use enablement switch. Corresponding source code/test local submission`134ea739`。
API fetch/SSE reader retains the typed transport source, and AbortError/HTTP/JSON parsing/business exceptions remain independent;
No additional retries. API source code/test local submission`6c8dc912`。

Web accesses three sessions and nested sub-Agents with a shared observation context, only changing the observation semantics and real-time animation.
Do not change canonical status/revision/sourceRefs. New messages in general/channel/private chat, receipt backoff,
Late snapshot and SSE presentation layering; real admission/link/final state sending life cycle retention, old epoch messages
New snapshots must not be overwritten. Channel Run and Runtime read in stages, list and old cwd callback all check the current owner.
After the approval is successful, the typed deferred reading only stops the fan-out and cannot report the approval failure; real errors continue to be returned to the original owner.

Verification (not GUI): Desktop final 49/49, API 53/53; Web final eight-file combination 132/132, both actual exit0,
Zero failures/cancellations/skips. Main/Web type and diff-check pass; multiple partial reruns are not accumulated into the new number of cases.
Web final command:`node --experimental-strip-types --test`, explicitly specify the following eight files:

- `daemon-observation.regression-1.test.mjs`
- `conversation-stream-observation-recovery.regression-1.test.mjs`
- `control-plane-conversation-recovery.regression-1.test.mjs`
- `channel-observation-pause.regression-1.test.mjs`
- `teammate-observation-pause.regression-1.test.mjs`
- `run-observation-pause.regression-1.test.mjs`
- `app-shell-observation-pause.regression-1.test.mjs`
- `app-shell-approval-refresh.regression-1.test.mjs`

The final log is located at`output/e6-20260928/r03-packaging-retry-20261026/`：
`web-observation-integrated-final.log` SHA256
`6963aab5111e887b83b79d7af116e73d86fb985397c7be3cfd8be457a784d02c`。
Please refer to the same catalog for independent review of differences.`desktop-observation-independent-review.md`、
`web-core-observation-independent-review.md`、`runs-runtime-shell-observation-independent-review.md`。
In the initial review private chat finding, the main agent who has not implemented these two files will review the latest source code and final combination results, and there will be no remaining confirmation issues.

Still not completed: new byte accurate QA freeze/package/real GUI revalidation, and master plan P3/P4/P5.
The currently reserved Main/Host and App/profile must not be overwritten, forcibly killed or replayed by this checkpoint; unknown effects remain unknown.
There is no push, PR, merge or release, and local checkpoints are not considered final delivery.

#### R03-OBS new package results and sidebar supplement (2026-10-26)

The f802141d new package has actually completed freezing, building, package readback and GUI single command/approval/stop request;
Not still waiting to be packed. The evidence directory is`output/e6-20260928/r03-observation-package-20261026/`。
Main28239/Host28249 is reserved, marker start1/tick60/done1, prepared/settled/start/end once each;
SQLite is still Run running, stop stopping, descendants/effectCoverage unverified.
drained_AT and tool natural exits are not posterity safe and cannot be automatically succeeded or replayed. The original 5715/5734 are also retained.

The GUI actually sees draining→blocked, Agent pending confirmation, old tool snapshots, and duplicate transport errors have disappeared.
However, the sidebar still directly reads the snapshot as running, and the complete R03-OBS acceptance of the package cannot be marked green.
The sidebar continues to use the existing trusted DaemonObservation in the same workspace: only adding old snapshot descriptions to running/waiting,
Neutral colors and accessible/hover copy, retain canonical primaryStatus, approval count, failed/paused status.
Do not deduce the final state from disconnection, do not change the database, and do not disable or delete the Stop entry that has been accepted to run.

New native returns`sidebar-observation.regression-1.test.mjs`It has actually failed before revision and passed after revision;
Covering three owners × four states × live/same cwd pause/different cwd pause and input unchanged, combined with shared observation regression 5/5.
Web typecheck: ci and diff-check passed; in the end, the two files were independently reviewed and there were no confirmation issues. See the specific SHA and evidence.
`output/e6-20260928/r03-sidebar-observation-repair-20261026/`。
This is source code/SSR verification. It has not yet entered the new package and does not pretend to claim that the current GUI has been repaired.

Another live diagnostic case closed: five-second locked-task-continuation sync_Failed lock policy renewal from HTTP turned off.
It's not a new claim on the Web, it's not a replay, and it's not a recursive loop. The existing failed-preflight regression deliberately requires that the lease be retained;
Before the actual cleanup, it cannot be canceled or the expiration policy can be changed to eliminate the diagnosis. No such changes will be made this round.

Subsequently, you only need to verify the final sidebar bytes in the next non-coverage QA package, and then continue with other P3/P4/P5 cases.
Do not reissue any orders, approvals or SIGTERMs that reserve the site, and do not repeat the previous 132/49/53 packages.

The third fixed QA output: two sets of old Apps are still occupied by the reserved Host, and the new`retained-host-r03-observation`
only map to`release/human-qa-r03-observation`And independent fixed identity, the path/name cannot be passed by the caller.
Still following the original awaited macOS packaging, resource/Office/signing/final-artifact guard and publish:never paths,
Do not relax the original lane or ordinary behavior, do not modify the old App, profile or unknown effects. Precise lane selection at all
The asynchronous construction boundary remains consistent; the third lane and the existing complete adjacency native return 104/104 pass, first RED and then GREEN.
This is the packaging basis for isolation acceptance, not new running permissions or official release authorization; the corresponding closure only has lane source code
A change must be independently reviewed and the exact difference bound to the QA record. The hash mismatch of the old manifest cannot be directly ignored.

#### R03-OBS Real Client Checkpoint for Final Sidebar Increment (2026-10-26 12:43)

The third fixed lane source code has been saved`20ad9ee1`, related 104/104 and helper isolation security 12/12 are not repeated.
The two final differences were independently reviewed and there were no remaining confirmation issues; the official manifest only updated the SHA of the lane source code.
pending packet `b3dd8311b46346e72f31d85193ac959df75b4eec76c52ab708a68f4dfc669846`
Keep false/null. Both real build004 and readback005 are actual exit0, no longer waiting or repackaging;
617 Web file complete match, strict deep codesign exit0, ASAR `0276a506cff02445eec9f9f09337be3b99e475175db90a8992a4a59fdace0a99`。

The new Main41969/Host41974/profile is started in isolation, and the old two sets of App/Host/history are retained. A normally completes before the stop request,
009 guard correctly rejected and did not send a signal; A does not count as stopping acceptance. After independently reviewing the new B input, create a new real GUI session and
Allowing a 180-second bounded command, 012 only sent SIGTERM once to the exact Host41974 on tick11.
B Run `run_9932b8d4-5efd-4b84-a225-373d7ca92aa9`，Attempt `work_unit_attempt_da44459e-ec2f-43e8-94d2-8265df02f76a`。

The actual built-in Computer Use screenshot/AX shows draining→blocked, and the sidebar has a neutral color of "Old Snapshot · Running",
The main text is "to be confirmed", the old snapshot of the tool, the Stop entry is retained, and there is no further thinking animation or multiple Failed to fetch.
Should**Normal session sidebar/observation increment has been verified to be real**, does not mean that all combinations of the three sessions or the complete R03 restart passed successfully.
014 Read-only SQLite confirms prepared/settled/start/end/approval once each, marker92 record, a PID,
start1/tick90/done1; tool 180132ms natural exit0. drained_atTrue but descendants/effectCoverage
Still unverified, Run is not final, daemon.spawned is still 1, the UI is correctly retained, lacks stop proof and prevents automatic restart.

Evidence Catalog`output/e6-20260928/r03-final-observation-package-20261026/`, the real final frame is
`08-case-b-final-blocked.png`and AX with the same name; summarized as`qa-report-r03-final-observation-2026-10-26.md`。
materializer finally blocked/open[] retains 002 old preflight rejection, 001 old freeze and 009 missed windows,
Old cases cannot be repackaged/reissued to turn them green. The updates in this section cover the above historical status of "the sidebar has not yet been included in the package/the GUI has not been verified".
P3 other joint cases, P4 H09, P5 final independent review/PR/merge continue; no forced killing, no change of the real DB, no replay, no release.
