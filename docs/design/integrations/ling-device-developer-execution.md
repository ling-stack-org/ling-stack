# Ling Device Developer Execution and Connectivity

Status: approved design and acceptance criteria
Owner: Ling platform maintainers
Last verified: 2026-12-02 (Mobile Modbus TCP/BLE source slices, Ling Server control client, and cross-runtime receipt projection)
Document type: developer sessions, communication, and device workflows

Related documents:
[Device Support Platform](ling-device-support-platform.md) ·
[Runtime Contract](ling-device-support-platform-runtime-contract.md) ·
[Hardware Protocol Workbench](ling-hardware-protocol-workbench.md) ·
[Ling Server Connectivity](ling-server-connectivity.md) ·
[Ling Device Fabric](ling-device-fabric.md) ·
[Implementation Plan](plans/ling-device-support-platform-implementation-plan.md)

## 1. Device sessions

Ling offers a standard device session and a developer device session on PC and Mobile.
Both show the current target, the host that owns the device connection, the available
operations, and the verified outcome. The user chooses a session mode independently of
whether the phone or PC owns the task.

| Session | Operations | What the user sees |
| --- | --- | --- |
| Standard | Discover, diagnose, configure, recover through a supported interface, and verify. Use a versioned playbook or model-assisted planning. | Device status, proposed change, confirmation when required, and the result of the retest. |
| Developer | Add a project workspace, build and test, transfer verified build artifacts, deploy and manage authorized test apps, inspect logs and profiles, and use native developer or vendor tools. | Project and build details, active device identity, effective privileges, a native workbench where supported, and attempt history. |

The developer session binds the operator, target, owning host, project or app if
applicable, and current platform authorization. Its lifecycle follows the selected
device and its authorization. Ling shows the connection and the actual developer or
service identity before opening a native tool. Device authorization comes from the
target and host OS. For example, an Android debugging connection reports the granted
shell or development-build privileges and the capabilities they enable.

### 1.1 Developer workflow and native tools

- **Project work.** Edit source, select the SDK and build variant, build, test, and
  package using a compatible execution environment. The phone can handle supported
  project work locally and use an existing build service or a paired PC for toolchains
  it cannot run. Record the source revision, toolchain, build variant, and output digest.
- **Device work.** The model can drive the typed deployment, app launch, test, scoped log
  capture, result collection, and retest loop on the authorized target. A developer
  session can approve a concrete plan for one build and target, covering the named
  actions and parameters. Each dispatch still checks the specific action and current
  capability. A changed device, payload, or authorized scope needs a new decision.
- **Native workbench.** The developer can open an authorized SSH or Android developer
  terminal and use the privileges the device grants. Supported native tools can
  manage app data and package state, restart the device, or maintain the OS. A
  firmware workflow connects the user to the supported vendor tool, verifies model
  and package compatibility and trusted signing, preserves a recovery route, and
  records the installed version and boot or app health afterward. Terminal input and
  vendor maintenance controls belong to the operator. The task owner coordinates
  tool access and refreshes the device state after maintenance. The model can analyze
  a user-selected, redacted transcript and use the newly available typed capabilities.
- **Long-running work.** Build and test jobs on a PC or authorized build host retain job
  IDs, logs, and status after a client disconnect. A connected target can continue a job
  it has already accepted if its supported executor provides status and cancellation.
  On reattach, Ling reads the original job and records its actual state. Mobile-owned
  dispatch follows OS execution lifecycle and the device runtime contract.

Project processes run in their project environment. The device broker and native
maintenance tools hold their own target credentials and connection handles. A build
job contributes artifacts and test results through declared interfaces. The build
environment receives project credentials and access specific to the build. The broker
and workbench keep target access within the owning host's device execution boundary.
An operator selects the device and authorizes installation of the specific artifact.

## 2. Execution architecture

```mermaid
flowchart TB
  PC["Ling PC"]
  Phone["Ling Mobile"]
  Cloud["Configured model service"]
  Shared["Shared device schemas, task rules, playbooks and fixtures"]

  subgraph Desk["PC host"]
    Gateway["Remote Gateway and signed sync"]
    Daemon["Daemon task owner and journal"]
    Pi["Runner-Pi / project workspace"]
    PBroker["PC capability broker"]
    PNative["Operator's native tools"]
    Gateway <-->|"PC task state or collaboration messages"| Daemon
    Daemon --> Pi
    Daemon --> PBroker
  end

  subgraph Handset["Mobile host"]
    Task["Mobile task owner and journal"]
    Planner["Mobile planning loop and local playbooks"]
    MBroker["Mobile capability broker"]
    MNative["Operator's supported native tools"]
    Task --> Planner
    Task --> MBroker
  end

  PC --> Daemon
  PC --> PNative
  Phone --> MNative
  Phone <-->|"Authenticated remote session"| Gateway
  Phone <-->|"Phone-owned task controls and state"| Task
  Pi <-->|"Model turns"| Cloud
  Planner <-->|"Model turns"| Cloud
  Shared -.-> Daemon
  Shared -.-> Task
  PBroker --> PAdapters["PC adapters and transport"]
  MBroker --> MAdapters["Mobile adapters and native transport"]
  PAdapters --> Target["Selected external device or target-side executor"]
  MAdapters --> Target
  PNative --> Target
  MNative --> Target
```

| Placement | Planning and project work | Device execution and journal |
| --- | --- | --- |
| Phone alone | Mobile planning loop calls the configured model service. Supported local playbooks also work offline. | Phone broker and adapter, using the phone's connection. |
| PC owns the device connection | Daemon and Runner-Pi. Paired Mobile can initiate eligible actions and follow the task through the Gateway. | Daemon broker and adapter, using the PC's connection. |
| Remote PC helps the phone | PC can plan, build, or analyze evidence. The same task can also use the phone's configured model provider. | Phone broker and adapter. The PC receives a projection of the phone-owned task. |

Reuse the target, capability, plan, action, approval, journal, and evidence schemas.
Keep portable decision and state-transition logic in shared TypeScript where both
hosts can run it. Keep USB and BLE bridges, platform credential stores, system dialogs,
and process/toolchain launching native to the execution host. Runner-Pi is the current
PC project runtime. The Mobile loop consumes the shared tool and task contracts and
can run supported workflows with its own model connection and local adapter.

Bundle native transport modules in the platform build. Versioned playbooks, profiles,
and data-only manifests can be installed or updated against a declared contract range.
A shared logic fix must pass the same behavior fixtures on both hosts and ship in
their respective builds. Availability depends on the installed adapter version, the
OS, and the actual target interface. Publish compatibility and acceptance for each
phone OS, target firmware, and transport combination.

#### Mobile transport bridge contract

The phone task owner calls a typed bridge defined in
[`apps/mobile/src/device/mobile-device-transport-bridge.ts`](../../../apps/mobile/src/device/mobile-device-transport-bridge.ts).
The bridge is a platform boundary, not a second task owner:

| Operation | Contract | State responsibility |
| --- | --- | --- |
| `connect(binding)` | Opens the selected BLE, USB, LAN, or local-bridge path and returns a connected state with the exact `connectionRevision`. | The facade records connecting, connected, or failed and rejects a revision mismatch. |
| `execute(action, binding)` | Receives a capability action plus the selected binding. Native code performs only the typed operation; it does not decide approval or target selection. | The facade writes dispatch intent before calling the bridge, then records accepted, completed, rejected, or unknown receipts. |
| `verify(action, receipt, binding)` | Reads the declared target state through the same binding and returns typed observations. | The facade keeps verification separate from the action receipt and records verified, failed, or not-evaluable outcomes. |
| `disconnect(binding)` | Releases the native handle when the app suspends or the task disconnects. | An interrupted executing or verifying attempt becomes `unknown`; resume must reauthorize and revalidate before another write. |

Bridge selection uses a binding-aware factory. The factory is allowed to reject an
unsupported protocol or host path before a connection attempt. Each invocation carries
the endpoint and connection revision so a native implementation cannot accidentally
reuse a handle for a different target. Credentials, OS prompts, and raw protocol
payloads remain inside the native adapter; the journal stores only typed results and
redacted details. The contract is implemented and fixture-tested in the Mobile
facade. The Mobile Modbus TCP bridge additionally pins the target, endpoint, and
connection revision before delegating typed operations to a platform adapter. Native
BLE, USB, LAN socket, and local-bridge modules still require platform and physical
acceptance.

### 2.1 Explicit execution context

The target can be physically separate from both the planner and the host running the
adapter. Each proposal identifies its context by kind. A PC build action uses a
project workspace ID and PC host ID. A device action uses the external device ID and
the selected execution host ID. Observations carry their own subject, source, and
timestamp. The conversation UI displays them next to the corresponding result.

| Context shown in the UI | Example | Authority |
| --- | --- | --- |
| Project workspace | PC checkout of the head-unit app | PC project executor and project policy |
| Execution host | Phone connected to the head unit | Mobile broker and local device authorization |
| External target | The selected Android head unit | Target identity, transport session, and capability snapshot |
| Planner | PC Runner-Pi or configured Mobile model | Propose the next step and interpret eligible evidence |

An action also binds the task ID, capability/schema version, connection revision,
app or artifact when applicable, and current approval. If a model is moved to a
different host, the task owner and target stay attached to the existing journal.
When a target enters reboot or recovery, match the new connection to the verified
device and supported transition. If identity cannot be verified, resolve it with the
operator before a new action. A new owner starts a linked task after any uncertain
attempt is reconciled. See the [Runtime Contract](ling-device-support-platform-runtime-contract.md).

### 2.2 PC-assisted phone execution

```mermaid
sequenceDiagram
  actor U as User at phone
  participant M as Mobile task owner
  participant P as PC Gateway and Runner-Pi
  participant T as Selected external device
  U->>M: Select target and pair the device
  M->>T: Verify identity and read capabilities
  M->>P: Share task reference and authorized observations
  P->>P: Plan, analyze evidence or build in PC workspace
  P-->>M: Return typed proposal and artifact reference
  M->>M: Resolve target, verify artifact and check capability
  M->>U: Show target, change and expected check
  U->>M: Approve the action or concrete plan
  M->>T: Dispatch through the phone adapter
  T-->>M: Return action result
  M->>T: Read back the target state
  M-->>P: Sync receipt, verification and evidence
  M-->>U: Show verified or outstanding outcome
```

PC assistance is an explicit, revocable collaboration binding for the phone-owned
task. It authorizes selected evidence, proposals, and build-asset transfer between
paired peers. The phone intersects a proposal with its local capabilities and
approval. It downloads a build artifact only for the selected task and checks its
digest, app identity, and signing metadata before deployment. A transport receipt
confirms message delivery. The PC-Mobile transport envelope signs the collaboration,
task target, sender and recipient roles, peer epochs, nonce, and sequence before the
message reaches the collaboration manager. The task journal provides the device
outcome.

If the PC drops offline, the phone can continue with locally available prerequisites
or mark the specific missing build or analysis step as pending. If the phone loses its
device link after dispatch, it rechecks the target on resume. The PC displays the last
confirmed state until the phone publishes a new receipt or observation.

#### Example: Modbus TCP diagnosis

1. On site, select the meter and its profile in Ling Mobile. The phone opens the
   Modbus TCP socket over site Wi-Fi, reads a known register, and records the trace
   in its journal. The registered diagnosis can run with the PC unavailable.
2. If a remote PC assists, Mobile shares the selected trace and profile revision
   through the paired peer channel. The PC compares the decoded reading with the
   vendor map and returns a proposed check or setting change. It does not need a
   route to the meter.
3. Mobile revalidates its target and checks authorization. It applies an approved
   change on its own socket, reads back the result, and syncs the receipt when the
   peer link is available. If the device link drops after dispatch, Mobile resumes
   from its journal and checks the meter before any further write.

[Modbus TCP connection and acceptance](ling-hardware-protocol-workbench.md#33-modbus-tcp-over-a-local-network)

## 3. Communication design

### 3.1 Phone and PC

Ling Server provides first-party enrollment, presence, signaling, and STUN/TURN.
Paired phones and PCs carry the Ling application protocol over an authenticated
WebRTC DataChannel. A direct ICE route carries data when available. The
installation's TURN relay is the fallback. D6 adds the PC-owned task facade.
D11 carries scoped proposals and evidence for phone-owned tasks.
[Mobile Remote Access design](mobile-remote-access-detailed-design.md) ·
[Ling Server design](ling-server-connectivity.md)

```mermaid
flowchart LR
  Phone["Ling Mobile"]
  Gateway["PC Remote Gateway"]
  Server["Ling Server signaling, STUN and TURN"]
  Phone <-->|"HTTPS/WSS signaling"| Server
  Gateway <-->|"HTTPS/WSS signaling"| Server
  Phone <-->|"1. Authenticated LAN path"| Gateway
  Phone <-->|"2. Authenticated cross-network direct path"| Gateway
  Phone <-->|"3. End-to-end encrypted relay traffic"| Server
  Server <-->|"3. End-to-end encrypted relay traffic"| Gateway
```

| Responsibility | Design |
| --- | --- |
| Pairing and endpoint authentication | Keep local PC confirmation and pinned Ling peer identity. Authenticate both peers before accepting application messages. Bind a relayed channel to the same peer keys as a direct channel. |
| Signaling and presence | Peers register outbound and exchange signed negotiation messages. Presence carries a last-seen time. The server issues expiring TURN credentials for an eligible relay attempt. |
| Path selection and fallback | Reuse a reachable authenticated LAN path. Try authenticated internet direct connectivity with bounded traversal attempts. Use the encrypted relay when the direct path is unavailable. Reauthenticate route changes and measure fallback and reconnect time. |
| Sync and resume | The owner publishes ordered events and durable receipts. A client resumes from its last observed revision or loads a current snapshot if history has expired. A duplicate action reference returns its recorded disposition. |
| Data and operations | Ling Server handles online and routing metadata, relay traffic and resource quotas. Private keys, target credentials and conversation, command and artifact plaintext stay at the participating endpoints. Track route choice, failures and capacity using redacted metadata. |

The signed PC-Mobile runtime injects a peer channel with two operations: send an
envelope and register an inbound envelope listener. Connecting registers the
listener before flushing the durable outbox. Disconnecting or replacing a route
removes the old listener and advances a channel revision, so delayed frames from
the previous LAN, direct, or relay path cannot update the collaboration. Every
inbound frame still passes the collaboration, target, epoch, nonce, sequence, and
signature checks before the local journal changes. This is the boundary used by
native WebRTC or relay clients; the injected channel test covers delivery,
offline queueing, reconnect replay, and stale-route fencing.

```mermaid
sequenceDiagram
  participant M as Paired Mobile
  participant S as Ling Server
  participant P as PC Gateway
  M->>S: Register outbound and request the paired endpoint
  P->>S: Register outbound
  S-->>M: Forward signed negotiation messages
  S-->>P: Forward signed negotiation messages
  alt Authenticated LAN or cross-network path is reachable
    M->>P: Establish an authenticated peer channel
  else Network requires relay
    M->>S: Request TURN credentials for the paired peer
    S-->>M: Issue expiring relay credentials
    S-->>P: Issue expiring relay credentials
    M<<->>P: Establish DataChannel through TURN
  end
  Note over M,P: Peers verify paired identity before accepting signed messages
  M->>P: Exchange conversation and task cursors
  P-->>M: Resume PC-owned events or snapshot
  M-->>P: Resume shared Mobile-owned task state
```

The Gateway checks the pairing and the authenticated peer channel before accepting
application messages. TURN/TLS supports relay transport when UDP from the client is
unavailable. Endpoints enforce peer revocation on the active path. Ling Server
controls new relay admission and bounds the lifetime of existing allocations.

Local execution and an already established direct peer route can work during a Ling
Server outage. Remote reachability across networks depends on an available direct or
relay path. Release acceptance includes pair/revoke, peer identity change, NAT and
relay fallback, reconnect on a network change, and route migration during a live task.
Conversation and device-task updates use the same reachability layer while retaining
their own permissions, event sequence, and owner.

### 3.2 Execution host to external device

Ling-to-Ling pairing and target authorization are distinct connections. A target
pairing QR can carry a connection hint, public fingerprint and account hint when
supported. The user checks the fingerprint against a trusted device display or record.
The adapter establishes the actual protocol session. Passwords and private keys are
entered or stored in the host's protected credential path.

| Target path | Phone-owned task | PC-owned task |
| --- | --- | --- |
| Linux over local network or phone hotspot | Native SSH on a reachable address with host key verification. Confirm that the hotspot permits the phone to reach its client. | SSH from the PC when it has its own route and credentials. |
| Modbus TCP over site LAN | Android or iPhone opens a local socket to the selected endpoint and Unit Identifier. The phone owns the journal and readback. | The Daemon uses its own route to the target for a separate PC-owned task. |
| Android head unit over network | Device-supported, authorized ADB where the phone adapter and network allow it. APK installation via the head-unit installer is also available on supporting firmware. | PC uses authorized network ADB or shares a validated package with the phone. |
| USB to Android target | Android needs USB host support, a data-capable cable, user permission, and native adapter support. iOS support depends on an available and authorized accessory interface. | USB ADB or vendor tooling on a supported PC OS, drivers, and target. |
| BLE or vendor/household peripheral | Native transport plus a matching GATT, Matter, Home Assistant, or vendor adapter as appropriate. | A matching local protocol or bridge when reachable from the PC. |
| Vendor maintenance and recovery | Use the vendor's documented phone/target maintenance flow for supported equipment. | User operates the supported vendor tool with the device physically reachable from that PC. |

Resolve a wired target against the
[connection and protocol matrix](ling-hardware-protocol-workbench.md#5-connection-and-protocol-matrix).
For example, a USB-C serial adapter to an RS-485 meter selects Modbus RTU. A
USB-C Ethernet adapter that gives the phone an IP route to a Modbus TCP meter
uses the same protocol adapter as Wi-Fi. In both cases the phone task owns the
selected connection and retains the result if the paired PC disconnects.

The model connection is a third path. When an internet connection changes during
hotspot, USB, or CarPlay setup, the phone retains the device task and can finish
supported local checks. Resume model and peer sync separately when their paths return.

## 4. Case flow: Linux device with Wi-Fi trouble

A local SSH check from a Mac reached the device and obtained wireless association,
DHCP, route and journal evidence. The journal showed a `WRONG_KEY` event and four
handshake failures followed by a successful association two seconds later. This is
evidence of an intermittent failure sequence. Its cause, phone-to-hotspot-client
SSH reachability, and real Mobile execution still require verification.

```mermaid
flowchart TD
  Start["Linux cannot join the intended Wi-Fi"]
  Alt{"Can the phone reach the device?"}
  Route["Try a known-good hotspot or LAN"]
  Pair["Confirm device identity and authorize SSH"]
  Report["User supplies evidence from an authorized local console"]
  Owner{"Does PC assist?"}
  Local["Mobile interprets locally or calls its model"]
  PC["PC analyzes the shared evidence or proposes a step"]
  Read["Phone collects link, IP, route, DNS and recent Wi-Fi events"]
  Change{"Supported action over a verified route?"}
  Repair["Approve, record baseline and apply on owning host"]
  Verify["Verify association, DHCP, route, DNS and the original symptom"]
  Record["Record verified outcome or the next unresolved check"]
  Start --> Alt
  Alt -->|"Yes"| Pair
  Alt -->|"Alternate route is available"| Route --> Alt
  Alt -->|"Local console only"| Report --> Owner
  Alt -->|"Device is unreachable"| Record
  Pair --> Read --> Owner
  Owner -->|"Phone only"| Local --> Change
  Owner -->|"PC assists"| PC --> Change
  Change -->|"Yes"| Repair --> Verify --> Record
  Change -->|"Diagnostics only"| Record
```

Compare known-good hotspot behavior with the intended network. Association failures,
failure to obtain an IP address, and DNS failures point to different observations.
For a configuration change affecting the active route, use the runtime contract's
alternate verified path or target-side restoration mechanism. After reconnect, read the
original target identity and retest access. In the remote assistance variant the phone
maintains the SSH session and applies the accepted action. If the PC has its own
verified connection to the Linux device, the user can select it as the owner at
task creation.

## 5. Case flow: install DiPlay on an older head unit

DiPlay v0.2.22 is a public-preview Android APK for a compatible head unit, with
Android 7.0+ as the stated minimum. Installing and configuring the APK supplies the
CarPlay receiver. The normal wireless or USB connection uses the iPhone and DiPlay.
The head-unit package installer is the baseline installation route. Authorized ADB is
an option for package deployment and development diagnostics when supported. Model,
Android/DiLink firmware, and iOS compatibility must be established on the combination
being used. Upstream wired and wireless evidence differs by device.
[Install guide](https://github.com/shihabal3amri/DiPlay/blob/v0.2.22/docs/INSTALL.md) ·
[Compatibility](https://github.com/shihabal3amri/DiPlay/blob/v0.2.22/docs/COMPATIBILITY.md)

```mermaid
flowchart TD
  Begin["Identify the parked head unit, firmware and iPhone"]
  Fit{"Compatible APK and supported install path?"}
  Mode{"Phone only or remote PC assistance?"}
  Mobile["Phone selects the upstream release and stages it for the car"]
  PC["PC checks release or builds an authorized test artifact"]
  Stage["Phone verifies the package and stages supported install"]
  Install["Install or update on head unit and check package and version"]
  Connect["Grant needed app permissions and start USB or wireless CarPlay"]
  Test{"Picture, touch, audio and reconnect verified?"}
  Logs["Collect DiPlay report and isolate installation or connection issue"]
  Recovery["Retest a verified change or use the documented return path"]
  Finish["Record tested combination, evidence and result"]
  Other["Report incompatibility or use a supported alternative"]
  Begin --> Fit
  Fit -->|"Yes"| Mode
  Fit -->|"No"| Other
  Mode -->|"Phone only"| Mobile --> Stage
  Mode -->|"PC assists"| PC --> Stage
  Stage --> Install --> Connect --> Test
  Test -->|"Yes"| Finish
  Test -->|"Incomplete"| Logs --> Recovery --> Finish
```

1. **Prepare.** Record head-unit model, Android and firmware version, supported
   package installer, iPhone/iOS version, and a matching wired or wireless path.
   Preserve relevant app settings or reports where export is supported. Obtain the
   release from the upstream source and record the package, artifact digest and
   signing information. Establish signing continuity for an in-place update.
2. **Install.** With only a phone, Ling can stage the APK through a supported local
   transfer or guide installation on the head-unit screen. A phone with a verified
   native ADB route can deploy via the adapter. With a remote PC, it can prepare
   the release or build a test APK, send it with its manifest, and inspect logs.
   The phone and the user at the car complete the installation if the phone owns
   the device connection. If the PC is physically connected to the head unit and
   owns the task, its authorized adapter can install the artifact.
3. **Configure and verify.** Finish the permissions and pairing on the head unit and
   iPhone. Verify that CarPlay starts, displays a picture, accepts touch, routes audio,
   and reconnects using the selected backend. Log the last verified stage if the
   phone switches networks or the control connection drops during setup.
4. **Diagnose and recover.** Read the exported DiPlay report or scoped app logs when
   authorized, matching evidence to the installed version. Distinguish package
   installation, Bluetooth/Wi-Fi or USB setup, projection, and media failures. Apply
   a supported adjustment and repeat the failing check, or use the documented
   uninstall/settings restore path and retest the original projection setup.
   Record what the user verified at the car.

The iPhone can serve as both Ling's control surface and the CarPlay endpoint.
An Android phone can host Ling's developer adapter, with an iPhone still needed to
test CarPlay. Vehicle acceptance records the exact OS, head unit, connection backend,
and release. DiPlay remains an independently installed project. Bundling or modifying
it requires dependency and license review.

## 6. Acceptance and delivery evidence

Record host OS and app build, target model and firmware, transport, adapter and contract
versions, initiating client, owner, action attempts, artifact digest where relevant,
before/after observations, and verification outcome. Record whether a case was run
against a fixture, simulator, or physical target. For assisted tasks include which
data and artifacts the user shared and the connected peer.

| Slice | Evidence |
| --- | --- |
| [D8](plans/ling-device-support-platform-implementation-plan.md#d8-additional-ecosystems) | Linux SSH and Android adapters report actual support. Verify a Linux diagnosis and a parked-vehicle DiPlay installation and retest on recorded combinations. |
| [D9](plans/ling-device-support-platform-implementation-plan.md#d9-standalone-mobile-execution) | Real phone and target complete the official BLE recovery case and resume after interruption. Android and iPhone each verify direct Modbus TCP on site Wi-Fi. Other transports keep their own physical-device runs. |
| [D10](plans/ling-device-support-platform-implementation-plan.md#d10-developer-device-sessions) | Verify the install/test/log/retest loop for an authorized app, the user's native-tool session, job reattach, and the supported vendor maintenance receipt. Exercise injected device text, target mismatch, and loss of authorization. |
| [D11](plans/ling-device-support-platform-implementation-plan.md#d11-pc-assisted-mobile-execution) | PC submits analysis or a build for a phone-owned task. Link loss, duplicate proposals, and a different attached target preserve the owner and recorded attempts. |
| [D12](plans/ling-device-support-platform-implementation-plan.md#d12-ling-server-connectivity) | Paired peers sync over LAN, direct internet and encrypted relay. Test relay fallback, route switch, resync and revoke using the same task, sequence and authorization model. |
| [D13](plans/ling-device-support-platform-implementation-plan.md#d13-hardware-protocol-development-and-debugging) | Keep separate bench records for Modbus RTU and TCP. Capture and replay traces, verify a live change, and register the verified adapters for standard sessions. |
| [D14–D22](plans/ling-device-support-platform-implementation-plan.md#d14-semantic-device-graph-and-twin) | Connect semantic device state, cross-device task graphs, edge runtimes, event streams, signed resources, safety, fleet lifecycle, model context, and conformance evidence. |
