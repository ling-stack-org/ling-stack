# Attribution of execution details and final response

Status: 2026-10-27, Shared Web Implementation Contract. Replaces the old "end-expand the entire TerminalReport again" display contract; does not modify the fact store, completion decision, or model text.

## goals and boundaries

Normal conversations, teammate private messages, channels and nested sub-Agents use the same timeline renderer. Command, working directory, output, time consumption, exit code are specific `commandExecution`;File changes belong to `fileChange` and separate edited file cards. The final reply no longer copies these machine fields, nor does it re-pave the full report.

This adopts Codex's typed-item principle and is not a claim that the open source TUI is the same as the final DOM of the desktop client. keep current `ConversationTimelineCommandRenderer` / `CommandDetail`, without rewriting the tool UI.

## final result projection

Execute existing `visibleTerminalReportTimelineItem` Privacy projection, regeneration sharing `terminalReportFinalPresentation`, used by renderer and daily response copy.

When final narration has been completed:

- Successful and no additions: the second report summary is no longer displayed.
- Non-successful: Displays the compact true state and does not change to success because the model says "done".
- Keep check conclusions that affect the results, including failure, blocking, cancellation, not executed, and unknown; Host explicitly marks informational skipped/not_run can be omitted.
- Retention of incomplete participants, pending or unknown risks, approvals pending/rejected/expired/cancelled, and fact corrections and non-file/diff/test_result delivered.
- Do not repeat passed inspections, completed participant narratives, complete Changes / Sources list, commands, duration.

The currently exposed participant projection has no required fields, so optional and hidden cannot be guessed in the UI; all outstanding participants are conservatively retained. The required fan-in is still determined by the Host and is not inferred from the UI count.

Preserve safe fallback without final narration:

- The outcome summary can still be used as the final text; the Host fallback can fill in bounded file names and check title/status.
- Do not replace the check name with the original command, do not compile the summary from the output, and do not create evidence from the metadata count.
- Interruptions, unknown effects, and unexecuted checks still have visible endings; they will not be declared complete just because the tool exits 0.
- Attention checks and risks are presented in compact entries and are no longer attached to the fallback body a second time.

## Copying and Fact Preservation

`response.copyText` Still contains all agentMessage/commentary/final of this round, and cannot return to "only copy the last paragraph". Replication is only provided for settled responses.

`timelineResponseCopyText` Append visible additions to the original text with the same projection of the final result; do not surreptitiously append the entire structural report. If the model text actively mentions a command or exit code, it will not be parsed or rewritten.

`terminalReportCopyText` Preserve as explicit full structure report serializer: Continue privacy filtering, preserve full Markdown, command fence and report full text testing; it is not a daily response copy. SQLite reporting, RunEvent/ExecutionAction, generation, sourceRefs and final state determinations are unchanged.

Separate edited file cards, total/per-file +/-, change jumps, child isolation, single footer and accessible disclosure remain current implementations.

## Verification and non-claim

First use Vite SSR to load the real production renderer to do RED→GREEN, and then verify the original display policy, fallback, complete report serializer, response ownership, privacy and source contract. Synchronously update the three-entry mocked browser E2E contract without skipping old exception scenarios.

SSR/mocked E2E is not a replacement for macOS packaged GUI. The final new package needs to contain this UI bytes, and Root will complete the new Office input difference, independent review and real client acceptance; screenshots of the old package do not cover the current implementation.
