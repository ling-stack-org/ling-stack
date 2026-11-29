# C01 generated content fact dependency

## Problems and Boundaries

R9 real client returns `contentSource.inputOperationIds` Verification failed, no new workflow/Run or file effects.
The rejected model candidate is not persisted, and the synthetic probe below cannot be called a replay of the original candidate.
Minimal native test confirmation: both existing binder and persistent plan validator only allow file_read, unable to express
"Generate reports based on the files you read and the test results you perform." Simply changing prompt or canceling dependency verification cannot fix the contract.

## unified compact

`generated_objective.inputOperationIds` Represents a factual input with the same owner, rather than a set of file paths.
allow `file_read` and `run_command`, and each ID must exist, belong to the same participant, and explicitly appear in
The write operation `dependsOn`. Unknown IDs, write inputs, cross-owner references, and dependency loops continue to be rejected.
Cross-Agent delivery must be declared by the recipient as an independent file_read, and relies on the producer; does not borrow the producer's read or command permissions.

- file_read contributes inputRefs/readPaths according to existing rules; file_edit retains its existing target read permissions.
- run_command only contributes Host command result dependencies, not its inputs, projectInputRoot, cwd or exactCommands
  Copies to report write operations without adding read, command, network, or environment permissions.
- Tool access continues to follow the existing validateDependencies: the only owning step/Run and freezing plan are consistent with owner.
  The corresponding operation must have real success evidence. Approvals or model readme do not replace command results.
- fan-in continues with atomic ExecutionAction: exact command/cwd, exit0, non-cancel/timeout/signal,
  And verify the order in which the preceding operations are completed. Another Run, failure, missing exit code, or missing evidence cannot support reporting success.
- Strongly typed commands must also contain explicit `timedOut=false` and
  `cancelled=false`. The UI legacy fallback for normal history can be retained, but is replaced by `isError=false`
  The inferred exit0 is not accessible or fan-in-consumed by strongly typed tools; it is not the case that "the tool does not report an error, which means the command was successful."

No new tables are added, frozen history is not modified, and commands are not automatically replayed. Keep bindingVersion=1 and existing field structure;
This is a clear definition of the same field dependency type, and the binder, persistence verification, and model contract are updated at the same time.

## acceptance

Added native test coverage read→command→report, command input only, no permission expansion, same as owner/explicit dependency,
Failure/cancellation/timeout/lack of evidence/wrong directory/wrong command/cross-run/out-of-order for persistence plans, tool admissions, and fan-in.
Tests only use temporary SQLite and synthetic RunEvents; not external models or packaged GUI acceptance.
After independent review to strengthen the effective cwd, 056 reproduced the old narrative tool_end is the evidence gap from which exit0 is inferred;
Existing real typed Host execution paths still return unifiedExec, with no evidence of model bypassing the executor.
Subsequent independent reviews must be carried out, a new QA package must be built, and the only new nonce real task must be submitted; the old R9 must not be changed to success.
