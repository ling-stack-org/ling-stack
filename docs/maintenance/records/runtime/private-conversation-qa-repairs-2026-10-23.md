# P3 private chat QA discovery and repair — 2026-10-23

Scope: Current packaged acceptance private working tree, isolated from macOS QA. Not a release or overall goal achievement record.

## Three issues identified

1. New private chat task approval exists in Host pending and Sidebar counts, but there is no button in Composer.
   After actually refreshing the same client, the original approval is immediately visible. The root cause is that the approval attribution filter relies on the global load that is independently loaded at startup.
   Run/WorkUnit cache, refreshed and attribution verified current private chat snapshot is not used. Repair reuses the snapshot without compositing
   Run, do not relax teammate/thread/cwd filtering, and do not add new Host requests. Browser regression two positive cases failed in old wiring,
   Passed after fix; error timeline owner/WorkUnit owner does not show approval, zero decision requests. Joint test 72/72.
2. After writing the three files in the private chat, the file card falsely reported "Incomplete evidence of historical differences." Host public API confirmation immutable
   review return `File-change provenance includes a non-reviewable path.`. The root cause is actually managed
   The root of the worktree is located at `.ling-stack/worktrees/teammates/...`, the old path check also rejects the ancestors of the legal root.
   Fix to only allow frozen Host directWorkspaceSnapshot certified managed/ready root ancestors; teammate,
   executionCwd and worktreePath must match the corresponding Run. Root internal metadata, traversal, sibling paths,
   Malformed Windows paths are still rejected; the original sealed path, uniqueness, content hash, and scope verification are retained.
   New use case real RED→GREEN; review/native-write 22/22, recovery/direct-context/projection 31/31.
3. The private chat offline task once flashed "web_search is blocked". The root cause is that the wide regex of Host eager-prefetch changes from "Not connected to the Internet"
   Matches "Internet". This QA did not have a search backend and did not send out real searches; it cannot be said that the content was sent out at that time.
   Fix so that explicit offline/negative expressions for opening URLs do not trigger prefetching. The independent review found that the omissions of direct negative URLs have been filled in;
   Secrets, DNS, fetch, and progress are all zero-called; the old behavior of searching/opening URLs must be retained. The final document is 19/19.
   This is a limited conservative reminder, not a universal language permission determination or an offline security commitment, and does not change the model tool approval policy.

## Review and evidence

- The source code differences between the two hosts were reviewed by a real independent review agent, which did not participate in the implementation. The remaining finding=0 in the final selected range.
  Public RunRequest discards fake private chat snapshot; independent POSIX/Windows/UNC memory probe19/19.
- Complete independent review records, SHA, original RED/GREEN and Host evidence are located at
  `output/e6-20260928/p3-private-host-delta-independent-review-20261023.md` with the same directory log.
- Web766/766, Web type check, conversation-ui-core191/191 have passed; will not be run again for new records.
- This round of Host source code has been compiled and diff-check passed. The subsequent complete Daemon startup does not isolate the default workspace.
  A migration marker conflict occurred, and the process was interrupted and the log was retained; it does not count for the current entire tree acceptance. Fresh must be used later
  Ling home and default workspace cannot modify the real database or relax migration guard to pass the test.

## Real case progress and pending verification

- N02 real small project five files +311-0, project test 11/11; TerminalReport and result Item lineage accurately match.
  Have actually clicked on package.json, ledger.js, cli.js, expanded "File + 2", README and the main "View Changes" entrance.
  Corresponding files are correctly positioned, highlighted, line numbers and real +/- visible, and have passed the project test without re-running.
- P01 original package real tool private chat was finally successful, test 2/2, single final reply, no other Agent messages. Evidence of the problem before repair
  Retain and do not change the real SQLite history; new packages still need to be verified for approval without refreshing, and historical files can be restored through diff.
- The tenth round of N03 has recalled three facts from the first round in the real client; Host confirmed 10 turns, 9 successes, 1 failure, and 0 actions.
  The last accepted/request/execution snapshots all refer to the first round of Items. The sixth round of Provider failed to retain; reopen the history and
  The continued constraint task is still to be verified, and it cannot be said that the complete N03 has been passed. For precise evidence see`p3-current-checkpoint-20261023.md`。
- The current running package SHA is still`114ddf774501da14eb9df2035b21a10533e62f2cb688f0ab2a6f0283c801d3a0`，
  **The above three fixes are not yet included**. Separate certificates must be kept for the new package differential review, packaging identity and real-life scene re-inspection.
- Channel required fan-in, recovery, dynamic delegation, Office, H09 and full matrix continue to execute as planned.
