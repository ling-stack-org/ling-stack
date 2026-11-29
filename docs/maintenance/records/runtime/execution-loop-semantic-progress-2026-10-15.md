# A24: Semantic progress boundaries of Execution Loop

## Measurement issues and scope

Root first run `execution-loop-semantic-progress.test.mjs`: 3 pass / 4 fail, 1 actual exit, zero skip/cancel out of 7 items. The four failures are all caused by the failure of the expected loop finding after the actual command/stream producer succeeded, not the failure of security tickets, permissions or fixture prerequisites.

Original log:`output/e6-20260928/a23-20261015/a24-first-semantic-progress.log`，SHA256 `549a30c77e29fb53822050936ac937c84ad3bb57b00cba20f8c404d4ddc62674`。

The root cause is that the detector is responsible for the entire `result`、`partialResult`, progress event data is hashed. UnifiedExec's new toolCallId, artifact ID/path, time, duration, stream sequence, and automatically generated result JSON size may be mistaken for new execution content. Generative summaries visible to the model themselves also contain duration.

This item does not change execution permissions, Host command ticket, approval, cancel, hard/idle timeout, fence, retry, or final state persistence. Fix evidential equivalence only for the attempt-local loop detector.

## real link

1. `unified-exec.ts` Execute real controlled commands, generate stdout/stderr/result artifacts and include `details.unifiedExec` handled result.
2. handled result `runner-pi/events.ts` Original `tool_execution_end` normalizer enter `tool_end`;normalizer does not overwrite the results.
3. `unified-exec-output.ts` The stream chunk goes to Host `RunEventEmitter`, not Pi normalizer; chunk contains `sequence`、`ts`、`toolCallId`。
4. The orchestrator first redacts and writes the durable RunEvent with the current execution fence, and then passes it to the detector. SQLite facts and original UI/recovery data remain intact.

## module boundaries

- `execution-loop-semantic-evidence.ts`: Stateless pure projection, strictly identifies known producer envelopes, and returns semantic values ​​for comparison; does not obtain execution or security authorization.
- `execution-loop-detector.ts`: Keep original count, limited history/cache and findings, only use projection before hashing.
- The original 7 real producer/SQLite narrow integration does not reduce assertions; the new focused single test verifies that unknown tool content will not be universally deleted, and typed status/content changes can still be distinguished.

## Projection rules

### Complete UnifiedExec result

Only recognized if bash, envelope/call identity matches, complete required result/stream/artifact/command/environment fields are valid. Preserve request command/args, cwd, environment summary, stdout/stderr text and bytes/line count, truncation, status, exitCode, signal, timeout/cancel, process observation, and isolation. Unknown fields remain.

Only delete specific execution envelopes: toolCallId, approvalId, startedAt/endedAt/durationMs, and known artifact references. The sizeBytes of the result JSON is the envelope serialization size, not a new content of the command; the actual size of the stdout/stderr artifact remains.

Generative `content[0].text` only in it**exactly equal to**Original `renderUnifiedExecModelOutput(result)`, and only when there is a text block, the duration is fixed to zero through the same renderer for comparison. No regex may modify any tool body; extra body or unmatched text is left intact. Entire details must not be deleted.

Isolation evidence does not perform speculative path rewriting and retains complete information such as actualCommand, executionCwd/profileHash, etc. If other backends add random content to these fields, they may be conservatively missed instead of swallowing up unknown semantics; subsequent independent real counterexamples of the producer must be available before expansion.

### UnifiedExec stream chunk

Only when the complete chunk, bash, inner and outer toolCallId are consistent, and stream/text/byteCount/redaction/truncation/sequence/ts is valid, remove sequence/ts/inner toolCallId. Preserve stream, full text, byte count and status, and unknown extension fields. Ordinary tools `id`、`time`、`timestamp` Any field with the same name cannot be deleted globally.

### Host artifact / command settlement

The automatic UnifiedExec artifact must accurately meet the producer's role/type/title/contentType, internal and external artifact IDs, and `runId/unified-exec/sanitizedCall/filename` Path; the result ID is the definite name of the producer, and the stdout/stderr ID is randomly created by the real Store, and is verified by the role/ref association in the complete result, and the definite naming is not fictitious. Only for these log/result evidence, the generated identity/path/time is removed, and the result JSON size is removed; the actual stdout/stderr size and unknown extension are retained. They form evidence for the first time, and subsequent new envelopes with the same effect no longer reset the no-progress count. Non-matching artifacts are left intact.

efficient `host_command_settled` Only the executionId is removed, leaving outcome/ownerCurrent/complete observation/unknown extension. The new receipt identity itself does not prove the semantic progress of the task; the outcome or actual observed changes are still different evidences.

Approval, workspace change and other progress events will temporarily retain their original complete semantics and will not expand the scope of this normalization.

## Memory, exceptions and verification

The projection has no cache and does not save raw content; the detector still only saves limited hash/counter. Invalid, partial, and unknown producer shapes will all be returned to their original values, and evidence cannot be lost or verification stopped due to parsing failure. The existing bounded canonical hash and attempt-local lifetimes are unchanged.

Verification order: keep first RED → focused semantic tests → original 7 real producer/SQLite integration → existing detector/orchestrator proximity regression → build/typecheck. Only Root holds the run; the author is not allowed to execute build/test/importdist/Git/CI this round.

The above is a narrow producer/normalizer/durable event/detector verification and is not equivalent to the full real model loop, orchestrator abort, macOS GUI or packaged acceptance. Primary CI does not fall under this threshold.

## C3 Increment: Complete output identity, do not pretend to be full text with preview

Root has actually reproduced: the same command outputs 9450 bytes three times in a row, a common 8 KiB preview, and equal lengths but different tails. Real stdout artifacts are different from the Host stream tail. The third tool_end but an error occurs `exact_repeat`. independent testing `execution-loop-full-output-progress.test.mjs` First time 0 pass / 1 fail, actual exit 1, zero skip/cancel. log `output/e6-20260928/a24-20261015/full-output-first.log` SHA256 `56db22a1bb3a7484b6f9ce51be3804a7c6933468e813d89e502c91c94c48bf3d`。

Therefore, the metadata normalization must also have the identity of the complete observed output:

- producer in UTF-8 decoder and redaction **after**,preview/artifact truncation **Before**, increment SHA256 on all UTF-8 bytes of redacted text in sequence. Can't hash raw secret, can't just hash 8 KiB preview or 2 MiB artifact. stdout/stderr each have independent hash status, and the memory is constant.
- `snapshot()` use `hash.copy().digest("hex")`, the original hash will not be finalized, and repeated snapshots and subsequent ingest/flush are legal. snapshot does not expose internal Hash objects.
- new producer's `UnifiedExecStreamSummary.contentSha256` is all**Observed redacted bytes** For digest, empty streams also have the standard empty SHA. It does not prove that unknown descendants have terminated, nor does it promote incompletely collected output to success. The digest only enters the existing Host details/artifact, and the renderer does not actively display or treat the digest as a user description.
- The synthetic stream uses the same redaction→full digest→bounded preview/artifact sequence. The contracts/core field is optional so that history is read but new producers always write.
- The detector incorporates this digest into semantic comparisons. The history stream is missing digest and `truncated=true` When, the same preview cannot be treated as the same complete output; the entire handled payload conservative fallback, retaining each envelope instead of clearing the exactCount mask loop.
- The complete result only recognizes the result/stdout/stderr artifacts of the producer, and the roles, references and quantities must be consistent.`combined` Or the extra ref without corresponding stream is an unknown extension, the entire payload is retained, and its artifactId is not deleted uniformly.

New focused tests cover arbitrary chunk splits, multibyte/redaction boundaries, empty streams, repeated snapshots/continuation ingests, synthetic parity, stdout/stderr isolation, and equal-length different tails over 2 MiB artifact cap. The original 7, C3 and 8 business assertions are not reduced. If the addition of a field to the formal summary results in a precise expected change in the original empty-summary, only the empty digest field is explicitly added and the remaining assertions are retained.

The tracked-call map of update fallback has been frozen for independent testing and tested for the first time by Root: the start-cap positive example passed in 2 items, and the orphan tool_The third event of update retains 3 items exceeding max2, 1 pass / 1 fail, actual exit 1, and zero skip/cancel. log `output/e6-20260928/a24-20261015/tool-tracking-bound-first.log` SHA256 `d36e43dfd0e1dc8bc2d0cbb336752d3afd71c2936c322ff4032f942a752dcd68`。

Minimal fix: start and update uniformly call the set-and-trim helper of the limited map, and continue to use the existing maxTrackedToolCalls and oldest insertion elimination order. start, delete/reinsert, update, original set(existing), the order remains unchanged, and the counting threshold or business policy will not be changed. The independent two test assertions remain unchanged.

## Pending items

There are no pending product selections for this range. Unknown tools and unconfirmed new backend envelopes are reserved conservatively and may be missed but user content will not be accidentally deleted; it is not claimed to cover all cycles of any tool.
