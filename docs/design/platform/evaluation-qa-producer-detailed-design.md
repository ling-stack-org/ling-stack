# H09 Dedicated QA Assessment: Admissions, Real Requests, and Manual Submissions

Date: 2026-10-10. Accept the submitted task/claim/recovery foundation `7e6fb06f`.
This article is an implementation contract for the complete subsequent link and cannot be used as evidence that the producer has been enabled or that macOS acceptance has been completed.

## Policy and actual sources

The user has selected: only dedicated QA cases and desensitized products; local users explicitly submit, Host verifies identity and leaves correction/withdraw audit;
Provider, model and budget decisions are entrusted to the implementer. These choices will not be asked again.

The initial budget is a maximum of 3 requests for admission per batch, a maximum of 12 times in a rolling 24-hour period, and a fixed isolated QA workspace.
unknown No refunds will be given, and spent requests will not be refunded for manual correction/withdrawal; the normal chat quota will not be used.
The local owned inflight is 1, the SDK/Host/transport implicit retry is 0, and the automatic redirect is disabled.
The input full request is estimated to be no more than 8k, with a final JSON UTF-8 hard bound of 32768 bytes; estimates are not tokenizer guarantees.
The output wire cap is 1024, and the reasoning/visible token semantics of the selected API must be made clear.
Keep the amount unknown without trusted pricing, and do not declare a monetary hard limit.

The model directory with authorized credential reference actually returns 200 and 36 items; there are no old GPT4 small model candidates.
Current technology candidate `gpt-5.6-luna`, visible only to catalog, does not demonstrate price, actual response or output cap support.
The actual configuration, final wire capabilities and price sources of the Provider/model still need to be verified by independent QA requests subject to quota constraints.
This article, SQLite, task DTOs, receipts, and reports must not save keys or original authentication headers.

## Modules and fact layering

```text
owned QA workspace + Host reviewed artifact pins
                     |
             immutable batch/enrollment
                     |
       frozen private prepared wire request
                     |
       own transaction: exact fence + budget + lane + task admission
                     |
       Host single-use transport capability -> exactly one fetch attempt
                     |
       bounded full response + private Host receipt + raw usage validation
                     |
       own transaction: request receipt + unverified result + terminal task
                     |
       proven local drain / unresolved quarantine
```

- Contracts/Core are responsible for data, identity, state and atomic persistence, and do not include credentials or network calls.
- Daemon preparation is responsible for limiting QA input, complete request freezing and budgeting, and does not read ordinary history/Memory.
- Daemon transport is responsible for actual sending and response; the ID, authentication flag, and cost returned by the model are not the source of the transport.
- Worker retains the existing claim, exact recovery, shutdown/drain; only adds a narrow Host adapter hook.
- Desktop human ingress is a separate follow-up vertical and does not reuse the normal chat or Agent/MCP tool entrance.
- UI/Reporting is still report-only; old result `authority=unverified`, does not write old grade or promotion samples.

This round does not rewrite task foundation, Provider D1, Pi/Expo, report math, R03, or duration.

## 159: Dedicated QA sidecars and atomic coordinator

Four new sidecars are added: fixed QA scope, immutable batch, explicit enrollment, and request ledger.
The scope namespace is bound to the canonical workspace of the Store, and the caller is not allowed to escape the quota through the new namespace;
Persistent across Provider/config/credential rotation, batch, and process restarts.
The first version only supports one owned Host/fixed QA database and does not declare multiple workspaces or global quotas for multiple databases.

enrollment fixed completed evaluation identity, suite/case/baseline/candidate/frozen config five
artifact byte pins, and explicit QA/desensitization review records for the Host. Review records are not proof of automatic desensitization.
Only the explicit owned QA registration process is accessible; the Core port is not open to generic HTTP, Agent, MCP or Mobile.
Ordinary Runs without enrollment are not automatically collected; terminal source Run/Attempt remains unchanged.
Repeats of the same config identity continue to use 158 semantic unique, without making graderVersion to get around it.

The newly requested quota, lane, and 158 task admission are in the same own `BEGIN IMMEDIATE` transaction:

1. Retest enrollment, sealed bytes, batch/config and exact task/attempt double revision/live lease.
2. Check unknown/orphan ledger, cross-boot owner, existing task unknown; isolate if necessary, and do not release new requests.
3. Use persistent Host clock high water level check rolling 24h12 times and this batch 3 times; callback will not refund the amount in advance.
4. Write non-refundable charge, unique task/attempt/invocation/request/payload pins and lane owner.
5. Update 158 admissions. `mayDispatch=true` will be given after all are successful.

Replay is a historical no-op and `mayDispatch=false`, not the second fetch permission; half the quota/admission will not be left on failure.
BEGIN failure does not rollback the caller transaction. The existing 158 direct admit/complete cannot bypass the new link of the registered QA task.
Normal Run semaphore, 137 grade, completed sources and old rule scheduler are unchanged.

QA candidates for workers are selected by a narrow indexed Store query, first JOIN enrollment and filter owned batch/
config, then sort and LIMIT; you cannot first take the first 100 items of the ordinary queue and then use JavaScript to filter, otherwise the old task will cause the current
batch is permanently hungry. If you choose not to grant execution permission, you still need the original 158 revision/claim CAS and 159 access; ordinary executor
Keep the original limit1. The regression covers more than 100 common/old batch prefixes, and only reads the five fixed artifacts of the current QA.

Receipt, raw usage disposition, and results are the same as 158 terminal settlement; the cost is unknown if it is not measured.
The normal lane is released only after the complete response is successful and the real local callback is drained.
abort, timeout, disconnection, parsing failure, result submission failure, crash, and unknown access to quarantine,
Even if the local callback is drained, it does not prove that the remote end has stopped; it must be explicitly canceled and audited by the Host, and there will still be no refund or automatic resend.
Private process boot epoch is used for conservative recovery; cross-boot does not pretend that the old local process still holds authentication capabilities.

## Daemon: Freezing requests and Host transport sources

The first version uses OpenAI-compatible `openai-completions` independent non-streaming JSON request, without establishing AgentSession.
Does not start tools, compression, or normal execution. Not all Provider/API adaptation completion declarations do not silently change models/APIs.

### Production life cycle wiring

Daemon first performs task recovery that does not require credentials for each Store that has obtained workspace custody: complete page recovery
Expired pre-dispatch claims, and atomically advance attempts and QA lanes that have been admitted but cannot be proven not to be sent.
`unknown_outcome/quarantined`. This restore must be performed even if the model worker is not enabled, and precedes any queue claim or
Provider reads; restarting cannot rebind old owned batches, old request rows, or old in-process certificates to send permissions.

Model workers are turned off by default. The only enabled entry is the memory injected by the trusted Host when creating the Daemon
`runEvaluationQaTaskWorker.createHostAdapter({ cwd, store })` factory; each adapter must bind the original
Store and the Store's private owned-batch handle. `harness.evaluations.mode/modelGate`, environment variables, HTTP,
Renderers, Agents, MCPs, and SQLite DTOs cannot automatically create this authority. There is no factory or factory for the Store
When `undefined` is returned, only recovery is done, and the claimable queue, materialize credential, or Provider are never read.

The shutdown sequence is fixed as: synchronously stopping new claims and abort owned callback, waiting for the real worker/transport `onDrained`,
Finally, release runtime custody and close the Store. Even if the startup fails, the same stop path will be reused; timeout or fabricated cannot be used
idle bypasses the callback drain. Production regression must cover: default zero claim, expired pre-dispatch recycling, admitted restart
Isolation, explicit store-bound activation, single send, shutdown drain before store close.

preparation holds the enclosing request handle. Only read enrollment fixed reviewed artifact content, including complete
system/rubric/schema/protocol overhead; denying accessor, custom prototype, unknown fields and full tree over budget.
All asynchronous post-prepare and pre-admit/send checks are cancelled. Artifacts, configs, and payload hashes all go into admission pins.
Public DTO only has digest/refs/budget, without materialized credentials, headers or body to be sent.

Batch activation is done by async Host factory explicitly resolving the valid Provider/auth tuple for the first time, creating a new Core batch and mint private
owned-batch handle; the Host adapter only receives the original handle and only processes the corresponding batchId. It cannot use the old batch DTO to fake re-authorization.
Each time prepare starts and before admission, resolve again and compare the actual apiKey, complete headers/authFlag and public connection;
Authentication changes reject old batches and continue sending without automatically changing the key. A restart where the private certificate disappears cannot silently rebind the old batch.
New explicit activation creates a new batch but the same stable namespace/window quota continues to be retained, and existing requests are not reset.
Valid values are retained only in Host private memory, secrets or secret-hash are not persisted. External env/Keychain is only guaranteed when sampling
The current values are the same, and the unobserved A→B→A history is not guaranteed; the signal/scope/fence is rechecked after asynchronous sampling before admission, and rechecked before sending.
owned generation/cancellation/current admission. This is not a persistent lock on external credentials or the ability to prevent full access by the same user.

D1 currentness builder also binds the API providerId, baseUrl, api, model and configuration of the original Provider.
You can't just compare presetId/revision. Avoid credential generated for A address guarding actual B address; mismatch in mint checker
Rejected before, does not create a batch, admit, or send HTTP. Production wiring must derive materialized tuples from the same originalProvider.
This is a trusted Host composition boundary and does not claim that public connection inspection can authenticate any manually spelled apiKey/headers;
The checker itself is still a Host trusted closure and cannot be provided by Renderer/Agent, nor can it be spliced by two independent Providers.

The last synchronization generation/credential callback must be completed first, then read the current Host clock and re-verify live
lease, request and lane, and finally check abort and perform a unique fetch. The callback may re-enter the Store to enable lane quarantine.
or advance the clock; admission readback before the callback cannot be used. Regression requires that both types of reentrancy result in 0 HTTP requests.

The final payload is reconstructed from the whitelist and sampling is not allowed to overwrite the output cap. Ability separation:

- `max_tokens_non_reasoning`: Verified visible output cap of non-reasoning model.
- `max_completion_tokens_total`: Total cap of reasoning + visible completion explicitly supported by this API.

Refuse to send if the capability is unknown, without inferring from the catalog name; the real request must also check the Provider acceptance and original usage semantics.
The wire parameter is a local request guarantee, not a resource consumption proof for any untrusted remote implementation.

The transport reuses the Host materialized auth/header and connection timeout semantics, but does not reuse the Agent SDK which may automatically retry.
A private prepared handle can only have one POST/fetch attempt; implicit retry and automatic redirect are prohibited.
The private WeakMap receipt can only be generated by this Host-owned transport, and the field with the same name in JSON does not grant authentication.
The complete response has an upper bound of byte/depth/node; HTTP is not successful, body partial, finish is not stop, tool call or output does not comply
Neither grader schema can be a completed fact. The grader output is separate from the real usage/transport facts.
Only the original usage field exists, is limited, non-negative and self-consistent when measuring measured tokens; the SDK default value of 0 cannot be changed to a real 0.
If there is no trusted provider pricing, the amount will be left blank. Cancellation must close the owned body and wait for the actual callback drain,
You cannot use timeout to pretend to be idle, refund or close a store that is still being used by callback.

The outcome of cancellation and synchronization of final state submission: Cancellation before sending/during preparation will not be sent; cancellation without result determined after admission will be recorded as unknown.
When the full HTTP response has been validated and entered into the same synchronous terminal transaction, intra-transaction reentrant cancellation only marks/aborts owned
controller, do not nest another `BEGIN`; if the atomic commit succeeds, the completed fact is determined to overcome the reentrant cancellation and drain normally.
If the submission is rejected/an error is thrown, the settlement area will be exited with unknown/quarantine as the postscript. This rule does not extend to asynchronous prepare and is not yet complete
The response is received or any side-effect tool cancels; the test must trigger the callback within the real Core transaction, not just the mock returns success.

## Manual follow-up vertical: Main intent → OS → Daemon atomic audit

The `AsyncSingleFlight` identity verifier of locked-control must not be directly reused: different requestId/payload
Will share a native success. Its active Run/CU session condition also does not apply to terminal evaluation.
The old locked-control remains off and the lock screen computer control is not enabled for evaluation.

Added focused Desktop human-evaluation IPC/coordinator/client and accessed preload/capabilities/Main composition.
The main entrance verifies exact owner webContents, mainFrame and known app URL, not just compares sender ID;
Renderer can only propose a single QA adjudicate/correct/revoke, but cannot pass authenticated/adjudicator or key.

Main reads frozen facts from Host, creates a single intent: workspace/enrollment/evaluation/head revision, and desensitizes all
pins, rubric, final tag/severity/rationale, action, Desktop/Daemon epoch and expiry.
Use the native independent confirmation interface to display this final payload, and then request `deviceOwnerAuthentication`;
Before/after recheck session, lock/user/epoch, expiry, pins/head, any changes fail closed.
Different payloads will not be merged or shared successfully; busy will reject or exact serialization, and cancellation/unavailability/timeout will not fall back to token authentication.
The helper can reuse the underlying verifyIdentity/readSession, but requires actual packaged helper source and executability verification,
It cannot be determined that it has been injected into production based on absolute path or existing source code.

Daemon160 independent human intents/adjudication events sidecar: one-time intent consumption, head CAS, additional events
In the same own transaction as durable audit; all audit failures are rolled back, and SSE can only commit and then send.
Correct new supersedes, withdraw new revoke, do not overwrite old grade/original text; report fixed events/chain revision,
Show stale after being corrected/retracted, not silently rewritten. Restart/lock screen/user switching/epoch rotation invalidates unconsumed intents.
Only dedicated Main Host ingress is allowed, and ordinary HTTP/Agent/MCP/Mobile/cross-workspace/batch authorization is not allowed.

The transport token only proves that the request comes from Main, not the person; local explicit feedback and real OS-confirmed provenance
separate. Feedback will not be promoted to certified manual samples before the entire certification/persistent audit chain is completed.

### 160 Existing wiring mapping before implementation (history read-only check)

- `apps/desktop/main/locked-computer-control/native-helper-bridge.ts` already has `readSession/verifyIdentity`;
  Only the underlying protocol can be reused. The existing absolute-path check is not packaged source proof. After cancellation, you must wait for the real child close.
- `apps/desktop/scripts/native/locked-control-darwin.swift` already has `deviceOwnerAuthentication`, but the agreement is now
  Ignore the requestId and only return the status. You cannot claim to have confirmed a certain final payload based on this. The new protocol must be bound on an intent-by-intent basis.
- Main sender verifies the exact owner/mainFrame/URL of `theme-packages/theme-package-ipc.ts`,
  The new entrance also verifies the known app URL; the Daemon client reuses the private bridge transport mode and does not reuse the CU service route.
- Added focused `main/human-evaluation/{ipc,coordinator,daemon-client}.ts`, accessed Main composition,
  preload, shared IPC/capabilities; does not expose `authenticated`, adjudicator or secret to Renderer.
- The new helper needs to fix the resources path, real build/packaging and executability verification. Currently the helper is only generated to
  `build/native/darwin-arm64`, has not entered package resources, and cannot use "source code already" to skip packaging.
- Human authority is independent of Computer Use gate/active Run/session; borrowing the bridge epoch fencing principle,
  Does not depend on whether its CU authority tuple has ever been persisted.
- The 160 narrow Store port is create intent, commit confirmed intent, get head, bounded list events;
  create reads back QA enrollment/pins/rubric/head, commit atomic consumption + headCAS + event + audit.
  Same as transaction audit reuse `appendControlPlaneEventWithinTransaction`, SSE only publishes after commit.

There are no new user policies to select for this mapping. The above is the positioning before the implementation of 160, and does not include the 159 passed tests or source code manifest.

### 160 Current implementation of readback and return permissions

Main/native/private Daemon/Core intent→atomic audit complete internal chain has been implemented;
See [160 checkpoint](../../maintenance/records/evaluation/evaluation-human-evaluation-checkpoint-2026-10-10.md) for the actual scope, real RED and final receipt.
Only desensitized pins reviewed by QA and Host are registered; daily conversations are not collected or general Agent/MCP/Mobile entrances are opened.

A successful reply must check Main generation/session/owner again after the connection cleanup is completed, and recheck exact before IPC returns.
owner. Lock screen or navigation does not guarantee the rollback of the transaction that has entered the server; the fact that it has been COMMIT is retained, and the failure recovery
If the success/snapshot is not sent, the submission records submission_unknown and reserves the exact intent for read-only verification, and will never automatically resend.
The maximum number of snapshots per page is 100events and the actual latest headEvent, and the wire limit is 4MiB (including the worst escape of legal JSON).
mutation remains 65,536 bytes. Up to 32 unknown submission private caches; the intent authority/key is not exposed to the Renderer.
The report ref fixes the task/event/revision, and the correction and withdrawal only changes the currentness and does not quietly rewrite the old report.

The currently visible QA form and independent human report producer are still not connected; inspect current/stale does not mean that the report generation is completed.
The next implementation sequence is enrolled-only read-only paging → dedicated Main list/report capability → set up QA panel/controller →
immutable report-only producer → real macOS/artificial OS/validated by budget model. Don't fake 160event as 137grade,
Do not bypass source pins or add promotion statistics in advance.

## Verification Matrix and Implementation Sequence

1. 159 Core: temporary real SQLite, two connections, reopen, batch/24h/midnight/callback, config/key rotation,
   Dual worker race condition, replay/conflict, pin drift, old 158 bypass, BEGIN/marker/commit failure and no refund.
2. Daemon: real owned loopback HTTP, final body/header/1024 parameters, single fetch/no redirect/no retry,
   boundedpartial/usage/finish/schema errors, pre/post admission abort, synchronous reentrancy, unknown and true drain.
3. Union: real Store + worker + coordinator + HTTP, enrollment→admission→receipt/result→drain;
   Disconnection/crash cut and late response will not become secondary tasks/calls; ordinary source/grade/quota will not change.
4. Newly accessible leaves enter Office fixed authored inventory, verify source code SHA and source-only build;
   Don't fake formal approval rows or treat synthetic native as actual native/GUI.
5. Core/Daemon build is strictly serial, focused Node22/24, necessary joint regression, independent source code review, documentation and scoped storage.
6. Complete manual 160/Main/OS vertical and payload/correction/revoke/audit regression, and then confirm the real OS.
7. Finally, use the new owned QA profile, frozen Provider/model and real quota constraints to make a real model and macOS case;
   Do not overwrite old cases or daily data, and do not rely on fixture screenshots to claim that the actual client passed.

Unanswered User Policy: None for this section. To be implemented and verified: actual Provider output capability/price source, packaged OS helper and real
Manual entrance, formal Office source approval, Mobile native, macOS12 category acceptance. H10 root budget is still an independent choice.
Neither this budget nor D1 A can answer, and dynamic children are still not enabled. The overall goal remains active.
