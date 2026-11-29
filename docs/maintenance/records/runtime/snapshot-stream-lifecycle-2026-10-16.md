# A29: Snapshot stream life cycle

Status: 20 item stream life cycle, A29/A30 final complete adjacent regression 104/104 has actually passed; independent narrow review has no confirmed residue.
Not Office review approval or app acceptance; overlapping regressions do not accumulate counts.

## Root causes and evidence

`captureWorkspaceSnapshot → scanWorkspace → hashFile` and
`restoreWorkspaceSnapshot → buildRestorePlan → hashAndStoreBlob → hashFile`
Shared manual read and write cycles. only `write=false` Temporarily wait for drain, EOF and then wait for close.
Unable to catch the asynchronous open/write error of output while waiting for the next input read.

2026-10-16 All four first run cases failed, actual exit 1, zero skip/cancel/todo:
ENOSPC after capture / restore preimage × EACCES open / write=true.
In each case of real WriteStream failure, the error listener is 0 and an uncaught error occurs.
The operation is not settled and the input is not closed. The write example actually leaves 1 byte, not simulating "disk exhaustion".
Original evidence:`output/e6-20260928/a29-red-20261016.log`。

## minimum complete contract

- The UI, data model and API remain unchanged; only the snapshot file flow implementation and regression testing are modified.
- Use standards `pipeline` Bind input, streaming hash/count, output or discard sink.
  Back pressure, errors at either end, destruction and shutdown belong to the same awaited life cycle, and there is no need to use an empty error listener to swallow errors.
- Keep bounded memory and do not read the file completely into memory; only return digest/size/tempPath after the pipeline is successful.
- staging file retention `wx`;Create ownership from real open event record. Before error returns, pipeline
  Both parties must be closed before deleting the staging file successfully created this time. A failed open does not delete the collided existing file.
- Cleanup failures must explicitly report the original error and the cleanup error, and do not pretend that the cleanup or release was successful.
- The upper layer cannot publish blob/manifest from the failure hash; the original workspace bytes/permissions remain unchanged.
  A restore that fails in the preimage phase remains consistent with failed, empty journal, fence release, and SQLite reopening.

## Verification threshold

The original four examples are RED→GREEN, supplemented by source read, back pressure and end errors, and normal empty/multi-block files.
Check actual exit, input/output shutdown, staging, digest/size, blob/manifest, restore journal/fence;
Then run the affected snapshot complete file, Daemon type check and independent source code review.
This set of logical/real file flow tests will not be used to replace packaged macOS acceptance, and the completed R03/running time will not be retested.

## pending matters

There are no design decisions that require new authorizations for this project. A18 and A30 are advanced independently from other general plan items, and the overall goal cannot be closed based on this item.
