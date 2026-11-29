# Persistent permissions version of pending channel action

Status: 2026-10-28 Implementation and directional acceptance; not new package GUI, Office review or merger completion record.

## Problems and goals

Pending operations have frozen full commands, participants, inputs and only slots allowed to be filled. Answer The execution graph cannot be regenerated.
But "current permission value + updatedAt" cannot prove that the permissions have not changed during the waiting period: A→B→A can restore the same value,
The caller can also provide the same timestamp. In contrast, updating only the save time will invalidate normal tasks.

The goal is to allow true permission/execution configuration changes to permanently expire old pending operations, while allowing topic changes and true no-ops.
This does not add new permissions, does not automatically execute the tool, and does not treat the current channel binding as unlimited read authorization.

## Storage and actual call chain

New migrations 192 and `channel_pending_authority_versions(scope, owner_id, revision)`。
Registered through the original Store initialization path, installed after the existing parent table has been repaired; does not rewrite old sessions, decisions, or execution records.

| Version ownership | Writes that affect this version |
| --- | --- |
| workspace | Workspace execution default configuration, four standardized permission default values, tool approval policy/allowed write path |
| channel | Bindings/Status/RunPolicy/Tools/Default Routes, Memberships, Collaboration Agreements, Council Bindings and their Effective Configurations/Members |
| participant | Actual Agent capabilities, approvals, status, model/runner and execution instruction configuration |

SQL trigger advances the version within the same transaction as the original write, without relying on the application caller to remember to write another version.
The owner deletes and retains the tombstone, rebuilds it with the same ID and continues to advance; rollback also rolls back the version.
The version is limited to a non-negative safe integer. Overflow rejects the original change and does not wrap around to zero.
The first time an owner exists, it is backfilled with zeros; subsequent openings of the database do not rebuild the version from the current value.

`RunStore.getChannelPendingAuthorityVersions({ workspaceId, channelId, participantIds })`
Read the exact owner closure and check workspace ownership, persistent markers, table/trigger definitions, and integer integrity.
Missing/corrupted cannot be returned updatedAt, default zero, or current value; to `channel_pending_authority.*` Errors propagate upward,
Not pretending to be a model slot filling error.

Daemon first reads the effective protocol, participants, Ling executor and approval policy, so that lazy initialization ends first.
Read the version again. The fingerprint contains both the real value and the persistent version, but caller updatedAt is no longer considered a version.
Actual participants include direct members and council sources, and Ling must also be included when present.

## Freeze, resume and failure

1. Freeze: Keep the complete pending graph, source/assignment/required participant manifest and new fingerprint.
2. Answer: Only apply named slots, verify source/answer/draft identity first, and then verify current permissions.
3. Release: Recheck permissions within the original synchronized SQLite atomic consumption transaction; no await or tool side effects in between.
4. Version changes: persistence `channel_pending_operation_authority_changed`, zero resolution/proposal/Run/tool.
   Restoring the original value, restarting or replaying this answer cannot revive the old operation; new tasks require new user requests and planning.
5. Not relevant reply/no_reply does not enter execution recovery and is not blocked by errors due to expiration of old operations.

New fingerprints are not compatible with old non-persistent version pending hashes: they expire safely rather than implicitly upgrade or expand privileges.
The completed history and persisted results will continue to be read according to the original recovery path, and the tool will not automatically replay.
This version is not an authorization credential, and the existing permissions, sandbox, command approval and effect evidence chain will still be used when it is actually started.

## Evidence and follow-up thresholds

Functional evidence is located at `output/e6-20260928/engine-lifecycle-native-acceptance-20261028/`：

- 018/019: Category 5 true Store ABA continuous RED, 25 pass / 5 fail.
- 020/021: Join council policy/member/status with three timestamp-only no-op, continuous RED is
  25 pass / 11 fail; both are product behavior errors, not fixture/import failures.
- 022/023：Core/Daemon TypeScript emit，actual exit0。
- 024: The exact same 36 commands GREEN, zero failures/skips/cancellations. Static model, ad-hoc SQLite, non-GUI.
- Core migration, integrity, delete/rebuild, rollback and adjacent persistence verification, and 025 adjacent Daemon matrix
  Also keep their complete receipts; unfinished commands cannot be pre-recorded as passed.

Final local results: 025 Daemon adjacency matrix 145/145; 026 Pending continuation expansion matrix 38/38;
028 Core permissions/migration/approval/teammates/channel/council combination 245/245, both actual exit0, zero skip/cancel.
The old schema fixture only constructed the historical morphology after removing the exact migration192 structure from its own temporary database;
Production integrity checks are not relaxed. Two consecutive rounds of RED and all original behavior assertions retained.
Subsequent independent review report `pending-authority-epochs-independent-review-20261028.md` These final states are bound,
This precise difference has no remaining confirmation issues and does not equal a full branch review.

029 Verified with unmodified official reader QA-only Exact mapping: 15 native / 1,642 packaging,
Formal row SHA256 `d9614f8fac98b80ad5574513b5cfb12cd242a2d7d0491e0f2b2578944a9c4410`。
The user will continue to have isolation QA authorization and will not be released; the original proposal will remain false/null. The new package GUI is not yet complete.

Subsequent independent reviews must overwrite new Core/Daemon bytes; fixed Office input manifest to explicitly incorporate new runtime leaf,
But inclusion on the list does not equal approval. Only after the independent review is closed and the original official reader accepts precise review mapping can a new isolation package be constructed.
Real clients need to recheck affected pending connections, permission expiration diagnosis, recovery and sharing display. Old package screenshots cannot be replaced.
