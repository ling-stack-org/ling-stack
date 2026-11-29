# C01: Tool declaration and Host execution contract for typed new files

## Real Issues and Scope

R10's Engineer Run `run_15ea1c9e-e09d-4032-9aca-fb7b58278282` After successfully reading three inputs,
call `write({patchText: "*** Begin Patch…*** Add File…"})`. Host returns before file execution
`operation_binding_content_form_unsupported`. Successor `checkpoint.effect_unknown` after rejecting the tool
Conservative checkpoint blocking, not a first-time error. QA has not been started and the workflow is blocked; the original eight file SHAs have not changed and the two deliveries do not exist.

Evidence remains local `output/e6-20260928/p3-bash-cwd-contract-live-20261025/`：
capture 073、`r10-write-failed-host-state.json` with real screenshots/AX. This catalog is not submitted as a public product.

The root cause is protocol declaration mismatch: Runner advertises to all Run `write.patchText`, but typed `file_create`
only allowed `path/content`, requiring Host atomic defense coverage. The model follows the advertised legal tool format, but does not execute.
This is not a lack of permissions and should not be resolved by allowing overrides, reissuing tasks, changing prompt words, or ghostwriting products.

## design

1. Host received from `workflowOperationExecution` choose `initialToolSurface.nativeFileCreate`，
   Must be set before real SDK prepared input is generated. This field does not receive model selections and does not grant file permissions.
2. After selecting only `write` The model declaration becomes `path/content` Two required fields, additional fields are prohibited; description of exclusive new,
   Do not overwrite or create directories implicitly.`edit`, normal/private chat/no type plan `write.patchText` Maintain original capabilities.
3. The same Runner tool registration path is used for initial preparation, actual execution, recovery and reconstruction. SDK fingerprint must cover the real
   Tool declaration; Host freezes the selection with prepared input. Native/non-native changes are rejected in both directions when restoring,
   You cannot revert to a new typed execution using the old wide schema, nor can you change typed frozen input to a wide schema.
4. Deserialization validation select vs. actual `write` Descriptors consistent, reject snapshots with only tamper option. No `write` tool,
   This option does not activate any new tools.
5. Host original execution access, owner/source/Attempt verification, file path and content constraints, atomic no-clobber, approval,
   Tool evidence/fan-in, unknown effect checkpoint unchanged. The model may still give bad parameters; the declaration is not a safe boundary.

## Return and Acceptance

Value: protects=typed write schema and frozen recovery agree with exclusive-create Host;
fails_when=typed Runner advertises patches or restore changes schema mode;
why_new=existing tests exercise native success and patch denial but not the advertised schema;
seam=none; no_claim=loopback SDK tests do not prove external-model or packaged GUI success.

- Pre-revision capture 074: Three new regressions failed. The Runner's required is still empty, and the Host does not recognize the selection field;
  This verifies that the protocol link gap is not replaying the failed real task.
- Runner uses the real Pi SDK to check whether the preparation is consistent with the actual request schema, ordinary patch retention, fingerprint changes and
  Schema drift rejected before Provider request.
- Host freeze/restore table covers both options and reverse changes, field tampering.
- The original real Pi + loopback SSE dual-mode test adds wire/persistent snapshot assertions to continue to verify real reads, new
  Approval once, checkpoint and final status, without using self-made tool evidence.
- The original coverage, concurrency, missing parent directory, patch rejection and cancellation tests must remain passed.
- The isolation QA package will be reissued only after directional regression and differential review are completed; R10 or P3 cannot be called successful until the new real project is passed.

## independent legacy

Failure consequential tool still blocks conservatively in the absence of independent and ineffective persistent credentials. `isError=true` Inference can be retried.
This time, the access control will not be relaxed and R10 will not be automatically continued. R5 confirms the undertaking, R6 approves the toast, and the remaining P3/P4/P5 are still progressing according to the overall plan.
