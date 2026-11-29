# A27 Two axes of authority and approval fact projection checkpoint

Date: 2026-10-16. Baseline: Merged #551,`da396aaf35c5ebe8302ff2fb33ef483676f02e00`。
This record covers the "implementation and verification pending" in the pre-design document and only describes the current source code checkpoint of A27.
Not packaged acceptance completion, Office approval, release approval, or real macOS App acceptance.
The main CI does not query, enable, wait, or serve as a threshold according to user requirements.

## Realized scope

- Private chat collection/SSE transparently transmits independent authorizationMode / workspaceAccessMode.
- Three sessions share resume/fork builder to retain and verify the two axes requested by the source; normal resume rejects illegal existing axes before accepting new input.
- New executions still use the current workspace policy and Host gate; the source effective policy is not reused for new authorization.
  Ordinary forks still remove the parent Full Access receipt; unconfirmed Full Access children are explicitly rejected and are not downgraded silently.
- Shared read-only approval-event-state predicate Checks the ownership/decision of a persistent Approval against the current Run state.
  The audit event of immediate policy-deny no longer mistakenly causes WorkUnit/Thread to enter waiting or failure; the actual approval waiting period maintains the original life cycle.
- The new helper incorporates fixed authored source lists and fail-closed packaged input regressions for missing digest/variable bytes/missing source code.

There are no new SQLite tables, migrations, permission policies, or compatibility bypasses. old missing axis read_only contract with first-class read_only
There is still a clear distinction, and there is no adapter fix to overwrite the old permission semantics. Large existing files are only thinly wired, new rules are concentrated in small helpers.

## Root actual verification

All use isolation HOME/workspace/SQLite and deterministic no-effects Runner, do not call the real model,
Real credentials, Keychain or everyday database. fresh Daemon TypeScript builds actual exit 0 twice.

| complete file group | result | Original log, located at output/e6-20260928/a27-20261016/ |
| --- | --- | --- |
| 19 HTTP permissions + 14 approval SQLite projections | 33/33，exit 0 | focused-postfix-full.log |
| Seven prepared/fork/schema/permission/Turn/preview adjacent files | 125/125，exit 0 | neighbor-full.log |
| Three Approval Lifecycles/Resume/Production Q&A Pause Files | 150/150，exit 0 | approval-lifecycle-full.log |
| Current Desktop authored source input | 380/380，exit 0 | desktop-source-inputs.log |

All four groups have zero fail/cancelled/skipped/todo. 14/14 alone is a subset of the 33 above and is not summed repeatedly.
The entire Daemon glob is not running. Desktop uses real esbuild, but native/compiler/signing is synthetic,
artifactExecuted=false, it cannot be said that the new version of the App has been launched or the GUI has been accepted.

Keep original fixture errors and real RED: 0/15 for original 15 items after fixing URL; 14/15 after fixing two axes to expose audit contamination;
Standalone SQLite projection first round 4 pass/10 fail; fix normal fork message_end The two terms after the premise 0/2.
Not removing assertions, extending timeouts, or failing fixtures as product REDs.

## Freeze and independent review binding

11-item final input list final-inputs-before.sha256:
`fa9a7f27bc23d5f889d1c8dbe67c1c81f9f9bfa71ceca5949660fca947f9379b`。
Root again cored to a consistent 11/11 after the final run.

| evidence | SHA-256 |
| --- | --- |
| focused-postfix-full.log | 5b65d997ee0af085e4fa96217baf9d5e43208cfde71f19c51165f85ce656f48a |
| neighbor-full.log | d82c5281936bcfad61d68bffd99414b9b7418bf5ca0828bd0533f434a0ced2eb |
| approval-lifecycle-full.log | 3b8cfff7885d225a814307299bff113e17cd783541323779862f505a569f29fd |
| desktop-source-inputs.log | ce61dd91ab8e701d902c1ef05be0a2cf20719b43c5c8bb732ce62b9fc6016715 |
| final-independent-review-20261016.md | 0160ffcd21bef26b769f26db59cb58e71eee8310a3e9fbeb8db32abb2c507045 |

Independent review conclusion PASS_SCOPED_WITH_LIMITS、confirmed_remaining_findings=0、approved=false。
The reviewer did not implement the product; he wrote the 14 audit tests himself, so the report does not refer to this test file as an independent test review.
Root has read the report in full and verified the SHA. The independent review only covers the frozen increment and necessary seams, and does not pretend to be a full text review of the entire Daemon/Office.

## Follow-up and unfinished items

Two true index shutdown/runtime for A28_The suspend business RED has not yet been fixed; its detailed design and six-case tests are not part of
This checkpoint. Continue atomic private message writing, pause classification, resume termination of the same message, and late callbacks to isolate the complete link.
A18 controlled OS race, remaining named items, concrete freeze on Office user approvals, new QA packages, and 12 types of real macOS GUIs
Acceptance is still pending. The overall goal remains active; there are no new A27 product decisions to be selected by the user.

Another writer document holds SHA 8acef2d140ed10724ab3a583533ec11b7cff4c3fabd45727c2159668e6e34044,
Not included in this submission. The root checkout remains unchanged; no reset/clean/stash/force/admin is used, and no hooks are bypassed.
