# Run compressed frozen task constraints

This page supplements H2 of [evaluation context reliability design](../platform/evaluation-context-reliability-integration.md).
Summary is a corrosive description of progress and cannot replace accepted user tasks. Retaining the original task does not guarantee that the model will necessarily comply with the output format;
Real products must still be strictly inspected and accepted according to the original requirements.

## evidence and boundaries

The real PqqdUw case yielded nine committed seals. Freeze input `"name"` with raw JSON; SDK compressed view
The original mission has not been preserved verbatim. The abstract still mentions `name / rows / firstValue / lastValue`, so the schema cannot be asserted wrong
Totally caused by amnesia. Old Runs, result files, and failed verdicts are retained, and history is not modified to make passes.

## Modules and data flows

1. Runner has prepared input's `userPrompt` which is an immutable source; local Runner that does not provide prepared input
   The call only freezes this `formatTaskPrompt(task)`. No constraints are extracted from the summary, no fields are inferred, and no other sessions are loaded.
2. A pure projection treats the verbatim original task as a normal `user` message when the SDK message contains `compactionSummary`
   Place after the first summary. Existing identical user content will not be inserted repeatedly. The initial input will remain unchanged, and the final character will not be changed.
   Tool call/result pairing, tool sequence, or SDK memory/SessionManager history.
3. The SDK context hook uses this projection before executing the tool result budget. Runner provider boundary is verified again
   The original task still exists; if lost, latch failure occurs and dispatch is refused. Compressed summary requests are not task requests and are not processed as new tasks.
4. The Host's pre-compaction, installed view, and tool round progress all use the same projection.
   The sealed model view saves the actual user constraints used without claiming that the pure SDK view comes with its own constraints. Existing Run/Attempt,
   prepared fingerprint, context view, SHA-256, predecessor, and admission fence continue to control attribution.
5. daemon restart only installs the sealed view of Host verification. projection is idempotent; after recovery, the frozen task will still be used
   Verify that the original prompt is not resent, the completed tool is not replayed, and the assistant-complete view is not changed to continue.
   When the seal itself lacks the current frozen task or contains other tasks, it will be rejected before the installation/model/tool is executed; it will be temporary if it cannot be restored.
   Synthesize the unsealed prefix, and then execute the tool to wait for subsequent progress verification to fail. During the development period, compatibility and continuation of unconstrained old seals will not be retained.

## Exceptions and safety requirements

- The original task will not be upgraded to system/developer permissions, and new file/command permissions will not be granted.
- Fail closed when the original task exceeds the remaining budget of the model or the upper limit of the sealed view size; the task is not cut, the budget is relaxed, or the hiding fails.
- After the SDK hook throws an error and is swallowed, the provider boundary cannot continue to send task requests that lose constraints.
- The original task and sealed view content remain internal restricted evidence, and the public RunEvents/UI does not add private full text.
- No tables added, no changes to canonical conversation history, contextSegmentId, batch, or completion evidence.

## acceptance

First keep the red test without repair, and then verify the pure projection, SDK actual compression, repeated compression, recovery, Host progress,
Loss of constraint rejection, cancellation and capacity rejection. Finally run the real packaged H2 with the new unique tag; old failure cases are not reissued.
Fields, anchors, batches, unique reads/writes, atomic actions, sealed lineage, and final GUI must pass simultaneously.
