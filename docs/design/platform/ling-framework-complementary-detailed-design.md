# Ling framework enhances detailed design

Status: F1/F2 merged in PR #653 (`47afcc47`); F3-A/F4-01, F3-B read-only admission evidence, F3-02 review-only trial preflight, and the Host readiness review gate entered main at `edb820f0` (PR #690), with `main@5dc138493` including the later CI merge; F5 A17 contract preflight, Host observation and read-only admission planning are on the integration baseline; ordinary-graph node rerun submission is implemented with source delivery tracked in PR #714; real F3-B trial remains blocked and installed/live acceptance remains separate
Owner: Ling framework maintainers; evaluation and SDK implementation owners
Last verified: 2026-11-17
Document type: reference / technical design
Canonical replacement: none; does not replace existing evaluation, runtime, or API contracts
Code and test anchors: section 12 and the implementation record; live evidence is read-only, Host readiness is review-only, and no real task or GUI acceptance is claimed

See [Overall Design](ling-framework-complementary-design.md) for the upper boundary, and see [Implementation Plan](plans/ling-framework-complementary-implementation-plan.md) for the execution sequence.

## 1. Contract level

This article distinguishes between the following contracts:

- **Existing Contract**: Functions, fields and behaviors that already exist in the verification baseline.
- **Private formats implemented**: F1 task/suite, offline observation and reporting, F2 consumer report, F3-A fixture execution evidence and F4-01 read-only diagnostic report, only used in this toolchain.
- **Read-only access contract has been implemented**: F3-B's Daemon `FrameworkAssuranceEvidenceResponse`, API client reading and framework-assurance association adaptation; it provides access evidence and does not grant real execution permission.
- **It is still planned to add an access contract**: F3-B's real Provider/evaluation complete closed loop and F5's advanced profile have not yet been fully operationally accepted.
- **Contract front-end implemented**: F5-01's `node-rerun` pure parsing and A17 fail-closed evaluation only verify the intent and Host observation, do not create an execution identity, and do not authorize execution.
- **Read-only observation access has been implemented**: F5-02's Daemon Host observer reconstructs the source Run/WorkUnit/Attempt, Workflow/DAG, artifact, dependency closure, stop/lease/fence/effect and current policy facts within a single SQLite read snapshot; the F5-01 pure evaluator is called only when the facts are complete and the source summary is consistent. The observer itself does not write to the Store, does not create execution objects, and does not grant execution permissions.
- **Host admission plan wiring has been implemented**: The Daemon endpoint of F5-03 only accepts strict intent, and reuses the observation results of F5-02 to generate deterministic `NodeRerunHostAdmissionPlanV1`; the plan binds the source snapshot, current policy and idempotent keys to describe the future WorkUnit/Run/Attempt/fence and fresh approval of the Host mint. These objects are not created and the Provider is not triggered.

All new formats use `schemaVersion: 1`. F1, F3-A, and F4-01 reject unknown schemas, unknown fields, and illegal enumerations by explicit parsers; F3-B's Host response and live consumer also follow the same principle. The F3-A/F4-01 format is a private report of this tool chain, and the read-only response of F3-B is an explicit contracts DTO.

The first batch does not add a new persistence table, does not change the Run/Attempt state machine, and does not insert task metadata into existing rule cases.

## 2. Directory and commands

```text
scripts/framework-assurance/
  index.mjs                # CLI arguments and mode routing
  manifest.mjs             # New task format, path, and summary validation
  preflight.mjs            # Offline preflight and calibration orchestration
  grader.mjs               # Loads two existing Core pure-function modules
  evidence.mjs             # Offline observation format
  execution-evidence.mjs   # F3-A fixture and F3-B live-evidence adaptation
  diagnostics.mjs          # F4-01 read-only diagnostic pagination report
  trial-preflight.mjs      # F3-02 trial manifest and external-resource admission preflight
  host-readiness.mjs       # F3-B Host evidence five-domain review gate
  report.mjs               # JSON/Markdown report and comparability checks
  output.mjs               # External-directory validation and no-overwrite atomic publication
  sdk-consumer.mjs         # Producer artifact audit and out-of-repository consumption
  *.test.mjs               # Boundary and regression tests for the corresponding modules
fixtures/framework-assurance/
  suites/                  # Frozen task index
  cases/                   # Task metadata and independent rule cases
  controls/                # Synthetic inputs that are known-correct, known-wrong, or incomplete
  sdk-consumer/            # Out-of-repository consumer template; not a workspace package
  execution-evidence/      # F3-A Run/WorkUnit/Attempt fixture
  trials/                  # F3-02 review-only trial manifest
  execution-evidence/host-ready-shape.json # Synthetic Host-readiness shape
```

The F1/F2 paths have been implemented, and F2 calls the independent consumer module through the unified CLI entrance. There are no new Core public exports or duplicate graders for scripting convenience. Output is written to a new temporary root by default, explicit `--output` must be implemented outside of checkout, and the lexical path is checked against the true location of the most recent existing ancestor before creating the directory, rejecting `.git`, `.ling-stack`, `node_modules` and directories that fall into the above locations after symlink resolution. No real logs, user databases, tarballs, or model outputs are submitted.

| Subcommands | Input/Output | What is allowed | What is prohibited |
| --- | --- | --- | --- |
| `preflight` | suite path/preflight JSON | Parsing, summarization, path, reference and tool chain declaration check | Dispatch Run, execute task command, create Store |
| `calibrate` | Prechecked suite/calibrated JSON | Synthesize positive and negative control through existing deterministic grader test | Execute candidate code, call Provider |
| `report` | Verified observation files / JSON and Markdown | Verification of sources, summary, comparison and desensitization | Automatic replacement of failed tasks and guessing of missing costs |
| `trial-preflight` | trial manifest, external resource root/JSON and Markdown | Freeze T01 input, budget, stop rules, security profile, check directory, port and resource margin | Dispatch Run, create Store, start Provider, model, daemon or grant execution permission |
| `host-readiness` | Captured Host evidence JSON / JSON and Markdown | Verify lifecycle, completion, budget, isolation, admission five domains and cross-domain lineage, output review gate | recovery, cancel, dispatch Run, create Store, start Provider, model, daemon or grant execution permission |
| `sdk-consumer` | Current producer input/consumption report | Serial construction in the implementation workspace, packaging in the isolated temporary directory, installing local packages, running fixed tests | Root directory installation, source code fallback, starting the real daemon |

The CLI entry is `node scripts/framework-assurance/index.mjs <command>`. `preflight/calibrate` accepts `--suite` (relative to fixture root); `trial-preflight` accepts `--trial` (relative to fixture root) and absolute outside of checkout `--resource-root`; `report` must be specified `--input`, you can add `--compare` and the unique variable `--variable model|executionStrategy`; `host-readiness` must specify the captured `--input`; each command can use `--output`. The root scripts are `assurance:offline`, `assurance:sdk`, `test:assurance`. F3 must not add `run-shell` or implicit payment mode to bypass the Host here.

Exit code: `0` means the command was successful, `1` means calibration or consumption acceptance failed, `2` means the input, environment or preconditions are not met. `report` Successfully generating a report containing failed or incomparable samples still returns `0`; successful report generation is separate from the success of the tested object. The offline process test blocks the network, task sub-process and SQLite loading, and only allows reading `git cat-file blob` of the source code.

When the SDK does not preset TypeScript, it returns `toolchain_missing` / `blocked` / exit `2` and does not enter the build; the lock file check and the tool's own temporary directory cleanup results are still recorded. This is an environment blocking, not an acceptance failure of the SDK.

## 3. Fixed tasks and Artifacts

### 3.1 Reference and identity

Implemented `ArtifactRefV1`:

| Field | Type / Requirement |
| --- | --- |
| `path` | File path relative to trusted fixture root; rejects absolute paths, out-of-bounds, link escapes, and network URLs |
| `sha256` | File raw bytes SHA-256, 64-bit lowercase hexadecimal |
| `mediaType` | Explicit JSON, text, or patch type; not an autoexecutable directive |

Implemented `TaskSuiteV1`:

| Field | Type / Requirement |
| --- | --- |
| `schemaVersion` | Fixed `1` |
| `suiteId` / `suiteVersion` | Non-empty stable identifier / explicit version; changing tasks or rules must upgrade the version |
| `description` | The purpose of the task set, not as a decision rule |
| `tasks` | 1 to 100 `{ taskId, taskVersion, task }`; `task` is the artifact reference of metadata; the identity is not repeated |

Implemented `TaskSpecV1`:

| Fields | Requirements |
| --- | --- |
| `schemaVersion` / `taskId` / `taskVersion` | Fixed schema; exactly the same as suite reference |
| `category` | `analysis_readonly`, `single_module_fix`, `two_module_change` Three first-round task categories; not execution permission classification |
| `source` | `{ repository: "ling-stack", commit, lockSha256, files }`; Full local commit SHA, frozen origin lock summary and 1 to 20 file references, no arbitrary URL clones |
| `provenance` | `{ kind, description, anchors, injection }`; `source_analysis / real_regression / fault_injection`. The injection must have a patch reference, and the rest are null; read-only source code analysis is not falsely called historical regression |
| `prompt` | Fixed artifact reference for task description, not temporarily spliced from current session |
| `validationProfile` | Verified profile ID, version and summary reviewed by maintainer; parsed by trusted running configuration, configurations with the same name in candidate code are not accepted |
| `ruleCase` | Standalone existing `DeterministicRunEvaluationCaseV1` JSON reference |
| `expected` | Trusted expected JSON artifact reference; strictly separate from candidate output |
| `controls` | Three control samples of correct, incorrect and missing evidence; declare expected judgment, do not use paid model |
| `environment` | `{ node, pnpm, typescript, platform }` Statement; calibration also records the actual Node/OS/architecture and does not treat statements as actual execution verification |
| `capabilityRequirements` | The required ability to perform is determined by the Host; not the authorization itself |
| `requiredEvidence` | Type of evidence such as test/difference/execution identity that must appear |
| `limits` | Time, concurrency, request and amount boundaries; clear currency, clear handling of unknown fees |

First release parsing limit: 1 MiB per file, JSON depth 64, maximum number of tasks 100; only portable ASCII relative paths allowed. This is the protection value of the offline tool, not the upper limit of the existing runtime capability; if the limit is exceeded, an error will be reported directly and no silent truncation will be performed. `limits` is currently frozen metadata and is not authorized for execution; the first suite request/amount limit is zero, and F3 only realizes the real execution budget.

`source.commit`, `sourceCommit` and `limits.currency` in observations must be strings; even if the single-element array can be implicitly converted to a legal SHA or currency text, it must be rejected with `invalid_manifest` and cannot be brought into identity comparison or expense reporting.

### 3.2 Rule case and summary cannot be mixed

The top level of the existing rule case is in closed form:

```text
schemaVersion: 1
kind: deterministic_json_rule
graderId, graderVersion, failureSeverity
assertions
```

Existing assertions support `deep_equal`, `contains`, `exists`, `number_range`, numbers 1 to 100. The behavior of `contains` on arrays is not unordered set inclusion, and rules must be calibrated to the current implementation when writing them. You cannot add `taskId`, `sourceRunId` or custom execution code to the rule JSON; this information is placed in separate metadata / evidence.

| Summary | Input | Purpose |
| --- | --- | --- |
| Artifact byte summary | Actual archived file bytes | Verify that the file has not been replaced, including space changes |
| Existing `digestRunEvaluationValue` | canonical JSON values, recursive key sorting | Value-level idempotence and evaluation identity; JSON format changes do not change the results |
| Source code snapshot summary | The actual source code and necessary untracked inputs involved in the build | Demonstrate which inputs were used, not just HEAD |
| build/tarball summary | actual dist or archive bytes | proof of which artifact was verified |

These summaries are named and saved separately. A value digest must not be entered into the artifact byte digest field. The JSON constraints of the rule grader follow the original implementation, including limited numbers, ordinary JSON values, no loops, and a maximum depth of 64.

### 3.3 First round of fixed tasks

| Tasks | Frozen Source and Control | Unfinished Real Execution Verification |
| --- | --- | --- |
| T01 Read-only positioning | `evaluation-rule-grader.ts`'s contains array prefix semantics; error control treats it as an unordered collection | Normal Run's read-only positioning answer and trusted location verification |
| T02 single module repair | `evaluation-json.ts` Explicit injection and deletion of `.sort()`; correct/wrong/lack of evidence JSON | Code behavior after injection failed, real repair passed, error repair failed |
| T03 two module modifications | Explicitly inject diagnostics schema into 2, api-client loses cwd; both negative examples of one-sided repair fail grader | Verification and complete repair of both sides' real type/behavior in isolation environment |

The three tasks were initially frozen to `d7227c83af77daf237e85845961cb54511d681f8`, the historical v3 calibration suite was frozen to the consolidated mainline `9f0b72d028f1ca6a966f997125374ffc19ea6a54`; the current v4 suite was refrozen with the latest mainline `8435a43e5ca610f2d0026c9e8b3947e5d25b3ab0`. Locks, sources, prompts, profiles, rules and controls all have byte digests. Both patches only execute `git apply --check` and do not apply it. What F1 delivers is a runnable **calibration task set**, not an accepted real repair benchmark. profile is `offline_control_only`, and checks are controlled instructions rather than arbitrary executable commands. Code acceptance for true baseline failures/fix successes is reserved for F3.

During the review, in order to pass the blank check of the complete commit scope, the T03 patch deleted an unnecessary blank context line; the injection changes of schema and cwd remained unchanged, and T03 and suite were incremented to `2`. Then the mainline lock update was integrated, and the old lock summary was correctly rejected in the real preflight; historical v3 froze the three-task source code baseline and the lock summary together, and the current v4 again follows the latest mainline lock update, T01/T02 `taskVersion` is `3`, T03 is `4`, `suiteVersion` is `4`, the default index is `suites/framework-v4.json`. The v4 suite byte digest is `cd22fb7efda7585107a39b4bda195bcaf058be1a37e6e9416afd1da9bc8fab04`. Source code files, injection content, schema, rules and profiles remain unchanged; historical reports and v3 packages will not be rewritten, nor will they be used as evidence of v4 acceptance.

The latest mainline only changes the dependency lock again: `pnpm-lock.yaml` of `main@c156901c6c0bb97570ba56f39ec0f731872f56d9` has a summary of `49c509936672cbe4ce9118a4bf3907c4b32eea1babfc6dd74dec295c526f4d10`, and the four source code pins are consistent with v4. Keep v4 by version rules, and generate the current default v5: T01/T02/T03 task version is `4/4/5`, `suiteVersion` is `5`, default index is `suites/framework-v5.json`, and suite byte digest is `69129d529f41cdad17e9da1a706c4a1f7d3f00b7c4d8b59d11268faaf329a303`. This update only rebinds the freeze source and does not change mission rules, control inputs, or F1's zero model bounds.

`source.lockSha256` still strictly verifies the lock file in the frozen commit to ensure that the source of the fixture and the tool chain input are reproducible. Candidate checkout can submit new `pnpm-lock.yaml`; offline calibration does not execute candidate dependencies, and candidate locks are verified by dependency-policy and SDK consumer respectively, so dependency updates are not falsely reported as frozen artifact damage. The task source code file still requires that the candidate checkout is consistent with the freeze summary.
The current branch adds a new CLI workspace dependency on `@ling-stack/contracts`, and the lock file summary changes to `0d4fa92e297e8820140bb7c23d1b689d6d75038e74b858ac9c2851584909b0af`. Keep v5 by the same rules, and generate default v6: T01/T02/T03 task version is `5/5/6`, freeze source is current mainline `4f2474d29b814a50ab44b56baabbb9f33f1e7d4b`, default index is `suites/framework-v6.json`, suite byte digest is `9a59dc5089b7503360d445ca3b940a759ddede825e2c348878ce77e568939818`, task rules, control inputs, and zero model bounds for F1 are unchanged.

## 4. F1 offline process

```text
Read suite -> validate schema/limits -> verify metadata byte digests
  -> verify task identity and references -> verify rules and control samples
  -> existing grader runs synthetic positive/negative calibration -> write observation file -> generate report
```

1. The trusted fixture root is determined by the tool startup parameters; path normalization, `lstat` / `realpath` and root directory inclusion relationships are checked item by item to prevent `..`, prefix similar directories, symbolic links and platform separator bypasses.
2. The file is only read once, and the same bytes for verification are handed over to the parser and summary calculation; when needed later, the immutable copy is temporarily stored, and the variable original file is not read again after the summary.
3. `preflight` does not execute any commands declared in the manifest, nor does it load the JS module specified by the suite. Dependency checking reads declarations and does not trigger installation.
4. `calibrate` uses the existing Core grader that matches this source code and does not rewrite the assertion engine. Correct controls must pass, incorrect controls must fail, and lack of evidence must reject or be unevaluable.
5. A "Pass" for the control sample means that the rule calibration is as expected and does not mean that the real tasks of T01/T02/T03 have been completed.
6. The output is first written to the temporary file owned by this tool, and is published atomically after verification; it must not overwrite the result files of different digests. Repeating the same input reuses the results without increasing the number of independent trials.

Tests must demonstrate zero Provider calls, zero normal run dispatches, and zero user Store initialization. Prioritize verification of module dependencies and replaceable side effects boundaries, and do not rely on "no configuration credentials so it may not be called".

Currently Node's native TypeScript support and narrow `registerHooks` are used to load `evaluation-rule-grader.ts` and `evaluation-json.ts`; only the former's `./evaluation-json.js` points to the latter, without loading the Core barrel/database, nor relying on old dists of unknown origin. First verify all tasks and source code pins, then obtain the grader bytes with bounded and rejected link reading, compare with `git cat-file blob HEAD:<path>` before importing; after importing, check the summary again and log out the hook. A dirty grader or link-rejected test confirms that its code is not executed. This is a trusted tool source code verification, not a sandbox for running untrusted candidate code. This implementation replaces the original assumption that "the complete Core must be built first"; the actual acceptance tool chain is shown in the implementation record, and it is not proven that other Node versions have passed.

## 5. F3 normal run evidence access

### 5.1 Separation of normal execution and evaluation

```text
Existing normal task entry -> Host authorization and normal Run/Attempt -> execution ends/stop confirmed
    -> freeze source execution association and input/output -> trusted verification executor
    -> seal baseline / candidate JSON with provenance
    -> existing enqueue + evaluation worker -> existing decision and rationale artifact
    -> new report adapter
```

The existing evaluation worker is responsible for determining the archived input and is not responsible for replacing normal Provider execution. The existing `RunEvaluationTaskV1` and model grader pilots are not universal source code task execution entries.

### 5.2 F3-A fixture `TaskExecutionEvidenceV1`

| field group | must contain |
| --- | --- |
| Task identity | suite/task identity, byte summary of each artifact, rules and verification profile version |
| Source execution identity | workspace identification, WorkUnit, source Run, source Attempt, execution generation and necessary lineage references |
| Input snapshot | Actual source code, dependency locks, task description and tool chain summary; necessary map version/isolation plan version |
| Output snapshot | Summary of actual candidate artifacts, differences, and build artifacts; cannot only be model messages |
| Verify identity | Trusted verifier version, actual execution profile, isolation environment identifier, summary of verification set allowed for execution |
| Verification results | Each inspection status, exit reason, necessary product references and missing evidence items |
| Execution observation | Normal completion/failure/cancellation/timeout/unknown; whether to confirm the stop, whether there are unknown side effects |
| Resource Observation | Known calls and usage, unknown items, sources, currencies, distinguish tasks and graders respectively |
| Evidence type | `synthetic_control`, `fixture_replay`, `live_execution`, cannot impersonate each other |

This batch converges these fields into the fixture format of `scripts/framework-assurance/execution-evidence.mjs`, with independent `trusted-binding` as the trusted side input. The current increment adds Daemon's read-only Host projection and API client association adaptation; it still does not perform Store initialization, recovery, Run dispatch, or evaluation scoring, nor does it derive trusted bindings from candidate evidence. Real provider, evaluation archiving and full pilot acceptance are still left to the F3-B follow-up phase. If the necessary correlation cannot be obtained through the existing public internal interface, other module private SQLite tables are not directly accessed.

### 5.3 Trusted Verification Boundary

- Test profiles are fixed by trusted code argv, cwd, timeout and environment whitelist; cannot be executed directly from the script name produced by the model.
- Candidate fixes can change the test file, but the final referee test comes from a frozen trusted snapshot; the "full green" generated by the candidate's own deletion of assertions is not accepted.
- Importing candidate modules and running candidate tests itself is the execution of untrusted code. Only isolated executors whose corresponding capabilities have been accepted are allowed to be used, and `shell: true` is prohibited from splicing candidate input or running it directly in the original workspace.
- The validator only accepts verifiable exit and test evidence. Model output `testsPassed: true`, self-reported costs, and forged logs do not constitute the basis for authorization or success.
- Record `blocked` / `not_assessed` when execution ability, isolation or necessary evidence is missing; rules cannot be lowered to obtain a pass.

### 5.4 Associations, idempotence and failure

| Situation | Required Action |
| --- | --- |
| source Run does not belong to the same WorkUnit / allow lineage | Deny association, do not read its artifacts |
| Brother Run, old Attempt or old generation evidence | cannot be used as evidence of the current execution |
| Snapshot changes during reading | Discard the current adaptation output, report input changes, and do not archive the "hybrid snapshot" |
| Evaluation Repeat Request | Reuse the existing frozen input idempotent semantics; report that tasks will no longer be dispatched |
| Worker loses claim/shutdown | Use existing persistent recovery and claim processing, do not complete records privately |
| Artifact missing, byte inconsistency or JSON corruption | Mark as evidence failure, retain the reason, do not consider empty objects as legal candidates |
| The original execution was canceled but the stop was not confirmed | Mark unknown side effects and block subsequent retries with side effects |
| Report generation failed | Only rereading of archived results is allowed; re-running of normal tasks is prohibited |

Reserved when mapping source task status, evaluation status, and objective results respectively. The `completed` of the existing evaluation only indicates that the judgment process is over, and does not automatically mean that the verdict is successful.

### 5.5 F3-B access evidence pre-implementation

The current implementation limits access to real Host evidence to read-only observation boundaries:

- The daemon provides `GET /runs/:id/assurance-evidence`. Routing can only parse the initialized workspace store; the cold workspace returns unavailable, does not create a store, does not trigger recovery, and does not redispatch Run.
- The response is fixed to `FrameworkAssuranceEvidenceResponse`, including Run/WorkUnit/Attempt/fence lineage, three groups of snapshot digest, archived artifact digest, Attempt history and stop status, delegation completion, budget reservation/charge, and isolated workflow's safety plan, execution binding, integration round, effect/receipt, branch result, candidate, approval and apply projections.
- `admission` is the fail-closed result recalculated by the Host projection. Run, WorkUnit, and current Attempt must be at `succeeded` / `failed` / `cancelled`, and the claim of the current Attempt must be `terminal_retained`; `lost` is always projected as `expired`. When `pi_host_isolated_files_v1`, Tool Broker `enforce`, current fence binding, full round or confirmation stop are missing, delegation completion is not met, or the budget is pending/unknown/over/missing/invalid, only the blocker is recorded and no execution authorization is generated; the original completion issue and budget blocker are retained at the same time. Without the delegation step, the root Run's frozen budget and Provider charge still enter the budget projection; `not_applicable` only if all root/subledger facts and read issues do not exist.
  A terminal binding can retain the `stale` status after its writer lease is released. Admission can verify the retained binding when it matches the observed terminal Attempt fence and the round has a confirmed apply receipt.
  When delegation accounting is enabled and the Host has configured a root budget, an isolated-files Run reserves each Provider invocation before dispatch and settles reported usage against its original Attempt. The budget authority is scoped to the isolated worktree. File effects use the Host isolation binding and its approval policy.
- `collectLiveExecutionEvidence()` reads the response through `LingDaemonClient`, associates it with the frozen task identity, source commit and input digest, and outputs `live_execution` / `not_assessed`. The offline CLI still rejects live evidence by default; only explicit live consumer adaptation paths can read this type.
- The response does not contain task input, claim token, resume handle, sealed artifact body, or evaluation grade. Unknown budgets, unconfirmed effects, snapshot changes, and lineage inconsistencies cannot be upgraded to pass.
- Unknown internal exceptions uniformly return a fixed unavailable message; only publicly defined lineage/evidence errors retain their messages. The client's fingerprint and digest regular checks first check the string type and reject implicit conversions of arrays and values.

This access has validated endpoint, lifetime, budget, isolation, candidate/approval/apply and sensitive field boundaries on temporary SQLite/Git/HTTP fixtures; it is not equivalent to real Provider, production daemon, packaged, cross-platform or full evaluation acceptance.

### 5.5.1 F3-02 trial manifest and resource pre-checking

`trial-preflight` is the offline pre-step of F3-02. It only generates `blocked` or `ready-for-review` reports, both statuses are fixed
`executionAuthorized: false`. `ready-for-review` indicates that input and native resource boundaries are available for manual review, but does not indicate that a real pilot can be launched.

The submitted `fixtures/framework-assurance/trials/t01-review.json` fixes the following content; the preflight also fixes the file's relative path within the submission and its own byte summary in the trusted tool code. Currently, only this T01 manifest is allowed to enter F3-02:

- suite, T01 task identity, source commit, and the original byte digest of suite/task/prompt/rule/baseline/profile/lock; preflight reuses the existing `preflight`, rereads and checks these digests, and cannot replace frozen content with current session input.
- Clear provider/model identification, amount and currency, number of provider requests, input/output tokens, tool loops, subagents, graders, in-transit reservations, and total timeout limit. The budget field is only a pilot input and does not generate deductions or reservations.
- `unknownUsage=stop`, `unknownEffect=stop`, unconfirmed cancellation `block`, over budget `stop`, retry is prohibited after unknown status; security profile is fixed to `pi_host_isolated_files_v1`, Tool Broker `enforce`, no network, no shell, required fence/terminal claim/confirm stop.
- Three independent relative directory roles: `LING_STACK_HOME`, workspace and trial output; the resource root is provided by the absolute path outside the checkout passed in from the command line. The resource root first canonicalizes the real parent path and then checks whether it falls into the checkout; the root, each level directory and leaf directory reject symbolic links, file conflicts, reserved directory names and directory overlaps; existing directories can only be empty.
- daemon/UI Two different loopback ports. The pre-check can briefly bind the port to confirm its occupation and immediately shut down the probe without starting any service; the port can be preempted by other processes, so subsequent executors must still check again before starting.
- `availableParallelism`, free memory, free disk and load-1 are compared to the manifest minimum. Directly blocks when resource root cannot be obtained or measurement fails.

The report only retains the path summary, port status, resource observation, frozen input summary, budget and check code, and does not write the absolute path, prompt, claim token, resume handle or artifact body. `externalProviderCalls`, `ordinaryRunsDispatched`, `userStoresInitialized` and `taskCodeExecuted` are fixed to zero/false. Directories and ports may be changed by external status after preflight, so it is admission evidence preparation, not execution authorization or full A13/A14 acceptance.

### 5.5.2 Host readiness review gate

`host-readiness` is a read-only review gate for the complete Host evidence projection. It does not reread the Store, nor perform recovery, cancellation, retry, or dispatch; the CLI only receives captured JSON, and `collectHostReadiness()` only initiates a read through `getRunAssuranceEvidence(runId, cwd)`.

The parser requires the presence of the following five domains and rejects unknown fields, illegal enumerations, and incomplete public digests:

1. **lifecycle**: current Attempt, generation, old Attempt, final state of all Attempts, local execution drain, effect settle and reusability.
2. **completion**: Root Run, sub-steps, completion status, resulting artifact summary and original issue.
3. **budget**: root budget, reservation, charge, token/cost usage and blocker; aggregate must be consistent with the two usage dimensions, and pending, unknown, over, missing, and invalid remain blocked.
4. **isolation**: `pi_host_isolated_files_v1` safety plan, current execution binding, complete and confirmed integration round, effect/receipt, branch result, candidate, approval and apply summary of `applied`.
5. **admission**: Host recalculated status, profile, independent and valid safety plan, Tool Broker mode and current fence binding.

Cross-domain check requires that every Attempt in the lifecycle has ended (the recovery scenario allows the old Attempt to be `lost`), the current Attempt is consistent with the Attempt/runtime/fence/generation of the execution, and the Run requested by the client must also be consistent with the `execution.runId` of the projection; all roots of completion and budget must point to the same Run; the profile and safety plan of admission The digest and binding states must be consistent with isolation. The evaluation also requires the final state of Run, WorkUnit, and current Attempt. The claim is `terminal_retained`, the effect has been confirmed, the lifecycle has been drained and can be reused, the completion has been met or is clearly `not_applicable`, and the aggregate and token/cost dimensions of the budget must be `within` or consistent. `not_applicable`, isolation profile and binding are valid, Tool Broker is `enforce`. The absence of either fact or the presence of a blocker returns `blocked`.

Only two results, `ready-for-trial-review` and `blocked`, are reported; both fix `executionAuthorized: false` and explicitly do not contain task input, claim token, resume handle, artifact body, or evaluation grade. The `host-ready-shape.json` in the submission is only a composite shape containing an old Attempt loss and the current Attempt success. It is used to verify the fail-closed behavior of parser, lineage, recovery traces, cancellation of unconfirmed and unknown budget, and cannot be accepted as a real Host or a real pilot.

### 5.6 Specifying read-only associations for evaluation

`projectAssuranceEvaluationAssociation()` Check and specify `evaluationId`, complete through getter-only ports
16 Field freeze identity / `evaluationKey`, candidate and optional grade pins. It does not enumerate latest, does not create evaluation,
Nor does it call claim, recovery, or execution entries. `projectInitializedAssuranceEvaluationAssociation()` only passes explicit cwd
`findInitializedStoreForRun()` looks for an open Store and puts all reads in one sync `readSnapshot()`.
Host source is independently generated by `readRunAssuranceEvidence()` of the same Store, including environment, ten execution fields, and three groups
snapshot and full artifact pins; observation clocks do not participate in snapshot comparisons.

Daemon exposes this read-only projection through `POST /runs/:id/assurance-evaluation-association?cwd=...`; the request body contains
The full association request and six Base64-encoded frozen inputs. The route binds the Run ID in the URL to the request,
Only allowed Stores that have been initialized and provided to the SDK via `LingDaemonClient.projectRunAssuranceEvaluationAssociation()`
call. Input decoding, associated reading, and result projection do not create a store, trigger recovery, write to the database, or grant execute permissions.

Freeze mapping to clearly save task identity, observation case, source commit, six original input summaries, and evaluation
identity and candidate role/ID/summary. mapping digest uses `digestRunEvaluationValue()`; mapping itself is associated
Statement, producer is not authenticated. The input raw bytes are provided by an independent preloaded memory bundle, and the suite, task, rule, and
SHA-256 and cross-reference of expected, profile, lock. The fixed definition mapping is as follows, no arbitrary conversions are performed:

| evaluation definition | frozen content | artifact owner |
| --- | --- | --- |
| suite | `JSON.parse(suiteBytes)` | Evaluated by Run or root Run |
| case | `JSON.parse(ruleBytes)` | Evaluated by Run or root Run |
| baseline | `JSON.parse(expectedBytes)` | Evaluated by Run or root Run |
| candidate | The actual sealed payload of the specified candidate | Evaluated only Run |

The original file digest is left blank; the sealed payload digest is `SHA-256(JSON.stringify(payload))`, no sort key;
Evaluation identity and mapping use Core's canonical digest; grade uses `digestRunEvaluationGrade()`.
These digest fields are validated separately and are not interchangeable. Each original input and single artifact is limited to 1 MiB, and the total artifact size is limited to 16 MiB.
Host pins are limited to 100 items, grade pins are limited to 8 items; root is verified along the Run parent chain and loops and missing nodes are rejected.

Candidates must match the complete set of pins read by both evaluation, commit observation, and independent Host, and then check the Store owner, archive body, and
Recalculation summary. Specified grade must match evaluation, grader type/ID/version, recalculation summary, and explicit body pins.
Reread the Host, Run parent chain, evaluation, grades and artifacts before returning; changes or deletions will clear the matched items and grades.
Only fixed diagnostic codes are returned. The existing Core getter may parse a line of archived JSON first, and the above artifact limit is not the memory limit before SQL parsing.

Outputs are fixed `authority: report-only`, `assessment: not_assessed`, `enforcementAuthorized: false`.
`matched` only indicates a run-level correlation match; incomplete, failed, or canceled evaluations retain the true state and return `incomplete`.
Completed pass/fail/abstain/error independent retention for grade. `RunEvaluationV1` and ordinary RunArtifact lack independent
Attempt/fence ownership, so `attemptBinding` is always `unavailable` and is retained
`attempt_artifact_binding_unavailable`, claim origin, and Host binary origin restrictions.

This is an internal projection and composition function and does not extend HTTP, SDK or F4 formats. The caller can hold F4 reports and associated results independently;
The two do not constitute a cross-page, cross-process atomic snapshot. Read matching does not override the Host's completion, budget, isolation, or admission.

## 6. Result format and comparison

### 6.1 Offline observation files have been implemented

The offline CLI still only accepts `synthetic_control` and offline data declared as `fixture_replay`, explicitly rejecting `live_execution`. `fixture_replay` is an input tag, not a trusted host authentication; the pass field filled in by the caller cannot be used to obtain actual execution acceptance. F3-B's live consumer only reads the Host projection and outputs `not_assessed`, without changing the default limit of offline reporting.

| Fields | Contract |
| --- | --- |
| `schemaVersion` / `observationId` / `invocationId` / `caseId` | Fixed version, observation identity, independent calling identity and control identity; repeated export of the same call will not increase the number of samples |
| `taskIdentity` / `inputDigests` | Complete frozen reference, cannot just write the task display name |
| `sourceCommit` / `comparison` | Complete source code commit; actual model/reasoning/executionStrategy/node/platform/arch, offline model and reasoning are both `none` |
| `evidenceKind` | Offline reporting only allows synthetic calibration and fixture replay; the live consumer outputs `live_execution` separately and does not automatically determine success |
| `executionStatus` | Normalized observation status: `not_started / running / completed / failed / cancelled / timed_out / unknown` |
| `assessment` | The newly reported `pass / fail / not_assessed / invalid_evidence`; does not replace the existing database enumeration |
| `stopReason` / `effectStatus` | Preserve stop reason; side effect is `none / confirmed / unknown`, cannot be guessed from text |
| `timings` | Queue, execution, verification and judgment are recorded separately; missing values are null and the reasons are explained |
| `usage` | task / grader two types of lists, each item has request identity, source, known/unknown, quantity or amount and currency |
| `artifacts` | Current `{ role, sha256 }` list; does not contain absolute paths or original content, does not contain evaluation identities that have not yet been connected |
| `limitations` | Missing capabilities, platform restrictions, unverified items, cannot be left blank to cover known issues |

The observation document records the three dimensions of success, failure and lack of evidence; `assessment: pass` must have all the evidence required for a credible referee. Unexecuted/unsupported tasks cannot be mapped to pass.

Currently `inputDigests` is fixed to the raw byte digest of suite/task/rule/expected/profile/lock. The bundle is `{ schemaVersion: 1, kind: "offline_observations", requestedCount, observations }`, with a maximum of 10,000 observations. When the top-level evidence required for calibration is missing, it is `invalid_evidence`, which is not an ordinary failure; successful calibration requires that all nine controls match their respective expectations, rather than all nine controls passing.

### 6.2 Comparability keys and denominators

The comparison keys include task/rule version, source code and verification profile, dependency/tool chain/platform, capability and isolation profile, model/inference parameters and execution strategy. When specifying "Concurrency Strategy" or "Model" as the only trial variable, only that dimension is allowed to differ, other differences are explicitly marked `not_comparable`.

| Indicators | Definitions and Constraints |
| --- | --- |
| Requested | The number of times required to freeze the experimental design, including failures and non-starts; samples cannot be deleted afterwards |
| Assessed | Number of times with complete and credible evidence, pass or fail received |
| Assessed pass rate | `pass / Assessed`, null if the denominator is zero |
| End-to-end success rate | `pass / Requested`, also lists the number of blocked, unsupported, missing evidence and uninitiated numbers |
| Timing | Only compare similar stages; record the number of samples, and the cross-host timestamp difference cannot be directly used as the duration |
| Cost | Currency columns known subtotal and unknown count; when unknown items exist, they must not be marked as total cost |

Duplicate exports of the same invocation, task identity and case are deduplicated according to the structure value; the same identity but conflicting content must be rejected. Usage is deduplicated based on invocation/request identity, and conflict settlement is rejected. The comparison is grouped by task/case, requiring that the number of independent calls in the two groups is equal, that the environment of each group is homogeneous, and that there are no unobserved calls; repeated exports cannot fill in missing samples. Timing median takes the average of the middle two values when there are even samples, and p95 only has a value for at least 20 samples. Three tasks or one pilot is not sufficient to demonstrate overall performance improvements, offline controls must not be counted toward true task success rates, and the number of reported live task requests/passes is always zero.

JSON is the primary format for machine reading, and Markdown is generated from the same validated object and cannot calculate metrics independently. Public output does not contain absolute user paths, original prompts, private logs, credentials, claim tokens, or resume handles; sensitive original evidence remains in the original isolated storage.

### 6.3 Payment and retry constraints

By default, offline mode does not generate model fees. A real pilot must have clarity on overall amount, currency, request/tool cycle/subtasks/time caps, maximum in-transit concurrency, and worst-case budget reservation for unsettled requests before launch. The general ledger includes all subagents, tool loops, and post-graders, and cannot only count root runs.

Read-only budget projection determines applicability based on existing ledger facts: when there is no subagent, the frozen budget and Provider charge of the root run must still be projected; reserved, unknown usage, overlimit and missing budgets retain their corresponding status respectively. Returns `not_applicable` only if neither subtask, root budget, root charge, nor read issue exists. This projection does not retrofit grader fees or the full pilot ledger.

Distribution will be stopped when the usage is unknown, the amount exceeds the limit, the shutdown cannot be confirmed, or the permissions change, and the request and its stop status will be made clear. Do not automatically change paid models and do not secretly retry. The existing 1 to 3 request limit for the manual model-grader pilot only applies to itself and does not apply to the entire code task budget.

## 7. F2 SDK independent consumer

### 7.1 Producer and archive audit

Verify that the versions of the three packages in the baseline are all `0.0.0`, and they are all ESM root exports; contracts also have public continuity JSON fixtures. contracts depend on localization, and api-client depends on contracts. So prepare at least four real tarballs and recompute the complete dependency closures according to the implementation baseline.

1. Re-build the four-pack dependency closure serially in the independent implementation workspace each time, ensuring that dist comes from this checked input; there is no entry to skip the build or reuse the external build report. Record the source code and lock summary before and after construction; HEAD consistency itself cannot prove that dist is fresh.
2. Run the real `pnpm pack` in each producer package and do not assemble "same-looking" archives by yourself.
3. Audit manifests, exports, declarations, JS, public JSON and dependencies in actual archives. Reject residual `workspace:`, `link:`, source code directory dependencies, out-of-bounds archive entries or illegal links.
4. When files are missing, repair the producer configuration and then rebuild and package it; it is prohibited to copy dist, source code or rewrite the manifest in the consumer to cover up defects.

The first real consumption was after the four-package was built, and the audit report `export_file_missing` was archived in localization: `dist/index.d.ts` was missing from the public export. A minimum `files` allowlist has been added to four packages, all containing `dist`, and contracts also include public continuity JSON; no changes to API semantics, dependencies, or locks. Finally, the reconstruction, real `pnpm pack`, archive audit and offline installation outside the repository passed. The four tarballs and dists correspond to the bytes after installation. The failure and passing reports are kept outside the repository.

### 7.2 Outside the repository installation and tool chain

- Use `fs.mkdtemp(os.tmpdir())` to create a consumer that is not under any workspace root and only copies the controlled template and real tarball.
- Four local tarballs are provided in the same installation, using isolation cache and `npm install --offline --ignore-scripts --package-lock=false --no-audit --no-fund`. When other dependencies are missing, the environment block is explicitly reported and does not quietly connect to the Internet to obtain the "latest".
- The fixed compiler and necessary type dependencies are preset in the independent tool directory, and the actual version and summary are recorded; it cannot rely on the root workspace tsconfig, root `node_modules` or automatic network download. The tools directory is not a Ling package parsing fallback.
- Clear `NODE_PATH` and other tainted variables; prohibit TS `paths` pointing to the workspace, upward `extends`, absolute source import and private `daemon/core/src` import.
- Proved by `lstat`, `realpath`, `import.meta.resolve` and TS resolution records that the Ling package comes from consumer's `node_modules` without workspace symlink.
- TS uses `strict`, `noEmit`, `skipLibCheck: false` to explicitly declare Fetch/DOM and Node type environments.
- Compare the root lock file summary before and after running; cleaning only deletes the temporary directory created by this tool and verified its ownership, and does not scan and clean other workspaces or user caches.
- Only the CLI entry can be executed to install the `SIGINT` / `SIGTERM` monitor and propagate cancellation to this consumer; module import does not install global monitors. After cancellation, subsequent commands will not be started. Under POSIX, the current own process group will be terminated and wait for `close`, then check the lock, clean up the own directory and save the `failed` / `command_cancelled` report. The entrance removes the listener and exits with `130` / `143` respectively. The report retains only allowed signal names and does not copy any cancellation reasons; Windows descendant process cleanup is not included in this round of acceptance statements.

In the final actual consumption, the runtime check parses four packages installed outside the repository; the two types of profiles each record 317 parsed files, both of which are limited to the consumer or isolated compiler directory. Temporary consumers are deleted after verification of ownership, and desensitized logs, tarballs, and reports are retained in the external output directory. `--offline`, `--ignore-scripts` and fixed argv are behavioral constraints for trusted tools and do not pretend to be OS-level network isolation or untrusted code sandboxing.

### 7.3 Consumption Acceptance Matrix

| Test Group | Positive Examples | Negative Examples / Boundary |
| --- | --- | --- |
| Public import | Three-pack root bare import; public JSON subpath for contracts | Unexported `src/*`, `dist/*` deep import must fail |
| Declaration of consumption | ESM NodeNext; Bundler type parsing into another format | Missing `RunnerExtensionMetadata.resumeCapabilities` and other required fields must have type failure |
| Manifest | Provide legal values according to the current contracts of extension and plugin package | Wrong interface version, illegal package version, duplicate contribution, secret value, and out-of-bounds path are rejected according to the corresponding validator |
| Registry | Correct kind registration, get/list/listByKind | wrong kind, duplicate ID across kind; verify list freeze, do not claim record deep freeze |
| JSON endpoint | URL/cwd/body, HTTP message/code, fetch cause | AbortError does not wrap, no implicit retries; malformed JSON and HTTP errors are separated |
| Stream endpoint | Original Response/chunk, header of the corresponding entry, afterSeq, applicable signal | Record HTTP error differences in separate entries; unified decoder/reconnect without fiction |
| Security boundary | Computer Use token is only sent to the route it belongs to | The token does not enter the URL and is not sent to irrelevant endpoints; metadata does not grant execution rights |
| Product integrity | Each exit and all declared dependencies can be resolved | Archive summary changes, missing dependencies, source code fallback will cause the whole grid to fail |

The version verification of extension manifest and plugin-package manifest are not the same set of rules, and the latter's strict inspection cannot be applied to the former. The existing `assertSemverCompatible` is also not a full SemVer or Host version negotiation protocol.

The JSON error semantics of `LingDaemonTransport` cannot be extrapolated to another set of `ExecutionEngineManagementClient` request implementations. `streamConversation` returns the original Response, currently `response.ok` is not checked; the channel flow entry has HTTP check but does not unify the structured code. Test to retain differences; if you want to unify the behavior, make additional API contract changes and caller regressions.

### 7.4 Support Matrix and Version Axis

Each grid records OS/architecture, Node, npm/pnpm, actual TS, module/parse mode, four-pack version and tarball SHA, fixture version and results. The following local retest environments are macOS arm64, Node `22.22.1`, npm `11.12.0`, pnpm `10.0.0`, TypeScript `7.0.2`; type dependencies are `@types/node 26.6.5` and `undici-types 8.9.0`, native compiler for `@typescript/typescript-darwin-arm64 7.0.2`. Previous Node `24.22.1` / npm `11.12.1` results were retained as historical local records; newly added hosting candidate results were recorded separately and did not overwrite the source of previous reports.

| Test cells run | Results of this round | Evidence boundaries |
| --- | --- | --- |
| ESM runtime | 19/19 group check passed | Real four-pack, fixed mock transport; not an actual daemon or Runner |
| ESM NodeNext types | strict positive examples, missing `resumeCapabilities` negative examples and parsing audit passed | `noEmit: true`, `skipLibCheck: false`; 317 parsed files |
| Bundler types | strict positive examples, negative examples of the same required fields, and parsing audit passed | 317 parsed files; not browser running acceptance |

After review and fixes, 64/64 tests of the new tool passed, including 47 F1/CLI and 17 SDK boundary tests; together with 125 related CI/history scan contracts, a total of 189/189 was passed, with no skips or cancellations. Added interrupt regression coverage for `SIGINT` / `SIGTERM` for pre-cancellation and real CLI, validating descendant process stopping, own directory cleanup, locks unchanged, failure reporting and non-successful exits on macOS arm64. The real SDK consumer has also been rerun after the repair. There are 123/8/130 tests of the three packages of typecheck and contracts/plugin-sdk/api-client that have local passing records; product, fixture and report summaries can be found in the implementation records, and package declarations are not directly regarded as passing evidence.

The `framework-assurance` CI lane of this branch uses Ubuntu, Node `22.22.1` and the complete Git history, performs offline regression/calibration and independent reconstruction of the real SDK consumer, and does not reuse `ci-dist`. It is a required input for `quality` in the complete non-documentation format; failed, canceled, missing, or accidentally skipped are rejected.

2026-11-03 Verified [Linux job](https://github.com/ling-stack-org/ling-stack/actions/runs/41477220526/job/125386311185) for candidate `0a4f5327073058f45d14b5c21940a1811d9fb6b1` was successful, tool regression 64/64, v3 calibration 9/9 met expectations. Its standalone SDK reports document Linux x64, Node `22.22.1`, npm `10.9.4`, pnpm `10.0.0`, TypeScript `7.0.2` and native `@typescript/typescript-linux-x64 7.0.2`: four-pack rebuild, real packaging and off-site offline installation passed, ESM On 19/19, NodeNext/Bundler's strict positive examples, required field negative examples, and 317 file parsing audits passed. The summaries before and after the input of 251 producers are consistent; see [Implementation Record](plans/ling-framework-complementary-implementation-plan.md#9-delivery-records-and-completion-determination) for the report and input summary. This is a new real Linux consumption grid, not a copy of macOS results. The historical hash false positives of Common checks have been approved to complete 106 accurate fingerprints, the local same full history range scan has zero hits, and the scan contract 22/22 passed; the old remote failure is not modified and successful. Full CI ended and failed, Daemon shard 0 canceled, 1/2 succeeded, 3 failed, helper smoke succeeded; no longer listed as queued or in transit.

Commit `3c7b905be010fa0da37780da6e5288dbff760cd1` for current PR #653 was completed and passed at [CI run 42401958832](https://github.com/ling-stack-org/ling-stack/actions/runs/42401958832). Four Core shards, four Daemon shards, framework assurance, real SDK consumer, build, type checking, dependency policy, Linux restricted-command, macOS helper/Seatbelt, quality summary and timing telemetry are all successes; the first time boundary failure of Core shard 2 passed in the job rerun of the same run. This evidence only closes the current PR gate for F1/F2 and does not extend to real Runner, GUI or F3/F4 acceptance.

Subsequent local time-limited diagnosis will retain 0/10 completed rounds, 89/150 completed files, and 6 actual failures, and the pass rate will not be calculated. The native private state isolation flaw confirmed by independent synthetic probes has been fixed and verified by the real macOS native boundary regression 22/22, and the related Kimi/relay regression 65/65; this does not replace the independent handling of remote full CI or original history-budget timeouts, see the implementation record for details.

- Linux, macOS, and Windows are recorded independently; the results cannot be copied to other platforms through a single machine.
- Passing the Bundler type does not mean that the browser has passed the acceptance test.
- Write "Unverified/Uncommitted" when CJS, legacy toolchains, historical SDK/daemon pairings, real Runners and GUIs are not covered.
- npm package version, `lingInterfaceVersion: "1"`, DTO `schemaVersion`, and database migration are listed separately and do not replace each other.
- `capabilities`, `trustLevel`, `defaultApprovals` are metadata or policy inputs, not authorization credentials.

Before committing to external stability, public exports, version releases, and compatibility windows need to be determined. The ownership and subtle differences of manifest types with the same name in SDK/contracts should be determined independently and not refactored in the first round of consumer.

## 8. F4 read-only diagnostics

Existing entry: `LingDaemonClient.getWorkUnitHarnessDiagnostics(cwd, workUnitId, query)` corresponds to `GET /work-units/:id/harness`. cwd is required, limit is currently 1 to 500, cursor is subject to the Run/WorkUnit range. F4-01 connects this real client entry to `readHarnessDiagnosticsReport` by `readHarnessDiagnosticsReportFromClient`, reads and outputs the workspace summary hash, page-level time stamp, allowlist diagnostic record and F3 observation association of the same Run/WorkUnit page by page. The underlying callback remains as a pure adaptation boundary to facilitate verification of reporting logic without creating client or execution state.

The return value of the Host collector includes `observation`, `source`, `lineage`, `observedAt`; only the associated input of F4 is strictly accepted
`observation`, `lineage`, `observedAt`. `adaptLiveExecutionEvidenceForDiagnostics()` Verify original Host
After response, four execution identities, observation time, execution status, environment, artifact summary, and source restrictions, copy out these three fields.
The collector's observations are copied separately from the original response, and modifications to one side will not change the other side simultaneously. Adaptation reserved `live_execution` /
`not_assessed`, empty usage and unknown elapsed time; F4 continues to independently check the target Run/WorkUnit. This correlation only proves that the same observation
Internal consistency, does not verify the current fence, nor supplement the attribution evidence of Attempt and artifact.

| Conditions | Consumer Behavior |
| --- | --- |
| Cold workspace returns `harness_workspace_uninitialized` / 503 | Display is not available and does not trigger Store initialization, reconcile or retry |
| `available` | Read allowlist projection; associate reports with the same identity |
| `run_unlinked / run_missing / lineage_mismatch` | Explicitly display the corresponding missing, do not find other Run to replace |
| Paging process source state changes | Preserve page identity and read time; do not claim cross-page transaction snapshots |
| checkpoint ready / isCurrent | Only indicates the projection status and is not used as evidence of task completion or authorization |
| fence / owner / recovery information | only observe, do not trigger continuation or rerun |

Do not expose claimToken, resume handle, private input, artifact body. New reports only reference allowed fields; detailed failure logs are still controlled by the original permission boundaries. Integration tests cover the counterexample of "reading without starting execution" and don't just verify that JSON is returned.

## 9. F5 node rerun contract and Host observation

F5-01 and F5-02 in this section implement the contract and read-only observation front-end, and F5-03 adds the read-only admission plan API; these slices do not add buttons, statuses, database columns, or approval actions.

### 9.1 Execution access

1. The original execution has ended or is confirmed to have stopped, with no unacknowledged lease/fence/in-transit side effects.
2. Specifies the original Run, Attempt, Node, Graph Version, Input, and Dependency artifact summaries; old input is not completed from the mutable current workspace.
3. Identify affected downstream dependency closures; only upstream evidence that digests, permissions, and dependencies are unchanged are allowed to be reused.
4. New execution identities, generations, and fences are generated by the existing runtime; new results must not pretend to be continuation writes of the old Attempt.
5. External writing, approval and release will follow the current policy again; the old approval will not automatically become the new approval.
6. `effectStatus: unknown`, external non-idempotent operations, non-restorable input, and automatic rerun when permissions expire, please handle manually first.

### 9.2 Results and Audit

- The original DAG, old nodes, old artifacts, and old decisions remain immutable; new results are related via lineage.
- The modified graph is a new version and does not directly modify the accepted execution graph to bypass dependency checking.
- The control plane only submits the intent, and the Host verifies it again; the UI clickable or diagnostic fence cannot be used as execution permission.
- The semantics of cancellation, restart, repeated clicks, and approval invalidations must be accepted jointly with concurrent owners.
- F5-01/02/03 itself is still read-only; see 9.6 for the R1/R2 submission layer of ordinary materialized graphs, and the UI and advanced profiles are not within the current execution scope.

### 9.3 F5-01 Contract pre-implementation

`packages/contracts/src/node-rerun.ts` provides two pure bounds:

- `parseNodeRerunIntent()` Only accepts strict JSON with full Run/Attempt/node, graph version, input artifact, dependency closure, and source snapshot summary; does not accept target identities provided by prompt, cwd, old approval, old fence, or caller.
- `evaluateNodeRerunAdmission()` Make a fail-closed comparison of intent and Host observation. Only when the source Run has ended, the source Attempt has stopped, the lease/fence has been released, the effect has been settled, the dependency closure is complete, the policy fingerprint is current and the permissions are valid, `eligible_for_host_admission` is returned; the result always carries `executionAuthorized: false`, and requires the Host to re-verify and generate a new identity.

This slice does not read the Store, write to the database, create Run/Attempt, call Provider, initiate approval, or connect to UI/API. It provides independently regressable contract boundaries for A17, Host execution wiring is owned by 9.6's R1/R2 commit layer, and true external provider/platform acceptance still requires separate evidence.

### 9.4 F5-02 Host-backed read-only observation

`packages/daemon/src/features/runs/node-rerun-observation.ts` Combines existing Store and runtime observation facts into an F5-01 consumable `NodeRerunObservedSourceV1`. The reading order of the entry `observeNodeRerunAdmission()` is fixed within one `RunStore.readSnapshot()`:

1. Strictly parse the intent and verify all identity bindings along Run → WorkUnit → Attempt → WorkflowStep → Workflow.
2. Recompute the full SHA-256 graph digest and node digest from the accepted Workflow graph, verifying graph fingerprint, node uniqueness, edge references, materialization steps, and that `dependsOnStepIds` is consistent with the DAG.
3. Read the owner and SHA-256 of the source input artifact and the upstream input/output artifact; the complete upstream/downstream dependency closure is also calculated, and any missing, duplicate, non-final, or non-summary facts are fail-closed.
4. Read stop evidence, Resource lease, runtime semaphore, terminal runtime audit, Host operation/command blocker, and currently valid policies. The current policy only re-analyzes and compares fingerprints and does not generate approval or execution actions.
5. Complete comparison of the current Host projection's recalculated source snapshot with the intent's immutable pins; calling `evaluateNodeRerunAdmission()` only if all facts are consistent.

Observations include masked blocker code, whether the pure evaluator was called, and final admission. `evaluationInvoked` is fixed to `false` when the input is invalid or the facts are incomplete; `executionAuthorized` is still fixed to `false` even if the pure evaluator returns `eligible_for_host_admission`. This observer does not write to the Store, does not create a Run, Attempt, lease, fence, approval or artifact, does not call a Provider, and does not trigger recovery, dispatch or downstream failures.

F5-02 is currently a read-only module within Daemon; F5-03 adds a read-only admission plan endpoint and API client caller. The two themselves do not contain Host's new Attempt/fence/approval minting or Provider dispatch; the independent submission layer of R1/R2 consumes this plan and is responsible for the downstream failure, repeat/restart semantics and existing Host orchestration of ordinary materialized graphs, see 9.6. A17/A18 Real Provider, Platform and Release Acceptance are still pending.

### 9.5 F5-03 Host admission plan wiring

The entry is `POST /runs/:runId/node-rerun/admission?cwd=...`. It requires `cwd` to correspond to the initialized Host Store, strictly parse the request body, and first check URL Run and `intent.source.runId`. If the cold work area, illegal intent or URL lineage does not match, a desensitization error will be returned directly and the Store will not be initialized.

After observing through F5-02 and getting `eligible_for_host_admission`, Host generates `NodeRerunHostAdmissionPlanV1`. The plan only contains ownership and boundaries for the following future actions:

| Goal | Planned value | Meaning |
| --- | --- | --- |
| WorkUnit / Run / Attempt | `host_minted` | Generate a new execution identity by the existing Host orchestration when dispatching subsequent steps |
| fence | `host_minted` | Bind a new Attempt without reusing the source Attempt fence |
| approval | `fresh_current_policy` | Regenerate according to the current policy when submitting, and do not inherit the old approval |
| graphMutation | `none` | Modify accepted DAG without rerun |
| providerDispatch | `disabled` | Provider or Runner is not called during planning phase |

`planId` and `planFingerprint` are deterministically calculated from the intent, source pins, source/current policy fingerprint, and set of fixed actions. The same intent returns the same plan when the source snapshot, policy, and idempotent keys remain unchanged; changes in idempotent keys will generate a new plan; source snapshot or policy drift is first blocked by the observer, and the old plan is not reused. `preconditions.revalidateBeforeWrite` is fixed to `true`. Subsequent real writes must read and check the source snapshot, current policy and idempotent key again in the Host transaction.

The response is `NodeRerunHostAdmissionResponseV1`, consisting of `admission`, `evaluationInvoked`, and optional plan; `admission.executionAuthorized` is always `false`. F5-03 does not create Run, WorkUnit, Attempt, lease, fence, approval or artifact, does not write Store, does not modify graph, does not trigger Provider, recovery, downstream failure, cancellation or restart. The actual commit is revalidated and executed by the independent write port of 9.6.

### 9.6 R1/R2 Host submission and subsequent execution

`POST /runs/:runId/node-rerun/submit?cwd=...` consumes `{intent,planFingerprint}`,
`GET` Add `idempotencyKey` to the same path to query the submitted results. Core migration 222
`node_rerun_submissions` Save request summary, source snapshot, successor identity, failed node,
Step lineage and reuse artifact pins. Idempotent keys, intents, source snapshots and source workflows are all available
The only constraint. Commit the transaction to re-observe all Host facts and match the current plan, final state/quiescence or permissions/effect
No successor object will be created if it is not satisfied.

Transactions retain history DAG/step/Run, atomically create successors and steps: target and pass downstream workflow
Requeue, and the remaining succeeded/skipped results are reused with the immutable artifact pin according to the source step summary.
The source workflow is permanently retired and cannot be started again. The existing workflow orchestrator is responsible for fresh
Run/WorkUnit/Attempt/fence/approval, old approval is not inherited; fencing token of different WorkUnit
The numbers can be the same, the complete Attempt fence tuple must be the new identity.

`TaskSupervisor` Only restores persistent submission, and calls the existing orchestration path after verification of reuse evidence; stop/cancel and
Host effect closure still returns to the original runtime. Unknown or unresolved effects, as well as known external effects on failed nodes
Block replay. Currently supports ordinary materialized graph; template compilation, participant/intent authority,
delegation, execution plan, safety/isolation profile all fail closed.

Native TypeScript regression coverage for atomic commit/duplicate/source drift, successful result retention for A→B→C with standalone D,
Side-effect rejection, SQLite reopen, and real HTTP/Pi/Host script provider execution.
See [Agent Execution Capabilities](../agents/agent-execution-capabilities.md) for complete fields, Goal acceptance/supervision and release boundaries.

## 10. Acceptance Matrix

| Number | Stage | Evidence that must be left behind |
| --- | --- | --- |
| A01 | F1 | Legal suite readable; unknown schema/fields, duplicate identities, and over-limits are rejected |
| A02 | F1 | Out-of-bounds, symbolic links, platform path bypass, and reference byte changes are rejected |
| A03 | F1 | The source and input of the three task slots are frozen; correct, incorrect, and missing evidence controls are in line with expectations |
| A04 | F1 | Task metadata is separated from the existing closed rule case; byte and value digests are not mixed |
| A05 | F1 | Preflight and calibration zero model, zero normal run, zero user Store initialization |
| A06 | F1 | JSON/Markdown indicators are consistent; repeated invocations are removed, unknown cost/zero denominator does not create value |
| A07 | F2 | Four packages and actual dependency closures are truly packaged, installed offline outside the repository, and all public exports are complete |
| A08 | F2 | No workspace/source code fallback; deep import negative example failed; root lock summary unchanged |
| A09 | F2 | Positive and negative examples of the NodeNext/Bundler type, and the respective boundaries of the two manifest validators |
| A10 | F2 | Split entrance test for registry, public HTTP, AbortError, token routing and original flow |
| A11 | F2 | Each test grid has the platform, actual toolchain and tarball SHA, and the untested range is clear |
| A12 | F3-A | Brother Runs, old Attempts, input changes, broken artifacts, and missing claims are not accepted |
| A13 | F3-B | Normal Run -> Trusted Verification -> Existing Evaluation -> Reported Complete Real Evidence Chain |
| A14 | F3-B | All sub-calls and graders are included in the budget; distribution is stopped due to unknown usage, cancellation, and permission changes |
| A15 | F3-B | Serial acceptance is performed first; concurrent comparison is only performed after corresponding capability/isolation/convergence and recovery acceptance |
| A16 | F4 | Cold workspace, incorrect lineage, and paging changes are presented correctly; diagnosis of zero execution side effects and sensitive field leakage |
| A17 | F5-01 Contract pre-conditioning | Complete confirmation, frozen input, dependency closure, new identity, new approval and unknown side effects blocking |
| A17-H | F5-02 Host read-only observation | lineage, DAG, artifact, dependency closure, stop/lease/fence/effect, current policy and source summary within a single SQLite snapshot are all subject to fail-closed verification; incomplete facts do not call the evaluator and do not grant execution rights |
| A17-P | F5-03 Host admission plan | Legitimate observations generate deterministic plans; source snapshot, current policy, or idempotent key changes do not reuse old plans; HTTP repeated submissions zero Store writes, zero target objects, zero Provider calls |
| A17-S | R1/R2 normal graph submission | Same as transaction current plan/source verification, source retirement, successor new identity, only rerun affected closures, reuse artifact pin, repeated/reopen/unknown effect blocking and local Host execution |
| A18 | Full stage | The original WIP, shared running data and lock files have not been modified out of bounds; the document is synchronized with the real delivery status |

## 11. Bugs, compatibility and pending items

New script errors use private codes and attach desensitized messages. F1 has implemented existing verification errors; F3-A adds `evidence_lineage_mismatch`, `evidence_stale_attempt`, `evidence_snapshot_changed`, `evidence_artifact_missing`, `evidence_artifact_digest_mismatch`, `evidence_claim_lost`, `evidence_effect_unknown` Wait for the rejection code; F4-01 increases read-only adaptation errors such as `diagnostics_scope_mismatch`, `diagnostics_invalid_response`, `diagnostics_duplicate_record`, `diagnostics_pagination_stalled`; Host readiness increases `host_readiness_evidence_incomplete`, `host_readiness_lineage_mismatch`, `host_readiness_admission_mismatch` and lifecycle, budget, isolation, Tool Broker blocker. Cold workspaces and existing endpoint errors are mapped to masked reporting status, and daemon HTTP codes are not forged.

Existing errors such as `harness_workspace_uninitialized` will still be interpreted according to the original contract. Existing canonical write, historical read, immutable evidence bytes, permissions and Runner migrations will continue to be owned by the original compatible documents and will not be relaxed due to consumption testing.

The first batch of F1/F2 does not need to wait for the full future roadmap, but the following specific things must be closed in the implementation:

| Project | Closing Node | Impact of Not Closing |
| --- | --- | --- |
| Three specific calibration tasks and freezing rules | F1-01 has been closed | Source code analysis/fault injection labels are clear; candidate repair behavior verification still awaits F3 |
| The actual tool chain and dependency preset of the consumption matrix | F2-01 already has macOS arm64 local and Linux x64 managed consumption grid | Windows SDK and other tool chains have not yet been verified; the installer job does not replace SDK consumption |
| F3-B read-only Host evidence projection and client association | F3-B admission prerequisite and Host readiness review gate have entered `main@edb820f0`; the current main is `878e422a` | read-only read has initialized the Store; the five-domain review gate still does not contain evaluation grade, and no real execution permission is granted |
| Normal Run, real evidence storage and evaluation association | F3-B before real pilot | Block real tasks when missing and not downgrade to fixture or model self-report |
| Corresponding to the security/recovery acceptance of the execution profile | Before F3-B startup | Block the real task of this capability, and do not block offline and SDK |
| Total payment and provider selection | Before each real pilot | No model requests are generated |
| Public package stability window and version release strategy | Before declaring stable to the outside world | Can be verified internally, support commitment cannot be expanded |

## 12. Code and test anchors

For the complete source code baseline and anchor points, see [General Design Section 10](ling-framework-complementary-design.md#10-code-and-test-anchors). Implement key returns:

- Core: `packages/core/src/harness/evaluation-rule-grader.ts`, `evaluation-json.ts`, `evaluations.ts`.
- Daemon: `run-evaluation-scheduler.test.mjs`, `run-evaluation-storage-projection.test.mjs`, `run-evaluation-task-worker-composition.test.mjs`, `run-evaluation-qa-pilot-runner.test.mjs`, `harness-diagnostics-api.test.mjs`, all located at `packages/daemon/test/`.
- SDK: `packages/plugin-sdk/test/package-manifest.test.mjs`, `registry.test.mjs`, `packages/contracts/test/conversation-continuity-v2.test.ts`.
- Client: `packages/api-client/test/client.test.ts`, `computer-use.test.ts`, `transport-origin.regression-1.test.ts`; Web SSE decoding code is located at `apps/web/src/sse.ts`, not equal to api-client public decoder.
- Existing build/test schedule: `scripts/ci/run-packages.mjs`; during implementation, build first and then test based on the same baseline, and do not reuse dists from unknown sources.
- macOS native boundary: `packages/daemon/src/runtime/sandbox/native-process-launch.ts` and `packages/daemon/test/native-process-boundary.test.mjs`; private state rules, legal workspace writing, Kimi metadata, relay and process recycling retain separate boundaries respectively.
- New tools: `scripts/framework-assurance/`; freeze input: `fixtures/framework-assurance/`; implementation tests: `offline.test.mjs`, `cli.test.mjs`, `sdk-consumer.test.mjs`, `execution-evidence.test.mjs`, `diagnostics.test.mjs`, `trial-preflight.test.ts` With `host-readiness.test.ts`; the F3-02 manifest is located in `fixtures/framework-assurance/trials/t01-review.json`, and the Host readiness composite shape is located in `fixtures/framework-assurance/execution-evidence/host-ready-shape.json`.
- F3-B read-only access: `packages/contracts/src/framework-assurance.ts`, `packages/daemon/src/features/runs/assurance-evidence.ts`, `packages/daemon/src/server/routes.ts`, `packages/api-client/src/endpoints/runs.ts`; returned to `packages/daemon/test/assurance-evidence-api.test.mjs`, `assurance-evidence-isolation.test.ts`, `assurance-evidence-budget.test.ts` and API client `harness-diagnostics.test.mjs`.
- F5-01 Contract prefix: `packages/contracts/src/node-rerun.ts`, `packages/contracts/test/node-rerun.test.ts`; the TypeScript test of the contract package passes `packages/contracts/tsconfig.test.json` to incorporate type checking and `test:ci` discovery.
- F5-02 Host read-only observations: `packages/daemon/src/features/runs/node-rerun-observation.ts`, `packages/daemon/test/node-rerun-observation.test.ts`; Daemon test type checks, production builds, and five SQLite/Host boundary regressions covering full observations, missing Run/Attempt, graph/dependency drift, artifact missing/no summary, and current policy drift.
- F5-03 Host admission plan: plan/response contract of `packages/contracts/src/node-rerun.ts`, `packages/daemon/src/features/runs/node-rerun-admission.ts`, `packages/daemon/src/server/routes.ts`, `packages/daemon/src/server/router.ts`, `packages/api-client/src/endpoints/runs.ts`; returns to `packages/daemon/test/node-rerun-observation.test.ts`, `node-rerun-admission-route.test.ts`, and `packages/api-client/test/harness-diagnostics.test.mjs`, covering deterministic idempotent plans, source snapshot drift, HTTP duplicate submissions, route resolution, and encoded Run scope.
