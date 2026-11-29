# B-008: Workflow waiting state and gate restrictions are not lost

Date: 2026-10-16
Status: Three minimal product fixes implemented. First RED 31 items 16 pass / 15 fail, actual exit 1;
fresh Core/Daemon build actual exit 0, five complete files final 144/144 actual exit 0, zero failures/cancellations/skips.
Those who have not implemented will be subject to narrow review `b008-status-gate-independent-review-20261016.md` No confirmation blocking, approved=false; not App acceptance.

## Root causes and boundaries

- `workspace-types.ts` The Workflow / Step union is included `waiting_for_input`, but corresponding to runtime
  The value is missing from arrays. State machines and reality `commitUserInputYield` Support this status, GET query and custom
  The template parser however relies on leaky arrays and rejects legal values.
- graph gate parser uses string-array reader without allowed whitelist; after compilation, gate will be directly
  Write step metadata. When Core mapper encounters an unknown list, or a valid waiting list rejected by a leaky value array,
  Bundle `requiredForStatuses` become `undefined`, but still retain the gate.
- orchestrator selector treats absent as any; the actual post-gate call is passed in `succeeded`. therefore
  The waiting-only / unknown list may become additional approval or blocking after succeeded, rather than the exact original limit.
  Currently, we only confirm this static link and do not claim that misapproval or permission bypass has occurred in the daily database.

## minimum complete contract

| List input | HTTP graph / custom template | Persistent reading | selector original semantics |
| --- | --- | --- | --- |
| Not provided / undefined | Accept, keep unoffered | remain unprovided | any-status (preserve original behavior) |
| `[]` | accept and keep | reserve `[]` | matches-none (retain original behavior) |
| An array of all legal Step states | accept, include `waiting_for_input` | Leave it as is | Matches only listed states |
| unknown / empty string / mixed / null / scalar | Rejected, no compilation is written | Explicit invalid-record error, abort reading/arranging | Degradation to any is not allowed, and gate is not lost. |

1. runtime arrays are consistent with legal closures of union / state machine; illegal GET status is still rejected.
2. graph and custom template use the same Core Step closure and do not create a second product enumeration.
3. The mapper distinguishes between absent and present-but-invalid. A minimal implementation that throws an identifiable
   `workflow_step_gate_statuses_invalid` Error; not passing integer gate, filtering unknown elements, or using empty array
   Cover up the damage. The caller must not continue to treat it as gateless orchestration after capturing; legal data reading will not change.
4. This item does not change the post-gate triggering time: currently it is only pressed when the ending is successful. `succeeded` Select; keep waiting-only
   The list is not equivalent to implementing "trigger post approval while waiting for input". Does not relax PATCH arbitrary status, nor replace Host
   Atomic coordination of yield / answer .
5. Do not change pre gate, autoStart or their confirmation strategy (B-013); do not expand lease (B-011), do not add tables, do not modify
   historical data. Bad records remain explicitly faulty, with no automatic guesswork repair.

## Test-only freeze

`packages/daemon/test/workflow-status-gate-contract.test.mjs`：

- Standalone, explicit repo-local SQLite path; does not read the real HOME, credentials, or model. Only use local fixtures
  runner, no real network requests or real App/Daemon services.
- Complete runtime closed set and GET query positive/negative examples; Step after real Core request + Host yield is waiting,
  Then create parent waiting through legal workflow state migration, and use the real GET collection handler.
  This example does not claim that Host yield automatically aggregates parent workflow state.
- graph / custom template legal waiting, complete legal array, absent, empty; illegal unknown / mixed /
  null / scalar are always rejected by parser and cannot enter compile.
- real parse → compile → SQLite reopen preserve qualification; run real `executeRunRequest` life cycle,
  The fixture runner actually reads the isolated file and issues the read event, and the Host generates succeeded Run, and then the real
  `finalizeOrchestratedWorkflowStepRun` Testing waiting-only / empty does not produce post approval,
  absent / succeeded-only still produces the original post approval.
- Test owned raw SQLite fault injection only for malformed persisted lists. Inject after the real final state, get and
  The finalizer must explicitly error, no new additions will be made to Approval/Status/Artifacts/Ledger, and it will still be rejected after reopening; the daily DB will not be modified.

Root has confirmed that the first RED is the target behavior rather than setup, then implements the product and executes fresh build / GREEN / adjacent regression,
And complete the non-implemented review. Original RED retained, tested and designed not Office approved.

## Implementation scope and pending items

The expected product boundaries only involve Core runtime arrays, Core gate mapper and Daemon graph parser. Query/custom
template already relies on shared enumerations; selector's absent / [] semantics do not need to be overridden. Do not contribute to large orchestrator files
Add new process. The existing large types/mapper module size is an existing risk and cannot be expanded or reconstructed through this project.

No new user decisions. Bad record recovery UI / automatic migration does not belong here; must keep errors observable, cannot be silent in order to be "available"
Expand status range. Completion of B-008 does not equal completion of B-011 / B-013, full content review, or packaged GUI acceptance.

Independent review boundary: Store get/list and finalizer will explicitly throw an error and stop subsequent arrangement if they encounter bad restrictions; some existing detached
The starter will consume the reject of the final callback, and there is no guarantee that all background paths will notify the UI of the error.
This is not a gateless continuation, but background diagnostics/notifications must still be tracked in the overall plan and cannot be claimed to be covered by this GREEN.
