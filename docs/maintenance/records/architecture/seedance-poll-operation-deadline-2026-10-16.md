# A32: Recoverable Seedance single poll operation deadline

Status: Single deadline, local generation abort and complete Daemon bounded drain are connected;
The real business recovery counterexample has been reproduced and the fix is ​​being verified. Neither this article nor the targeted tests are packaged App acceptance.

## Root cause confirmed

`pollSeedanceVideoTask` Not consumed before `LiveMediaVendorTransportOptions.timeoutMs`，
GET did not pass signal. Daemon's guarded/native transport will wait until the complete response body reaches EOF.
Hand over Response and completed exchange; low-speed, small-volume, never-EOF responses can always occupy the actual poll.
Neither the round limit nor the response byte cap is the total duration of a single operation.

Root's `a32-red-20261016.log` The first run is 3 fail / 1 pass, actual exit 1:
deadline/shutdown/cancel Three slow body cases are not settled, native settlement=0 and no signal;
The complete pending/terminal response is passed. This result is not proof that all requests must hang, remote cancellation failed, or OOM.

## This minimum product contract

1. Provider deadline only modifies recoverable `pollSeedanceVideoTask`;Do not override submit/collect/nonrecoverable execute.
2. After namespace/handle verification is completed, each poll creates its own AbortController and timer.
   Use existing `timeoutMs`, if not configured, the live media default of 180 seconds will be used.
3. Feed the signal into the actual GET. The timer starts before sending the request, covering headers, success JSON, and failure body.
   Read the complete body EOF life cycle of guarded/native and no longer clear it in advance after receiving headers.
4. Issue a real abort when the timer expires; always await the original HTTP/body Promise, without using Promise.race
   Pretending to be physically stopped. All exit paths clear timer in finally.
5. Check the abort of this controller after each await to avoid late returns from clients that follow weaker signal contracts.
   When pending/terminal JSON is issued, business success is issued after timeout. If the client completely ignores abort and does not settle,
   This function remains unsettled and is not physically stopped.
6. Only this timer expires mapping `errorCode=timeout`, do not pass other transport/JSON errors as this period.
   Keep existing secret redaction; timeout fixed security copy, no terminalObservation provided.
7. The active writer of the Registry must remain until the original native Promise/body is truly settled.
   drain timeout does not change membership, writer, lease, receipt, or remote status.

## Verification threshold

Freeze test:`packages/daemon/test/seedance-poll-operation-deadline.test.mjs`。

- The actual native loopback HTTP low-speed whitespace body has no EOF and the total is much smaller than the byte cap.
- Verify actual signal abort, original native Promise reject/settle, real upstream body close
  All occurred before fixture cleanup; no completed response/exchange or remote terminal perjury.
- Cancel/Registry partial shutdown still issues local abort synchronously; complete Daemon shutdown is executed in the same phase:
  All domain and ActiveRuns admissions are closed on the same stack (active=1 at this time, subsequent poll/forward rejection), and then true
  The abort phase sends a signal to the original native sender. The signal must precede the physical settle/Store close, but it is not required to
  `daemon.stop()`Occurs before returning a Promise; the global admission shutdown phase cannot be skipped for old same-stack assertions.
  Only after the original operation/body is truly settled can it be idle.
  Ignore the real sender of the signal and test for limited drain rejection. You cannot call abort instead of settlement.
- Normal complete pending/terminal does not degrade; successor runs existing Seedance/transport/registry proximity regression and type construction.
- The limited use of test observation race is only used to report unsettled, and cannot be used to observe the timer win as the product passes.

## Local life cycle and business recovery

- Registry creates AbortController privately for each opaque generation. cancelJob, shutdown and
  source obsolete only stops this generation and does not affect other jobs or new generations; old handle cannot stop successors.
- The guarded/native transport combines the Host signal with the original Provider/caller signal in any way.
  Does not change the original input/init binding of the actual public-HTTP pin. Provider timer and Host abort each retain independent facts.
- Registry active, reservation and completion still only follow the original callback and cleanup settlement;
  Issuing an abort does not clear membership, does not release writer/lease, and does not generate remote terminal or no-start receipt.
- Real Daemon.stop uses a fixed five-second media drain; the timeout is `media_local_drain_timeout`，details
  Contains only integer counts of activeExecutions, activeCallbacks, and pendingReservations, excluding path/original exceptions.
  The timeout branch exits before releaseAll/closeAll, and the admission remains closed; after the original tail is actually completed, the same daemon can retry stop.
  Five seconds is limited to public calls to observations on media, not the total shutdown period for all domains; it is parallel to the same internal real drain,
  Do not start later than the settlement phase that the parent executor is waiting for. Do not write internal permanent failure when timeout, do not cancel/replace drain,
  After EOF, the original drain can be completed naturally; retry reuses the original work. Real failures of other domains will continue to be retained, the one observed first
  Media timeout does not mean it is the only fault. The internal media barrier has no timer and always requires true completion.
- Adapter may translate native abort into network_error/failed, this is not a remote failure. guarded native
  Capture independently only when the original fetch/body fails and the Host signal has been abort `media_local_aborted`。
  Existing captured-failure checks on both executors must reject business terminalization, preserving the original durable handle,
  child Attempt and job recovery status; local shutdown must not be projected as remote failed/cancelled.
- Normal and complete EOF does not take the failed branch, and the observed real terminal and late genuine submit ACK can still be placed.
  Poll must not be scheduled again after ACK; the real terminal/persistent tail that has been entered can still be completed legally.
  This time, Core’s native receipt authenticity or remote-safe determination will not be modified; remote results that cannot be proven remain unknown.
- Non-captured manual jobs need to restart the original SQLite verification recovery with fresh Registry/Supervisor, and follow the original external
  The operation ID continues observation/collect without repeating submit. Captured recovery across reboots still respects the original Host authority.
  Do not create new opaque capabilities just because durable jobs exist.

Module boundary: Provider manages single operation timer; Registry manages generation lifetime and drain; native
The transport manages the original request/body settlement; the guarded transport manages the Host failure fact delivery; the executor is responsible for persisting the business state.
No new tables are added, and these state machines are not inserted into index.ts; production assembly only adds limited waiting.

The first real Daemon.stop returns to 1 pass/1 fail: the uncooperative sender has not yet settled in 6.5 seconds;
After adding limited waiting, the original deadline4/local6/complete stop2 is combined with 12/12 and actual exit0.
The first two cases of effective business recovery failed because the actual status error was written as failed, actual exit1; the original failure log is retained.
The null child read error of the first round test fixture and its own process to clean up a single column are not falsely called business counterexamples.
The final producer restart, captured receipt, adjacent regression and independent review have yet to be closed, and the overall goal cannot be closed with this group of narrow passes.

## pending decision

There are no new user decisions for the A32 internal link this time. Seedance has no verified remote cancel mapping and cannot commit
The remote end has been canceled or not billed; unknown response guarantees recovery/auditing fact. True packaged macOS and general acceptance are still done separately.
