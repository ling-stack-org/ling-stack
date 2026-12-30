# Ling Device Support Platform Runtime Contract

Status: approved runtime and acceptance contract; D1-D3 core slices and D4-D22 focused runtime slices are recorded, with native, cross-runtime, server deployment, and physical acceptance gates tracked separately
Owner: Ling platform maintainers
Last verified: 2026-12-27 (owner recovery deadlines and paired task resync), 2026-12-20 (Mobile independent Expo SQLite event page outbox, paired Android AVD event replay after a dropped acknowledgement and Daemon restart, revocation cleanup, ExpoSQLite native linkage, iOS Simulator Release build/install/launch and current source fixtures); 2026-12-19 (local Mobile event authorization, Gateway append, Daemon event-peer composition, native transport fixtures, developer simulator history and signed Edge observation receipt evidence)
Document type: detailed device execution contract
Related design: [Ling Device Support Platform](ling-device-support-platform.md)
Contract baseline: [Ling Device Contract Baseline](../ling-device-contract-baseline.md)
Delivery ledger: [Implementation Plan](plans/ling-device-support-platform-implementation-plan.md)
Related workflows and topology: [Device Developer Execution and Connectivity](ling-device-developer-execution.md)
Cross-device execution model: [Ling Device Fabric](ling-device-fabric.md)

## 1. Execution owner

The daemon owns tasks using its device adapter, including tasks controlled by a paired
Mobile client through the Remote Gateway. The phone owns tasks using its local
adapter, including tasks with PC assistance. Each task has one owner with a durable
journal and a broker that checks device identity, current capabilities, and
authorization. Both owners use the same schemas and acceptance fixtures. The runner
can propose an operation using those schemas. The broker alone decides whether to
dispatch it.

Device reachability and the supported adapter determine which execution hosts Ling
offers. A client reconnect reads the owning host's journal. A backend disconnect,
adapter restart, or model change leaves the task with its original owner. An
independently authorized host can supply read-only observations for reconciliation.
A follow-up write on a different host starts a separate task after the original outcome
and target state are reconciled.

Each device action addresses a task node, external target, and owning execution host.
Project workspace actions address their project executor separately. The graph
coordinator owns the parent revision and uses accepted owner receipts to update its
progress. Each device node retains its own execution host, task journal, target
binding and approval scope. Its owner validates the proposed action against current
capabilities and records the attempt and verification. A paired peer resumes the
authorized projection at the last accepted revision.
[Cross-device task graph](ling-device-fabric.md#5-cross-device-task-graph)

## 2. Capability negotiation and freshness

### 2.1 Contract versions

When an adapter is registered or connected, the broker selects a mutually supported
contract major. For each usable capability it selects the input and output schema
version that matches that contract. The adapter implementation version is recorded
for diagnosis and reproducibility. Any capability with an incompatible contract or no
verified support on the selected device is unavailable to planners.

An older client can display the fields it understands and ignore optional display
metadata and unrecognized capabilities within a supported protocol major. The broker
strictly validates registered manifests, approval input, and action parameters against
their selected schemas. Incompatible versions give an explicit error. Unsupported
negotiation can preserve a known compatible status view where one exists. Approval
requires a client that understands and displays the required confirmation fields.

### 2.2 What discovery establishes

| Question | Source and meaning |
| --- | --- |
| Is this capability implemented for this device? | The adapter catalog and target probe establish support for the target model, firmware, and operation version. |
| Is it available now? | The live connection, prerequisites, and current device state establish whether it can run. Last known status is marked stale when discovery cannot refresh it. |
| May this user run it? | The broker evaluates the OS transport permission, target authorization, Ling policy, and approval required for the action. Discovery alone establishes support or readiness. |

Store the snapshot ID, stable device identity, execution owner, adapter and contract
versions, connection revision, capability schema versions, and observation time. Record
the capability's freshness limit and any applicable permission or policy revision.
An explicitly empty catalog means discovery completed and found no supported
capabilities. Failed or unavailable discovery shows the reason and, if present, a
separately marked last known snapshot.

Mark a snapshot stale after expiry or a change to the target, firmware, adapter,
connection, or recorded authority. A reconnect triggers a new identity and capability
check. At dispatch, recheck the current target and relevant prerequisites even if the
snapshot has time remaining. Retain the original planning snapshot and link any
refreshed snapshot used to dispatch the action.

### 2.3 Errors and budgets

Expose stable categories for unsupported contract, unsupported capability, missing
target, invalid request, authentication required, permission denied, stale snapshot,
device offline, service unavailable, and timeout. Keep adapter details redacted. A
failed authentication or timeout remains distinct from an explicit unsupported
response. Include the action outcome separately from the error category so the same
timeout can describe either an action that never dispatched or one that may have
changed the device.

Each adapter operation declares a deadline and response size limit. Discovery,
reconnect, verification, and any retry share a bounded task budget. Read-only
operations may retry within this budget under the adapter's retry policy. Verification
has its own deadline within the budget, allowing the UI to identify a failed
observation separately from an action failure.

## 3. Approval and dispatch

The approval view displays the intended device, execution host, proposed change,
expected impact, verification method, and recovery option. Show the execution identity
or privilege level when it affects the operation. Standard repair and setup flows
require explicit confirmation for each mutating action, including reversible actions.
A developer can confirm a specific plan containing individually displayed actions,
with one target and bound artifact when applicable. Each approved plan action receives
its own immutable dispatch scope and is subject to the same approval checks. The policy
can allow read-only observations under its ordinary scope.

1. Resolve the stable target and construct a typed action with normalized arguments,
   its capability/schema version, expected effect, and verification conditions.
2. Bind approval to the task and action, target, execution host, adapter and connection
   revision, capability version, normalized arguments, recovery scope, policy revision,
   and expiry. Use protected references for secret inputs. If a reference is necessary
   for approval, bind its identifier and version without storing the secret.
3. At dispatch, validate the arguments, current capabilities, device and OS
   authorization, approval, and relevant state. Expired approvals, changed scope, and
   stale authority require revalidation and a fresh decision before a write.
4. Hold the owning broker's target lease for the attempt. Serialize final authorization
   and the dispatch decision with cancellation and revocation. Save a durable dispatch
   intent and attempt ID before invoking the adapter. If persistence or validation
   fails, leave the device untouched. A repeat of the same authorized request
   resolves to the recorded attempt. Reject an attempt key reused with different
   action arguments or scope.
5. Use the configured adapter capability within the owner's lease and record its
   response. Verification reads the target state after the action.

The lease serializes access on the owning host. Capabilities that require exclusive
access across hosts need a documented target session or conditional write that checks
the target revision. A capability without the required coordination is unavailable
for automated writes.

Password, system authorization, and recovery credential entry belongs in the approved
system or vendor UI or a local protected input. The model receives the redacted result.
A playbook may read another explicitly authorized device for diagnosis. Each write
remains scoped to the affected target and its own approval.

The operator's native workbench uses a separately authorized, target-pinned connection
or vendor UI. Opening it for maintenance suspends broker writes to that target on the
owning host until the session closes and the owner refreshes capability and target
state. When recording a workbench result, the journal identifies the operator and
tool and distinguishes their reported outcome from a readback observation.

## 4. Cancellation, verification, and recovery

### 4.1 Interruptions

| Event | Expected behavior |
| --- | --- |
| Stop, revoke, or expire before dispatch | Close the approval and stop pending writes. Report cancellation or the reason dispatch was denied. |
| Stop while an action may be in flight | Record the stop request, stop further dispatch and ask the adapter to cancel when supported. Preserve the possibility of a device change until there is evidence. |
| User pauses or a foreground authorization ends | Stop new dispatch for that session. On resume, revalidate target state and obtain fresh confirmation for pending writes. |
| Timeout, disconnect, or process exit after dispatch intent | Acknowledge an unknown outcome unless the adapter or target can prove the effect. Start with observation on an authorized path after reconnect. |
| Adapter recovers or reconnects | Invalidate old handles and refresh identity and capability state. Responses from the previous connection cannot authorize new work. Reconcile unknown attempts by reading the device. |
| Phone is suspended during a standalone task | Start no new writes while the foreground execution session has ended. On resume, restore the journal, re-evaluate permissions, and observe any attempt that may have dispatched. |

An adapter cancel response can prove cancellation for that attempt only if the
transport or target confirms the action could not take effect. A crash after the
journal records dispatch intent and before the adapter can acknowledge it is an
ambiguous outcome. The attempt and its original disposition stay in history. Later
observations are appended, with their time and source. After an ambiguous write, the
owner may perform read-only reconciliation. A subsequent write requires an observed
state that supports the action and a new approval.

When an external adapter process exits, mark that adapter unavailable and invalidate
its handles, pending requests, and live authority. Other adapters continue under
their own limits. The owner retains task and audit records across adapter restarts.

### 4.2 Results and recovery plans

Record three distinct results:

| Record | Evidence |
| --- | --- |
| Action response | The adapter returned an acknowledgment, an explicit rejection, or an uncertain response. |
| Device verification | A declared read-only observation meets, fails, or cannot evaluate the expected condition. Record the before and after observations where supported. |
| User outcome | The user's original issue is confirmed resolved, still present, or pending confirmation. Use verified evidence or the user's explicit report. |

Task success for a repair requires the declared device verification. A missing
readback leaves the outcome unknown where the action may have changed the target.
Known partial progress remains visible with any outstanding verification. A failed
or cancelled attempt records what is known about any device change.

Every mutating capability declares the baseline it needs, its expected effect,
verification deadline, and whether recovery is available. If recovery is supported,
approve the exact target and recovery scope and record the baseline before changing
the device. Each referenced baseline must be a fresh, good observation from
the same task and target. Recovery itself is recorded and verified as an action.

Persist a recovery attempt before invoking the executor. If the owner loses the
executor or the deadline expires during execution, record an unknown outcome.
A late reply cannot verify the attempt. Explicit retry must check the remaining
time and attempt budget. Aborting an executor at the owner does not establish
that the target restored the baseline.

For local Daemon writes, post `{"originalAttemptId":"…"}` to
`/device-support/recovery`. The default runtime derives one recovery ID per
dispatched attempt. It requires an unknown task and attempt, a dispatch claim,
the original approval digest and policy, and the current target and snapshot.
The direct route uses the approved connection revision. Baseline freshness and
write approval expiry are checked at dispatch. Recovery has its own deadline.
The same checks apply to complete requests and to execution and explicit retry.

Creating the record performs no device I/O. An explicit `POST` to
`/device-support/recovery/{id}/execute` can run a registered readback for
`reconnect_and_verify`. With the Modbus TCP write adapter installed, FC03 checks
the approved Unit and register range under a target lease. A matching observation
verifies the current value. The original uncertain write receipt remains in the
journal because the observation cannot establish which writer set that value.
A mismatch retains its own evidence. The built-in readback cannot execute
`rollback_and_verify` or `operator_reconnect`. A missing executor returns HTTP 503.

For a change that can strand a device on an otherwise working control path, require
one of two recovery paths. The target can restore the approved baseline on a deadline,
or the owner can verify a separate authorized route that can observe and recover the
target. For a target timer, verify it is armed before dispatch and confirm the change
only after the expected access path works. After expiry, observe the target before
reporting it restored. When neither path exists, offer guidance or diagnosis within
the supported scope.

An already offline device may expose a documented setup mode. For the first BLE
recovery flow, confirm that the user can re-enter setup and that the adapter can check
the same device after provisioning. If setup ends before the result is observed, use
the supported readback path and preserve an unknown result until verification.

### 4.3 Paired task resync

After authentication, refresh nonterminal task status from the owner. Accept a
snapshot only with a matching request, task, successful command completion and
current session. Reconnect must never repeat approval or revocation. Discard
device history on a pairing or workspace change, revocation or lost read access.

Until the current session returns fresh register reviews, show only the last
sync time, target label, register range, function, unit and prior status. Keep
endpoints, values, approval digests and action controls out of offline history.

## 5. Failure and placement matrix

| Scenario | What can continue | Acceptance boundary |
| --- | --- | --- |
| Paired Mobile loses Gateway access | The daemon may continue work within existing approval and policy. Mobile shows last known state until it resyncs. | A client timeout neither cancels the daemon task nor dispatches it from the phone. |
| Phone-owned task loses PC assistance | Mobile can continue locally where the action's prerequisites are met. The PC retains the last projected state. | Sync resumes from the owner's journal. A missing PC artifact or proposal pauses the affected step. |
| Paired connection changes from direct to relay | The authenticated peers reconnect and resume conversation and task updates. | Replay of a message yields the recorded receipt. A transport acknowledgment cannot verify a device action. |
| Target loses its network | A healthy on-target executor can still collect local observations where supported. An independently authenticated local transport can read the target when the device exposes one. | With only the failed connection, record incomplete evidence and recover access before further writes. |
| A network change drops the control path | An approved target timer or verified alternate route can restore access. | Report the last verified outcome and require readback of the target after the change or rollback. |
| Model service is unavailable | An owning host can run local read-only checks and a versioned local playbook within its capability and approval scope. The planning journal records the concrete provider/model revisions, the model attempt as unknown, and any handoff/recovery evidence. | A remote approval, required capability, or observation that is unavailable pauses the affected step. |
| Target OS cannot start or target has no power | A supported, authorized recovery interface may be available when the device is powered. The ordinary OS executor depends on the OS running. | Provide guidance when there is no supported connection or recovery interface. Record that active verification could not run. |
| Standalone Mobile loses BLE or foreground execution | The phone retains its journal and observes the target after it regains access. An approved target recovery mechanism may still run. | No replay on wake or switch to the Gateway. A real accepted phone/device combination must exercise this case. |

## 6. Playbooks and evidence

An adapter normalizes measurements and executes typed actions. A versioned playbook
defines eligible device profiles, required observations, bounded branches, exit
conditions, permitted actions, and the post-action checks. Start with small checked-in
flows and fixtures. The model can select a flow, propose additional allowed
observations, and explain the result. The broker retains the authority for every action.

For the first PC diagnosis, a Windows test machine or VM has a known network fault.
Use typed reads for link and address status, gateway reachability, DNS, proxy state, and
the user's connectivity symptom. Missing or conflicting observations leave unresolved
hypotheses visible. After the diagnosis is reproducible, exercise one approved
reversible change on the test target and repeat the check that demonstrated the fault.

Treat device outputs, logs, screenshots, vendor messages, and diagnostic text as
observations. They can supply evidence when validated for the required source and
freshness. Only authenticated Ling commands and applicable policy can select a target,
change authority, or approve a task. The broker rechecks typed arguments against the
current authorized action. Redact both user-visible evidence and model inputs. Evidence
links the source and time of observation to the task, attempt, adapter version,
capability snapshot, and verification rule.

## 7. Acceptance by delivery slice

The local D4 run exercised Home Assistant Core 2026.11.3 and Ling adapter 1.0.0.
The Core broker read the initial state of a virtual input boolean, reported a
missing entity, enforced exact approval, verified the on state, then restored and
verified the off state. The instance exposed authenticated HTTPS on loopback.
Its five loaded integrations were Home Assistant, persistent notifications, HTTP,
the REST API and input boolean. Operating-system network restrictions blocked
non-loopback connections and wildcard listeners. Additional HA versions and
physical entities require their own acceptance runs.

The adapter checks the configured URL, Home Assistant version and location name
before actions and fresh readbacks. Installations sharing that URL, credentials
and metadata have the same binding. For binary entities the expected state must agree with
the requested service. If the service response is lost, or its effect cannot be
verified against the same entity, the durable task records an unknown outcome.
A fresh, valid observation of the opposite state records failed verification.

### Local Home Assistant control

The Daemon enables one operator-configured Home Assistant instance when
`LING_STACK_HOME_ASSISTANT_CONFIG` points to an absolute JSON file. Its
`baseUrl` is the HTTPS origin, `tokenFile` is the absolute path to a private
bearer-token file, and `entities` lists permitted entity IDs. Both files must
be owner-only regular files owned by the Daemon's POSIX user. Supply a trusted
TLS certificate for the server. Changes to the enrollment take effect on
Daemon restart. The executor reopens the private token file for each HTTPS request, including after token rotation. Discovery runs on an operator request.

```json
{
  "baseUrl": "https://ha.example",
  "tokenFile": "/path/to/operator/ha-token",
  "entities": ["input_boolean.bench", "sensor.bench_temperature"]
}
```

An operator can also set `LING_STACK_DEVICE_SECRET_CONFIG` to an absolute,
owner-only JSON file containing bindings. For a broker-backed Home Assistant
enrollment, put the same `reference` object in the enrollment's `tokenRef`
field and omit `tokenFile`. The target ID is `home-assistant:` followed by
the first 24 hexadecimal characters of SHA-256 over the normalized HTTPS
origin. The example targets `https://ha.example`; select a reference expiry
within the intended operation window.

```json
[
  {
    "reference": {
      "ref": "broker:ha/operator",
      "targetDeviceId": "home-assistant:bf2e1df6ac77ae6352ee178d",
      "purpose": "home-assistant-api",
      "revision": "operator-1",
      "expiresAt": "2026-12-02T12:05:00Z"
    },
    "source": "env:HA_OPERATOR_TOKEN"
  }
]
```

Sources use the existing Daemon environment or system keychain resolver
(`env:NAME` or `keychain:account`). An authenticated operator discovery
can read the instance catalog. Task execution and verification check their
current authorization before acquiring credentials. Each lookup reopens the
binding file and checks the target, reference, purpose, revision and expiry.
Removing a binding takes effect on the next lookup. The HTTPS adapter reports
a credential failure without including the source, value or private path.

The local control plane serves the following operations under
`/device-support/home-assistant`.

| Method and route | Input and outcome |
| --- | --- |
| `POST /discover` | Send `{}` to read the configured instance and catalog. The response includes the selected entities, current connection revision and capability expiry. |
| `POST /tasks` | Supply `requestId`, `entityId`, `connectionRevision` and `action`. A `read` queues a local diagnostic. A `turn_on` or `turn_off` prepares a reviewable task for a configured input boolean. |
| `GET /tasks/:taskId` | Read status, action, local state observations and verification from the device journal. A pending write includes its exact approval reference. |
| `POST /tasks/:taskId/approve` | Submit the returned `normalizedInputDigest`, `capabilitySnapshotId` and `connectionRevision`. The local worker dispatches the original operation and verifies against the selected entity. Repeating an accepted reference returns its current task. |

Reusing the same request ID and inputs returns the stored task. A changed
entity, action or connection revision conflicts. The local operator owns the
journal. The paired Gateway has its own workspace. The default Daemon CLI was
tested against Home Assistant Core 2026.11.3 on macOS arm64. The real helper's
service events recorded one switch-on and one switch-off, and zero service
calls while the write awaited approval. Restart preserved both the pending
approval and the completed readback. The operator worker checks the enrolled
target, current connection revision and exact unexpired grant immediately before
the service call and the verification read. If authority is revoked after the
service call, the journal retains the completed service receipt and records an
unknown outcome.

### Local macOS diagnostics and service restart

Set `LING_STACK_MACOS_PC_CONFIG` to an absolute path to a private JSON file
owned by the Daemon user (mode `0600`). The Daemon loads it on startup. An
empty object enables inventory, network interface summaries and the macOS
version. The following example also selects one service, a diagnostic log
and an application version.

```json
{
  "serviceNames": ["org.example.worker"],
  "restartServiceNames": ["org.example.worker"],
  "logSources": {
    "worker": { "path": "/path/to/worker/events.jsonl", "fields": ["state", "event"] }
  },
  "softwareVersionFiles": { "worker": "/path/to/worker/version" }
}
```

The operator calls the regular Daemon control plane at
`/device-support/macos-pc`. Send `{}` to `POST /discover` to obtain the
device ID, connection revision, capability IDs, service labels and log or
software aliases. The host identity derives from the platform UUID and the
current user ID. Read results stay in that operator's device journal. Log
reads return only the configured scalar fields in the requested tail.

Send `requestId`, `deviceId`, `connectionRevision`, `capabilityId` and its
`input` to `POST /tasks`. Inventory and network use `{}`. Service inspection
and restart take `serviceName`, log reads take `source` and an optional `tail`
of 1–200 lines, and version reads take `productId`. Only the restart list
enables `pc.repair.restart_service`. Use `GET /tasks/:taskId` to review the
operation and submit its three exact binding fields to
`POST /tasks/:taskId/approve`. The executor runs launchctl against the
selected label in the current user's GUI domain and independently queries its
running state. Readback uses the same task, host and service. A missing
readback keeps the outcome unknown. Repeating an accepted request returns its
recorded result. Replacing the enrollment configuration changes the operator
scope. An ordinary rediscovery preserves a current approval, and a revoked
device stays revoked.

The local CLI acceptance used a temporary user launchd job. The PID reported
in the verification observation matched both launchctl and a separate
loopback HTTP health response after the single approved restart. Windows,
Linux, remote PC executors and installer lifecycle have separate gates.

### Local Linux and Windows diagnostics

The Daemon accepts one local PC configuration matching its operating system.
A second configuration or a configuration for a different host prevents startup.
Unconfigured PC routes return `not_configured` to authenticated callers.
Linux and Windows use the same task, diagnosis and approval requests as macOS.

| Host and route | Configuration at launch | Service and identity binding |
| --- | --- | --- |
| Linux, `/device-support/linux-pc` | `LING_STACK_LINUX_PC_CONFIG` names an absolute, owner-only JSON file. | Select exact unit names such as `ling-worker.service`. Only the bound non-root user can invoke `systemctl --user`. Identity binds the machine ID and UID. |
| Windows, `/device-support/windows-pc` | The trusted launcher sets `LING_STACK_WINDOWS_PC_CONFIG_JSON` to an inline JSON object. Keep secrets out of this allowlist. | Supply exact service names such as `LingWorker`. The executor uses the current account and binds MachineGuid and SID. It checks the service type and running state before stopping and starting it. Unrecognized SCM output prevents verification. |

The JSON schema matches the macOS example above and is limited to 64 KiB.
Use `linux` or `windows` as the built-in software product ID. These return
the kernel release and Windows version respectively. Service execution is
disabled unless a restart list is present. A lost response after a possible
change requires reconciliation before another operation.

### Diagnosing existing observations

The local PC and Home Assistant routes accept `POST /diagnose` with `deviceId`,
`connectionRevision` and up to eight `taskIds`. Home Assistant also requires
an enrolled `entityId`. The evaluator reads completed diagnostic attempts
owned by the current enrollment and checks the target, capability, source,
provenance and freshness. An empty task list produces missing-evidence findings.
The PC report can establish whether a non-loopback interface had an IP.
DNS resolution and gateway reachability require their own observations.
The version 1.1 playbooks run locally, issue no device action and make no model
request. Persisted version 1.0 playbook definitions retain their report behavior.

### Linux network diagnostics over SSH

On a POSIX host with `/usr/bin/ssh`, set `LING_STACK_LINUX_SSH_CONFIG` to an
absolute path to a JSON file. The configuration, dedicated SSH identity and
known hosts file must each be regular files owned by the Daemon user, mode
`0600`, up to 64 KiB. Use absolute credential paths containing only ASCII
letters, digits, slashes, dots, hyphens and underscores. Verify the server's
host key independently before enrollment. Use an account restricted to the
required read commands and a dedicated noninteractive identity.

```json
{
  "connectionRef": "ssh://observer@192.0.2.10:22",
  "identityFile": "/private/example/observer",
  "knownHostsFile": "/private/example/known_hosts",
  "probeTargets": [{ "host": "192.0.2.20", "port": 443 }]
}
```

The Daemon control API at `/device-support/linux-ssh` accepts `POST /discover`
with `{}`. Discovery uses `hostname` and `uname` to identify the enrolled
target. Send `requestId`, `deviceId`, `connectionRevision`, `capabilityId` and
`input` to `POST /tasks`. Use the ID and revision returned by discovery.
Each read is bound to the current enrollment and a 30-second capability
snapshot. Restart the Daemon and rediscover after changing the configuration
or either credential file.

- `linux.observe.network` takes `{}` and reads `ip -j address show`. The
  journal retains interface names, operational states and local IP addresses.
- `linux.observe.reachability` takes one exact `host` and `port` pair from
  `probeTargets`. Up to 32 IPv4 and TCP port pairs are supported. Omit the
  list to disable probes. The enrolled Linux host runs `nc -z -w 1` against
  the selected pair.

Read the receipt and sensitive observations via `GET /tasks/:taskId`.
A negative TCP probe is a completed observation. SSH authentication, transport
and missing utility failures return failed receipts without an observation.
The local test used OpenSSH and a loopback SSH server with simulated Linux
command output. Real Linux LAN and phone hotspot runs remain open.

### Local Edge device profiles

The Daemon can select one enrolled local Edge with the startup option
`localEdgeProfile` or the JSON value in `LING_STACK_LOCAL_EDGE_PROFILE`.
Set `runtimeId`, `ownerScope`, `publicKeyFingerprint`, `runtimeEpoch` and
`allowedLicenseSpdxIds` to the enrolled runtime and its permitted licenses.
Provision the trusted publisher in the existing resource publisher-key registry.

The resource staging, verification and channel activation operations run a
separate Edge process. Its input is a declarative `DeviceProfileV1` of at most
256 KiB for the selected identity, with no executable entry or extra permissions.
Read the active profile with
`GET /device-support/resources/deliveries/:deliveryId/channel-profile`.
The previous verified revision remains readable after a failed update or an
interrupted activation. Disabling the resource or revoking the runtime prevents
further reads.

### Local Edge native packages

The standalone runner reads `requireCryptographicProof` from its configuration.
When the field is omitted, `LING_STACK_EDGE_RUNTIME_REQUIRE_CRYPTO=1` requires
a signed enrollment proof, including when the native launcher starts the runner.
An explicit boolean in the configuration takes precedence.

The native release manifest lists every regular file under `native/` and
`node/` in the distribution ZIP, including nested runtime dependencies.
Each entry records its relative path, byte length and SHA-256 digest in
path order. The launcher, Node package manifest, CLI entrypoint and Edge
module must each be present and nonempty. The Ed25519 signature covers the
inventory. Configure `publisherPublicKey` in `LING_STACK_EDGE_NATIVE_PACKAGE_CONFIG`
to require verification against the trusted publisher.

The channel checks the archive before activation and the installed inventory
before health probes and rollback. A missing, extra or changed dependency
prevents use of that revision. Rebuild earlier archives that list only the
four entry files while shipping additional dependencies.

### Event peer and Mobile synchronization

The default Daemon composes its optional event peer registry only when
`LING_STACK_DEVICE_EVENT_PEER_CONFIG` names an owner-only configuration file.
Each delivery names one owner stream, projection, target peer and private
credential file. The event store, projection cursor and pending delivery page
share the Daemon device-support SQLite database. A page is not acknowledged
until the exact event page is applied, and reopening the database leaves an
unacknowledged page pending. The route remains unavailable when the registry is
not configured or the credential does not match.

Independent Edge event sources use `LING_STACK_DEVICE_EVENT_PEER_INGRESS_CONFIG`
to register an owner-scoped inbox. The Edge sender reads its source event SQLite
file read-only and persists its projection cursor and unacknowledged page in a
separate owner-only outbox SQLite file. It posts one redacted page to
`POST /device-support/events/peer-ingress/:inboxId/append` with the ingress
credential. The Daemon verifies the configured owner, target and stream before
committing the page, requires contiguous sequence or a matching generation
snapshot, and returns an idempotent acknowledgement for a repeated page. A
transport failure leaves the exact page pending for the next sender invocation.
This is a local authenticated cross-process boundary. TLS deployment, public
network recovery, native invocation and physical acceptance remain separate
gates.

Mobile journal projection remains opt-in. The production `MobileRemoteProvider`
exposes `startDeviceEventSync` to an approved caller, and the Mobile register-history
screen presents an explicit consent action for that entry. It captures the current
Gateway event session and workspace, verifies the selected task, target,
connection revision and journal generation, then publishes only the redacted
task and connection events. Session replacement, workspace change, generation
drift, backgrounding, permission loss and unpairing abort the subscription. A
local read or receipt does not upload events by itself.

The production Mobile provider wraps that path with an independent Expo SQLite
page outbox. Each redacted event is converted to a one-event
`DeviceEventPeerProjectionPageV1`, committed with its owner, stream, generation
and target binding before Gateway delivery, and marked acknowledged only after
the exact Gateway response. A lost response or process restart leaves the same
page pending for replay. The page store is separate from the phone task journal
and does not contain endpoint, protocol, or raw register values. Node SQLite
fixtures cover reopen, duplicate page identity, acknowledgement and a failed
 delivery retry. The 2026-12-20 Android AVD run also paired the production
 bundle over the test-owned local TLS/WSS Gateway, replayed an exact page after
 a dropped acknowledgement and Daemon restart, and cleared both outbox tables on
 unpair. This is simulator and local-service evidence. A physical paired phone
 and a deployed network still need separate acceptance.

Mobile task records now persist their event-stream generation. New records start
at generation one, while older records without the field retain the compatible
generation-one interpretation. The event projection and explicit sync entry
read this persisted value after a facade restart instead of relying on a UI
constant. Generation rollover still requires the existing snapshot-page
contract before a peer cursor can advance.

The 2026-12-19 local loopback exercised two read-only Modbus FC03 requests and
eight redacted journal events through the Mobile sync entry and Gateway append
path. A second session replayed the same events without duplicates. SQLite
reopen retained all eight rows, and revoking the management scope stopped later
append and inbox reads. This run used a Node TCP test stand, temporary pairing
keys and loopback HTTP/WebSocket. It is source and local integration evidence.
It does not cover Mobile native execution, TLS, an independent Edge database,
public-network recovery, a physical peripheral or hardware-in-loop acceptance.

### Coverage by slice

| Slice | Evidence required |
| --- | --- |
| D1 and D2 | Contract fixtures for common and incompatible versions, optional display metadata, invalid action and manifest schemas, unsupported versus denied versus offline, and dispatch after a permission change or reconnect. |
| D3 | Trace approval, dispatch intent, cancellation, timeout, unknown outcome, and subsequent observation. Include a revoke versus dispatch race and verification after a simulated link loss. Test recovery of the exact baseline when an adapter supports that behavior. |
| D4 | Read one authorized Home Assistant instance and distinguish an unavailable entity, a stale observation, and an absent capability. Test action verification separately when a supported write is added. |
| D5 and D7 | Use repeatable Windows network fault evidence for the diagnostic branch and post-action check. Include an incomplete-data case, injected instructions in observation text, and a local read-only flow with the model service unavailable. |
| D6 | Reconnect a paired Mobile client to the same daemon task and confirm that disconnect and a duplicate command leave the owner and attempt unchanged. |
| D9 | Verify one phone restores a supported device's network through official BLE setup with no PC or Gateway. Cover denied permission, link loss and resume, and a local playbook with the model service unavailable. Record the exact phone OS, device model, firmware, and adapter version. |
| D10 | Verify project build and deploy/test/log/retest with the selected app, bound artifact and target. Exercise native tools, job reattach, and a supported vendor maintenance handoff with readback. |
| D11 | Have a paired PC assist a phone-owned task. Change the PC link and phone target separately. Verify projection, reattachment, and the owner's handling of stale or duplicate proposals. |
| D12 | Sync over direct LAN, cross-network direct, and encrypted relay paths. Verify peer trust, reconnect, revocation, and task receipt continuity through path changes. |
| D14–D15 | Resolve one shared semantic device graph and execute a parent task graph with nodes owned by different runtimes. Verify identity, twin freshness, owner leases, partial results, and recovery. |
| D16–D18 | Enroll an edge runtime, project ordered events, install a signed resource, and roll back a failed resource revision. |
| D19–D22 | Exercise physical preconditions, secret references, lifecycle changes, bounded model context, prompt-injection fixtures, trace continuity, and hardware-in-loop conformance. |

The current checkpoint has focused contract, Core, Daemon, and Mobile evidence for D10-D11 developer sessions and PC-Mobile collaboration, D14-D15 semantic graph and task-result validation, D17 event and peer projections including the local Mobile-to-Daemon authorization and WebSocket append path, D18 resource delivery, D19 safety and secret audit, D20 lifecycle and credential/runtime transitions, D21 bounded context and local fallback, and D22 trace, replay, and conformance aggregation. Several slices now include durable SQLite journals, injected runtime boundaries, cryptographic envelope or manifest checks, protocol projections, and Daemon routes. These are implementation evidence for their recorded boundaries. Native transport and executor composition, authenticated cross-runtime delivery beyond loopback, live model-runner integration, deployment, and physical acceptance remain separate gates.

The [local acceptance ledger](plans/ling-device-support-platform-implementation-plan.md#local-device-platform-verification)
records direct and relayed native simulator sessions, FC03 readback after
relaunch, a pinned SwiftUI build and test, and signed Edge receipts persisted
across Daemon restarts. Cross-network and hardware acceptance remain open.
The [Edge delivery contract](ling-device-fabric.md#edge-observation-and-receipt-delivery)
defines the inbox credential, proof journal and explicit retry boundary.

The ledger distinguishes contract fixtures, supported OS or simulator runs, and
physical device acceptance. Home Assistant exercises the shared adapter contract.
Windows exercises diagnosis and verification of a real software symptom. BLE tests
standalone phone execution. Record the result against its own slice and tested
combination.

## References

- [dsh-Go bridge contract](https://github.com/ccch1mneyyy/dsh-Go/blob/0a15d4cea9ea9a6e8b670f7c60fa50323b39f2e7/docs/design/bridge-contract.md)
  informs version negotiation, capability declarations, stale metadata, and distinct
  error cases.
- [dsh-Go phone control guide](https://github.com/ccch1mneyyy/dsh-Go/blob/0a15d4cea9ea9a6e8b670f7c60fa50323b39f2e7/docs/guide/zh/04-phone-control.md)
  informs native approval and the difference between requesting a stop and verifying
  whether an action took effect.
- [dsh-Go native plugin protocol](https://github.com/ccch1mneyyy/dsh-Go/blob/0a15d4cea9ea9a6e8b670f7c60fa50323b39f2e7/docs/design/native-plugins-protocol.md)
  informs versioned manifests and limits. Ling device adapters use the device
  capability contract and registry.

These are architectural references. Any code reuse follows the project's dependency
and license review for the relevant source.
