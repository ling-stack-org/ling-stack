# A28 Private chat logic pause and persistent recovery checkpoint

Date: 2026-10-16. Baseline: A27 `d1f1c05caf26a5fbb5ad2b1190cee629253e7785`，
Its parent is merged #551 `da396aaf35c5ebe8302ff2fb33ef483676f02e00`。
This record is not a packaged acceptance completion, Office approval, release approval, or actual macOS App acceptance.
The main CI does not query, enable, wait, or serve as a threshold according to user requirements.

## Realize boundaries

- Core-specific observation/CAS transaction verification native owner, canonical source, input snapshot,
  Turn/Run/WorkUnit/Attempt and persistent proof; unchanged does not write repeatedly, and stale does not replay to the successor.
- Physical Runner returns no longer directly end logical replies. The real approval suspension remains the original message/Turn pending;
  After the recovery is successful, it ends with the same message. The empty result clearly fails and the unknown fact is not forged successfully.
- live, GET, terminal, startup recovery, denial and preflight shutdown shared life cycle rules;
  GET remains read-only, and refresh notifications use the existing runs domain.
- The ready producer must carry its own complete source fence. Old callbacks, broken projections, and missing fences are not up to date
  The permissions of observation are updated to successor.
- Approval continuation backtracks on an immutable basis according to the complete and durable predecessor chain, up to 64 hops; rejects missing links, rings,
  Ambiguities and unknown effects. Both the safe suspension writer and the chain reader reject non-text or whitespace Attempt attributions.
- prepared continuation binds the real claimed target/fence before asynchronous preflight; undispatched shutdown
  Can only be safely paused after Core atomic verification. There are no new tables, universal transaction callbacks, or loose compatibility bypasses.

Large existing files are only wired, and verification and proofing are concentrated in dedicated small modules. Default private chat HTTP is still not opt-in required
user-input yield, the public answer still returns 409; the internal yield proof test does not mean that the public Q&A continuation has been completed.

## Root actual verification

All use isolation HOME/workspace/SQLite and deterministic fixtures, do not call real models, real credentials,
Keychain or daily database. Both fresh Core and Daemon TypeScript builds have actual exit 0.

| complete file group | result | output/e6-20260928/a28-20261016/ original log |
| --- | --- | --- |
| Core admission / proof / committed private yield three files | 64/64，exit 0 | core-full-boundaries-postfix.log |
| Daemon pause, resume, live settlement, projection, owner five files | 40/40，exit 0 | final-postfix-focused.log |
| Approve and privately chat nine adjacent documents | 187/187，exit 0 | final-approval-private-neighbors-postfix.log |
| Core private input/yield adjacent file | 73/73，exit 0 | core-private-yield-neighbors.log |
| Current Desktop authored source input | 408/408，exit 0 | desktop-current-source-inputs.log |

Each group has zero fail/cancelled/skipped/todo, and overlapping groups are not accumulated. The entire Daemon glob is not running.
Desktop's first stale-dist use case uses real esbuild, but native/compiler/signing/verify is synthetic;
These steps are not called by the fail-before-build use case, artifactExecuted=false. Not new package or real GUI acceptance.

True RED reserved: original message was failed by error during pause; delayed ready borrows successor fence;
Complete A→B safe pause→C original message is still pending after success; non-text/empty Attempt effect error allows safe pause.
The first seven cases of chain failure due to legal prerequisites will not be counted as business RED, only the 2 pass/5 fail after the SQL schema is corrected will be counted.
The only failure near the first 186/187 is the old test fixture; only fix method waiting_for_approval, approvalId and
Strict CAS stub, retain the original HTTP/approved/deferred/invalidation assertions, and completely rerun 187/187.

## Freeze and evidence

34-item final input list `final-runtime-inputs.sha256`：
`4cc409c1bc78d78652ddeb776147f7ed7ba349db0981b5fa7d5574156b24277c`。
Root check 34/34 is consistent; this checkpoint document will be saved separately later and will not be used as input for previous compilation.

| Original log | SHA-256 |
| --- | --- |
| core-full-boundaries-postfix.log | 14d380d8cc77f0823e36eed959b9991ff39c360e290d958aceb8249fb77fcc30 |
| final-postfix-focused.log | 1c71c013e773168badbca720afa5293dbf2c4547c1f7d6c8c3a5670b26f8d412 |
| final-approval-private-neighbors-postfix.log | 37c54dfa96d4abe5e59de0b94e6e9be326a43d1de39776eb9ebba4998b707a49 |
| core-private-yield-neighbors.log | a4a4f16e68e97b9491916b29a826095b4e512539357ae64c1d9e38c9d05142cd |
| desktop-current-source-inputs.log | 72c89c7bdf347dbd4f310e41c90b767b50bcaee71aa15a06a20fd04dc87b3ef4 |

Reviewers who have not implemented the product have given `PASS_SCOPED_WITH_LIMITS`, confirm residual blocking 0, approved=false.
Root has read back the full text `final-independent-review-20261016.md` And core SHA-256:
`404535dfe23ad25d350ce03f6f54a34702c654a5a8ed59994eeebd3b8f84605d`。
The reviewer wrote the recovery/yield tests himself, and the report clearly does not refer to these two files as independent test reviews;
The independent review only covers the increment and necessary seams of the frozen product, and does not pretend to be a review of the entire Daemon/Office full text.

## Follow-up

A18 real controlled OS race, other named items, specific frozen Office
User approvals, new QA packages, and acceptance of class 12 real macOS GUIs are still pending, and the overall goal remains active.
No publishing, no generating approved, no reset/clean/stash/force/admin, no bypassing hooks.
Another writer document holds the SHA `8acef2d140ed10724ab3a583533ec11b7cff4c3fabd45727c2159668e6e34044`，
Not included in this submission. Root checkout does not move. There are no new product decisions to be selected by the user in the A28 range.
