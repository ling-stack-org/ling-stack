# TerminalReport rollback ending: shared display contract

Status: Source code and automatic regression passed; not yet included in the new macOS QA package and cannot be considered as GUI acceptance completed.

## Confirmed issue

The model summary of the real R11 generation 2 times out after 45.075s. The Host correctly retains the execution results and
A fallback is generated, but the default ending only displays "Task completed. 2/2 steps completed.". The report is true
File and check information; no need to rerun tools, extend model budgets, or treat sub-agent text as evidence of execution.

`fallbackOutcomeSummary` Only the status and step number are output; the original shared display does not have report provenance.
Host fallback cannot be reliably distinguished from normal model summaries. Using text regularization to identify sources will accidentally damage normal responses.

Channel Host `presentationRole=narration` Already in the unified timeline `addItem` The stage projection is
`phase=commentary`. Keep "Run Started" as a historical process and do not upgrade it to the final answer.
Nor does it delete history based on text content. The existing final state narrative decision does not allow commentary to override the only report ending.

## design and borders

1. Shared terminalReport item adds optional `reportStatus: committed | fallback`, from existing
   Host report status is transmitted directly. canonical projector uses the same fields as channel adapter; it is different from
   `outcomeStatus`, no new SQLite fields, protocol events, or completion credentials are added.
2. Supplemental bounded fact preview only when explicitly fallback and without valid final model statement: up to four
   Deduplication file path, command/title of four truth checks and original status. Normal committed and source
   Unknown reports maintain the original display, do not guess the source, and do not generate new natural language conclusions.
3. Execute existing privacy projection first: mixed private/audit/developer_only/secret_adjacent source
   The entire content is hidden; strong restrictions on the same identity cannot be overridden by weaker copies. Do not display sub-Agent readme,
   raw stdout/stderr, internal source ID, nor fabricated checks or files by section count.
4. Paths and commands are displayed in literal inline code. Each item can be up to 160 characters. Normalized control characters are not included.
   Select fences that are not enclosed by original backticks. Preview truncation does not affect full reports, details and replication.
5. The short preview does not share the total number of additions and deletions of the change: one change can contain multiple files, privacy projection
   It is also possible to remove internal paths. Precise file-by-file +/- and diff navigation continue to be provided by the original file card.
6. Failure, cancellation, blocked critical run interruption/impact unconfirmed prompt retention, cannot be due to supplementary delivery
   facts and downplay risks. required fan-in, execution/approval, generation, copy owner, and nesting
   child isolation remains unchanged.

## Evidence and unfinished items of this round

- Original fallback fact test RED: 4 failures out of 9; provenance RED: 1 fail out of 10.
- Multiple file totals mislabeled RED: Target 1 failed, real output had +12/-3 labeled to both files.
- Final two directed files 20/20, no fail/cancel/skip.
- Full shared session core 197/197, full web 831/831, web typecheck and diff-check exit0.
- The log is located at output/e6-20260928/fallback-final-{focused-green,conversation-suite,web-suite,web-types}-20261025.log;
  Multi-file RED is retained in fallback-multi-file-count-red-20261025.log.

The running QA package is still f5168a2f and does not contain this WIP. The next stage requires an independent review of the difference and the original
QA-only contract updates freeze input and build successor packages, then view the display and copy of the original R11 results without
Rerun the completed tool. This round cannot replace R5 to undertake authorization, SSE/Daemon recovery, dynamic delegation,
Remaining acceptance of Office GUI or H09, overall goal remains active.
