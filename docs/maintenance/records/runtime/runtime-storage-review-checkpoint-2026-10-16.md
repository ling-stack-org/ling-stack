# packaged acceptance: A29–A32, B006, B008 verified local checkpoint

Date: 2026-10-16. Baseline HEAD: a44c4377832b74416cbd332e626a322f9f35ab8d (PR #552).
The only implementation tree: the native worktree `ling-e6-continuation/ling-stack`(Absolute paths are only saved in local QA records);
branch `codex/e6-safe-continuation`. Only the 46 owned entries listed in this article and this article are saved, not the other writer WIP.

## Implemented and tested

| scope | Final evidence (both received by Root with real exit 0) |
| --- | --- |
| A29/A30: snapshot pipeline, complete active writer, atomic restore claim | `a29-a30-final-snapshot-neighbors-20261016.log`，104/104 |
| A31: Exclusive SQLite runtime owner, pre-recovery access, failed lease | `a31-current-complete-neighbors-20261016.log`，42/42 |
| A32: independent poll deadline, original request abort/settle, bounded drain, original job/child recovery | `a32-producer-receipt-neighbors-final-20261016.log`，219/219 |
| A32: Cooperation abort / non-cooperation late ACK, real EOF separation | `a32-scene-cooperative-late-tail-first-20261016.log`，36/36 |
| A32: The real tail after the original SQLite restarts, a POST, and receive COMMIT | `a32-business-recovery-final-20261016.log`，7/7 |
| B006: Task CAS and ledger-specific SAVEPOINT, outer layer approval combination | `b006-task-approval-green-first-20261016.log`，194/194 |
| B008: waiting state closed set, graph/shared parser, illegal persistence limit explicit rejection | `b008-status-gate-neighbors-first-20261016.log`，144/144 |
| Current authored input, fresh source packaging protection | `a29-a32-b006-b008-desktop-inputs-final-20261016.log`，412/412 |

The above has zero fail/cancel/skip/todo; different groups overlap and do not add up to the total number of tests.
A11 independent isolation native neighborhood is 20 pass / 1 fixture-child skip, actual exit 0, which cannot be called 21/21 zero skip.
Core/Providers/Daemon fresh build has actually exited 0; B008 finally fresh Core/Daemon build 0.
Desktop uses real esbuild, but native/compiler/signing is synthetic;
`fixtureOnly=true`、`artifactExecuted=false`, not installation or real app acceptance.

## RED and fixes are not discard tests

- The original snapshot stream, active writer, owner, Task half-write and B008 all remain valid RED→GREEN.
- Before A32 guard was repaired, the real local abort was interpreted by the adapter as remote failed, causing the child binding to be lost;
  Running/handle/child is now preserved for recovery. If the local one is stopped, it cannot be inferred that the remote end has been cancelled/no billing.
- First neighborhood 218 items 205 pass / 13 fail reserved: 12 items are after hook first rm owned temp and then release owner;
  Only move deletion registration after owner/Store is closed, preserving all receipt assertions. Another old fixture did not differentiate between cooperating senders.
- There are currently two examples of the latter: non-cooperative sender preservation and no release of protection before EOF, verifying the true SQLite BUSY and final PNG bytes;
  The cooperative sender does not give fixture EOF, and the original body must be true to abort/settle before it can be stopped, and there must be no false artifact/terminal.
- Do not use Promise.race to pseudo-retire the product's original callback; reject the 5-second drain timeout and preserve the original owner/Store.
  After the original tail ends, you can retry stop with the same instance. Only the Media drain phase is guaranteed to be bounded, and the total stop time of 5 seconds is not guaranteed.
- Absent=any, []=none for illegal gates preserves the original contract; only the restrictions within the valid gate are modified, and all metadata is not subject to strict verification.

## Limited review for those who have not implemented it (Root has read back the full text and verified SHA)

| Report | SHA-256 |
| --- | --- |
| A30 final | 1adabaef9dbb54398657255ead37a8e41a0b063b8fc908dea4afc382f0bea503 |
| A31 final | 85e760f58e07e10441b8cdf9ff73f67f7e6f6b1d49023e9cbc1af57272cb1179 |
| A32 Root incremental and subsequent evidence | d9676c3d33a533cbe1b5c314a2537cc1a64a8bb71b6e55d54caa7a4bec7418b0 |
| Seedance deadline independent scope | bbcdc22bcb87df39e78642cec9a225e05f9fa57acb242542cd1db1e3b4b52d85 |
| B006 final | cb3b68f6e661442a13240ac521fa5140c9c3e493ccbb16ff4301aeec7f11a400 |
| B008 final | a2d6d09ee1b9c1764add51dae47f86095cca174ba6eaf49a1dbecc1c5850d8de |

All are `PASS_SCOPED_WITH_LIMITS` / `approved=false`, not fully stocked, Office or published approved.
The reviewer of A32 has implemented Seedance deadline, so this part will be reviewed by another person who has not implemented it; the relationship between the test authors has been disclosed.
The design document will then only synchronize the progress and will not inherit the entire file hash of the old document; the product freeze will be subject to the actual input below.

## Still not completed, not closing the overall goal

- B009 / B010 design and test-only are continuing and are not included in the verified storage range; B009 first RED 1 pass / 8 fail.
- The rest B/C, public required Q&A→delivery→continuation/recovery, H10/H11 continue.
- The original D1/R1 of the H10 Root budget is not answered, no other authorizations are used for by-election, and the state child is not started.
- Tool security for A18 controlled OS races refuses to keep records, is not bypassed by other means, and is not classified as a Full Access shutdown finding.
- B008 partially detached starter consumes terminal callback reject; the bad gate will not be continued as no gate.
  However, the full-path background error notification has not yet been completed, and subsequent reliability/diagnosis needs to be tracked.
- Affected input incremental independent review → specific Office user approval → new QA package → Class 12 real macOS acceptance still needs to be performed.
- The existing large Store of B006 and the large types/mapper/graph modules of B008 are at risk and will not be expanded or refactored this time.
- The main CI does not check, start, wait, or set thresholds; it does not publish, mint approve, and does not touch the daily database or root checkout.
- another writer document `harness-delegation-storage-checkpoint-2026-10-09.md`
  SHA-256 `8acef2d140ed10724ab3a583533ec11b7cff4c3fabd45727c2159668e6e34044` No changes, no stages.
- Local commit is not equal to pushed/new PR/merged main, nor is it equal to App acceptance. The total goal is still active.

## 46 verified owned input SHA-256

```text
4116e7dda43863910823dd113f23bc5204f7406391289076ceb8a80f0bad7b56  docs/maintenance/records/runtime/runtime-singleton-owner-2026-10-16.md
fff6483a522e9290bc741c8e9ccd9c5498f8347f4c38340b610a903f45106ca2  docs/maintenance/records/architecture/seedance-poll-operation-deadline-2026-10-16.md
dbdf1f4df3004103935871bd5168b5acab52b92f602c80d986b665c64c79b7f4  docs/maintenance/records/runtime/snapshot-active-writer-barrier-2026-10-16.md
6d9e18ac523de9db6bb888b4d3d28d7a9b6361e12eed22928413d75fc5c78aef  docs/maintenance/records/runtime/snapshot-stream-lifecycle-2026-10-16.md
f0c49f09bae689ef59f727e78afa7933b207b4321df6b639ad67b17a2e93bc16  docs/maintenance/records/runtime/task-status-ledger-atomicity-2026-10-16.md
3e4abc417444f2d9870f5f485158afd4c4ba2afcb6a4b5d2bd4f4ff6a852a3c4  docs/maintenance/records/runtime/workflow-status-gate-contract-2026-10-16.md
9dcf2fb9e10e3fd5d786be4642445569a388cfa133ee21ce4cfd8cdf614737d9  packages/core/test/task-status-ledger-atomicity.test.mjs
66259810ef22ee607f38121391285ecf5cebb83c27dc9406244a74ae1a4d7f39  packages/core/test/workspace-snapshot-atomic-claim.test.mjs
ae1acbe51cc941fe319a39c5d33267499e90783b25de56e16ab845e1c9be11ba  packages/daemon/src/runtime/workspace-runtime-owner.ts
c14700fe55957c15b8cb93a8a31e146e512ea04abc067d0faafa38399aacd7af  packages/daemon/test/media-daemon-stop-drain.test.mjs
d1978175c67afe37cde1bc2ce5a37f2fe0532f8e8b430c6631b971974cec9d34  packages/daemon/test/media-local-abort-lifecycle.test.mjs
3798a770c76376572e0790c4ae0d2de3a0596664599ddc0c698364838fd6dd6c  packages/daemon/test/media-shutdown-recovery-integration.test.mjs
4a6b2f12e22a046f28278630adf1c349057fc01a208122c597ec68d1a71d2846  packages/daemon/test/runtime-owner-release-failure.test.mjs
3730914904df6c98068f17ed445b6db8d0a2f3e42cf932db4e106f295231d84b  packages/daemon/test/runtime-registry-ownership.test.mjs
a1e8ea0dc6147b1d6e548faddda2f8d3b407fbadc49182e5add79aeda45077bd  packages/daemon/test/runtime-supervisor-ownership.test.mjs
703e6839ff9e86a64d4b0093d3b3d9bfab90f7726a2ed5f473352022f6a9e4e9  packages/daemon/test/seedance-poll-operation-deadline.test.mjs
2a6117d6c9353bf1a45e8cc4e7cbffbb728177a12ba6e1ecb889c9f782cdd27b  packages/daemon/test/support/media-owned-native-observer.mjs
96a076efcb1cec9c02956a5fe7576ef89f863773145585cb181013ea0da1ba4d  packages/daemon/test/workflow-status-gate-contract.test.mjs
646ed3a5a2e04b3228a5809a6821a289224e6129045151a41b074ff3cf78985a  packages/daemon/test/workspace-snapshot-active-writers.test.mjs
df2c7949b23212596686929e328ebd99eeddc9330d8a7d35488a43663ef94345  packages/daemon/test/workspace-snapshot-fence-failure-edges.test.mjs
6a965e4a3c3f97e55867ac517f6dfeaac11f03a8a0718da9b1b72d5a386fb34e  packages/daemon/test/workspace-snapshot-postcheck-lifecycle.test.mjs
ef872f56cfa415ee0bcb870b8b493684f1b07491c5207c4beadf032226b1d8ea  packages/daemon/test/workspace-snapshot-stream-lifecycle.test.mjs
f88e7ee5d16624c15ca1a00d12507ae4aeec4b7a60a2f34148bc781859e0bfc5  apps/desktop/scripts/packaged-office-native-review-inputs.mjs
683058927a1c5ab396e93ab93e62d42465e8044badf462b983318e5f839f8563  apps/desktop/tests/packaged-office-daemon-source-inputs.test.mjs
3208fc8ecd6a4dfd5bca033a2d1e5a65da610b2cb3ebb3608f5ae5da464018b1  packages/core/src/run-types.ts
23bc6c581dcbf4d0549cc62110a2be119b8397ecf3aedd1dffb3a96cae19707a  packages/core/src/storage/sqlite-run-store.ts
9a4b2c813753c31f6dbf956ac1db54494e3bf55d5df71176d796f9aad533edee  packages/core/src/storage/sqlite/channel-workflow-mappers.ts
0b49a1099c0d24594bfd0a728932bd8d35880fffbc2a49c1a07b3c8a9d4e78bc  packages/core/src/storage/sqlite/run-session-store.ts
037224db53bfbeb554154925ad15b30fc49bfa1c9948b8a32dc272bcd6d46d4b  packages/core/src/storage/sqlite/workspace-snapshot-store.ts
6d0dcb7243f916437c16882b7b6453922847a3dd5f90900818e0088a1fb34d7e  packages/core/src/workspace-types.ts
dcaf1a6406670c9b6153777d4fb74e312a43a2e89b336c3dfa66212704e1e5df  packages/core/test/approval-policy.test.mjs
bcc50b8aa0e3b8482223568a463c147a5815796104eb0b08390664a37017502f  packages/daemon/src/features/channels/workflow-graph.ts
032f7c22cf163636fa032282813cc644d370801abcd38973bf8ba7b311fb069d  packages/daemon/src/features/media/guarded-native-transport.ts
ec0b59fbd66795537c04a612b3fc58bdf20cd9b5260db475a314d5e168cd1e04  packages/daemon/src/features/media/native-http-transport.ts
f0db9b03d806c620f55c816a6bd96414d0199f878fd5f1c942dfc38e2b2e7499  packages/daemon/src/features/runs/workspace-snapshot-restore.ts
1fbff33a55394cfee295ac7ade19ec4468349e8c766efdefd416dc40bcb8b46e  packages/daemon/src/index.ts
0509db95f91aec1b3445cf0b0a1cecfb9586ef91972de370af98d3db48413b59  packages/daemon/src/runtime/media-local-executions.ts
239f4c49801a0cc64b3860ecae4ee385ca032fefba52c8eae01543b0a1eb9409  packages/daemon/src/runtime/store-registry.ts
4f6fef3577081c0d00a4a12fe3a98dcdf8e4393b55d591be9f7ff11b133e2a35  packages/daemon/src/runtime/supervisor.ts
364ded1c478c951d6c542ff94affd7eaf3c9be8633a9ea8de599604ddb89fe26  packages/daemon/test/daemon-startup-cleanup.test.mjs
acde82145edc7ba8cbfe91bf2f4f7377b268f3b4d728335e8b4a7426f8b0af3a  packages/daemon/test/media-host-operation.test.mjs
9e4cbf2f1ffa72408f2b4da559b911bf9ef78019a112c689dbec43d81a92336c  packages/daemon/test/media-local-producer-integration.test.mjs
dd0c74de62e5e58b3cc1360485e415bef1fc099a4e316718e8492dda37c3ee5f  packages/daemon/test/media-local-production.test.mjs
8409fcb639e1d75904ac640a32b03c6b57ee6212bcb2e1be630b2fbf61f84f7c  packages/daemon/test/media-scene-cancel-lifecycle.test.mjs
619ddb7c08c41eecf6aaf4a9b53c86e5d89c025823367cb24682eac182454095  packages/daemon/test/store-registry-initialization.test.mjs
a83e75289ad5cb49d66d0f4344556f3b768659935f179069f195747efe2d4cd3  packages/providers/src/vendors/seedance.ts
```
