# Rust runtime architecture for Ling

- **Status** — Proposed, unscheduled. The TypeScript Daemon and Electron remain the delivery baseline.
- **Owners** — Platform, runtime and client maintainers
- **Source baseline** — `7e28691a6`, reviewed on 2026-12-14
- **Related** — [Decision record](../../adr/0002-rust-runtime-ownership.md) · [Migration plan](plans/rust-runtime-migration.md) · [Implementation status](../governance/implementation-status.md)

A workspace should keep the same conversations, pending approvals and running tasks
when a user reconnects from a different client or upgrades Ling. The proposed design
puts the workspace kernel and storage in a Rust Daemon. Web and Desktop share React,
Mobile uses a separate authenticated gateway, and Pi can keep using Node.js.
Replacing Electron with Tauri is an independent decision.

The first useful test is whether both implementations make the same Run decisions
on the same inputs. The [first migration step](plans/rust-runtime-migration.md#first-change)
requires no live data, provider access or change of workspace owner.

## What changes

| Boundary | Source baseline | Proposed destination |
| --- | --- | --- |
| Workspace | [Core](../../../packages/core/src) and [Daemon](../../../packages/daemon/src) share state machines, storage, supervision and orchestration. | One Daemon process hosts Rust kernel and storage modules. One runtime owns each workspace. |
| Clients | Web, Electron and CLI use the local service. CLI retains its own request layer. Mobile has a separate restricted protocol. | Keep client contracts stable. Migrate CLI or Desktop independently. Retain the React Native client and the Mobile permission boundary. |
| Execution | The [default runner registry](../../../packages/daemon/src/index.ts) embeds [Pi](../../../packages/runner-pi/src/adapter.ts). Native helpers already handle selected operations such as [image processing](../../../packages/daemon/src/runtime/adapters/native-image-sanitizer.ts). | The Daemon supervises a Node worker for Pi and uses existing native protocols where appropriate. Each adapter must demonstrate its capabilities. |
| Distribution | Desktop packages the service and supports [on-demand native plugins](../integrations/plugin-independent-packaging.md). | Version the runtime, worker and client compatibility together. Preserve independent plugin installation, verification and rollback. |

The [current architecture](../../architecture.md) and [platform contract](platform-architecture.md)
remain authoritative for shipped behavior. This proposal changes no API, permission,
database format, installer or support commitment.

## Why evaluate Rust

Rust enums can express legal state and event combinations. Ownership types can
tie a worker handle or an open transaction to the scope that must release it.
These properties are useful for a long-running supervisor that handles concurrent
cancellation, restarts and process cleanup. They leave durable ordering, crash
recovery and authorization to the application.

Compare the candidate with improving the existing TypeScript service and moving
only expensive or isolated operations into native helpers. That approach keeps
in-process Pi calls and avoids an additional worker protocol. A broader migration
needs a measured improvement or a demonstrated reliability benefit that justifies
maintaining both toolchains. Remote model latency is outside this comparison.

## Runtime and trust boundaries

The shaded group runs in one Rust Daemon process. Its three entry points
share the kernel while enforcing different caller permissions.

```mermaid
flowchart TB
    Local["Web · Desktop · CLI"] -->|Loopback HTTP, SSE and local RPC| LocalAPI
    Controller["IDE or controller"] -->|Scoped JSON-RPC| AppServer
    Phone["Paired phone"] -->|Device authentication| Remote
    subgraph Daemon[" "]
        LocalAPI["Local API"] --> Kernel
        AppServer["App Server"] --> Kernel
        Remote["Opt-in Remote Gateway"] -->|Allowlisted commands| Kernel
        Kernel["Rust kernel and runtime supervisor"] --> Storage["Transactional storage"]
        Kernel --> Host["Execution policy and adapter lifecycle"]
    end
    Storage --> Data[("Workspace SQLite, session logs and artifacts")]
    Host <-->|Private versioned IPC| Pi["Node worker with Pi"]
    Host <-->|Capability-specific protocols| Native["Provider, tool and native adapters"]
```

**Kernel.** Own workspace and conversation identity, teammates, scoped memory, task
and workflow transitions, approvals, leases, budgets, audit and recovery. A Run is
one execution. A WorkUnit tracks the durable work and an Attempt identifies a
particular owner of that execution. A runner finishing does not by itself satisfy
workflow completion or Goal acceptance. See [Runtime Supervisor](runtime-supervisor.md)
and [State Machines and Recovery](state-machine-recovery.md).

**Daemon.** Authenticate each entry point, resolve scope, admit work, supervise
workers and publish committed changes. Keep local APIs on loopback. Preserve the
existing [App Server](ling-app-server.md) transport, authorization and subscription
contracts. A caller cannot gain additional rights by switching protocols.

**Storage.** Keep transactions and synchronous snapshots inside the owner. Expose
operations such as committing a conversation send or claiming a queued attempt.
A remote proxy for each method of [RunStore](../../../packages/core/src/run-types.ts)
would split callbacks and transaction lifetimes across processes. Keep the
[SQLite store](../../../packages/core/src/storage/sqlite-run-store.ts) and its
callers together until a whole operation can move.

**Source layout.** Start with a small Cargo workspace under `crates/` for the new
runtime, alongside the existing pnpm workspace. Keep pure decisions in `ling-kernel`,
persistence in `ling-storage` and transport and supervision in `ling-daemon`.
These are candidate module boundaries. Split crates only when dependencies require
it. Existing native helpers can retain their build and release contracts. Evaluate
Tokio, Axum and Serde against cancellation, streaming, wire compatibility and
packaging requirements before selecting dependencies.

## How a command crosses the boundary

1. The entry point authenticates the caller and binds the workspace, actor and request
   identity. The kernel validates the applicable permissions and current revision.
2. The owner commits the business change and its durable dispatch or replay evidence
   within the operation's existing transaction boundary. A retry must match the
   original request identity and content. A conflicting reuse fails.
3. The supervisor claims work and captures the Run, WorkUnit, Attempt, runtime
   instance and fencing token. It gives the worker only the input and capabilities
   granted for this invocation.
4. A tool request returns to the Host for scope, policy, approval and current-owner
   checks before any effect. The Host records the outcome and publishes the allowed
   projection. A late worker callback cannot attach itself to a successor Attempt.
5. On disconnect, clients resume from committed evidence. On worker failure, the
   Host reconciles the recorded effect before deciding whether retry is safe.

### Protocol compatibility

Keep the [public contracts](contracts-api-client.md) and existing TypeScript client
entry points during migration. For each migrated operation, capture reviewed request,
response, error and event fixtures. Exercise both encoders and decoders against them.
Test omitted versus null fields, unknown variants, integer precision, ordering,
redaction and the exact bytes used for signatures or fingerprints. Reject unknown
authority-bearing fields or versions where the contract requires it. Additive
display metadata follows the existing client compatibility rules.

Keep HTTP status and error codes, SSE ordering and reconnect behavior, local RPC
and App Server JSON-RPC semantics distinct. For [App Server replay](../../../packages/daemon/src/server/app-server-replay.ts),
validate the store, authorization, recovery epoch and subscription subject. Return
`snapshot_required` for an unavailable cursor. Reauthorize subscriptions before
returning a fresh snapshot. A cursor never grants access.

### Pi and extension workers

Use a private child-process channel with a version and capability handshake. Bound
frame size, pending requests, event buffering and deadlines. Correlate requests,
cancellation and terminal replies with the original execution identity. Reject an
incompatible worker before dispatch. On timeout or pipe loss, stop accepting its
callbacks, reconcile open operations and reap the owned process tree.

Preserve [Pi session restoration](../../../packages/runner-pi/src/adapter.ts), tool
approval waits, input requests, usage accounting, cancellation and result evidence.
Check the [captured execution owner](../../../packages/daemon/src/features/runs/run-callback-ownership.ts)
on each privileged callback. Keep secrets under [Host policy](secrets-keychain.md).
Use scoped provider access and redact logs. A separate process alone provides no
sandbox. A worker receives no direct workspace store or general Daemon credentials.

Runner selection, MCP tools, skill templates and installable plugins retain their
[distinct roles](core-tools-runtime-boundary.md). The worker interface is private.
An external plugin API or a new trust model requires its own review.

## Phone-to-PC continuity

Consider a phone sending a comment while the PC is online. The PC commits it, then
the connection drops before the phone receives the reply.

1. The paired phone reconnects through the [Remote Gateway](../integrations/mobile-remote-access.md).
   The gateway checks device authorization again. Revoked devices lose access.
2. An authorized retry within the retry window carries the same command identity
   and body. The PC returns the matching result. The
   [send transaction](../../../packages/core/src/storage/sqlite/remote-access-store.ts)
   covers receipt, message and dispatch intent together, preventing a second message
   or independent dispatch intent.
3. The [projection worker](../../../packages/daemon/src/features/remote-access/projection-outbox-worker.ts)
   acknowledges publication after sending. Interrupted publication can repeat.
   The client reconciles by stable identity and refreshes an authorized snapshot
   when stream continuity is lost. Local and remote views converge on the PC history.

Keep the current [Mobile authority ceiling](../../../packages/core/src/remote-access-types.ts).
A conversation comment can receive an AI reply. It cannot call tools, start a
workflow or make an execution proposal. Mobile has no general local API or App Server
grant. Preserving this path is required even while Mobile product acceptance remains open.

In the separate [Device Fabric proposal](../integrations/ling-device-fabric.md), a
coordinator owns the task graph. Each execution host keeps its own credentials,
leases, local permission checks and evidence. For example, a Mac could request
verification from an authorized Windows host and receive a result tied to the
reviewed revision. Each host owns its own store. [Ling Server](../integrations/ling-server-connectivity.md)
can provide enrollment, signaling and relay. A transport connection cannot authorize
a task. Cross-host execution and cross-network acceptance remain separate work.

## Desktop and background operation

Retain the [shared Web build and narrow native bridge](../clients/desktop-shell.md).
Keep window management, file pickers, native prompts and OS integration in the
shell. Business commands go through the same Daemon as Web and CLI.

The [Desktop lifecycle](../../../apps/desktop/main/daemon-lifecycle.ts) distinguishes
a child started by Desktop from a reused service. Preserve that distinction.
For a future explicitly enabled background service, closing a window detaches the
client and work continues. An authorized service stop drains or checkpoints work.
Desktop must never terminate a reused service on quit. Reopening a client reloads
durable state after a runtime identity change.

Tauri 2 is a candidate for the shell. System WebViews must be tested against the
[embedded browser](../../../apps/desktop/main/browser/manager.ts), including profile
isolation, tab-scoped CDP, MV3, WebMCP, downloads, user takeover and Computer Use
preview windows. Keep untrusted pages isolated from native capabilities. If a
separate Chromium host is necessary, include its resource, update and packaging
costs in the comparison. Retain Electron if capability or isolation checks fail.

Preserve catalog and package verification, user-level cache management, Desktop
verification before native startup, and per-workspace enablement, approval and
audit. Measure the complete installation, including the Node worker and selected
plugins. [Desktop acceptance](../../release/desktop.md) remains platform-specific.

## Ownership transfer and rollback

The unit of cutover is a complete workspace runtime. An offline comparison can
use a sanitized copy or immutable inputs. Only the current owner may publish
events, recover work, contact providers or execute tools for the live workspace.

1. **Prepare.** Verify supported schema, client, worker and plugin versions. Stop
   admission, drain active work or persist recoverable checkpoints, and account
   for pending approvals and external effects. Take a consistent SQLite backup
   with matching session files and artifacts. Verify it on an isolated copy.
2. **Transfer.** Stop the previous supervisor and release its lease. Acquire the
   same [workspace ownership mechanism](../../../packages/daemon/src/runtime/workspace-runtime-owner.ts)
   before recovery. Hold `BEGIN IMMEDIATE` on the fixed `runtime.lock.coordination.sqlite`
   connection for the lifetime of ownership. Preserve checks for legacy owners.
   A PID, port or stale `runtime.lock` alone cannot authorize takeover. Never
   replace the coordination file to bypass contention.
3. **Reconcile.** Validate history, outstanding effects, queue claims, lease
   ownership, approval bindings and replay state before opening admission. Keep
   [historical evidence](business-compatibility-boundary-hardening.md) byte-stable.
   Preserve independent authorization and workspace access permissions.
4. **Return or stop.** Before new writes, release the candidate lease and restart
   the prior compatible owner through the same checks. After any candidate write,
   including recovery or migration, only reopen current state with a proven
   compatible reader and writer. Otherwise block dispatch and recover forward.
   Restoring an older snapshot requires explicit recovery and reconciliation of
   newer changes and external effects. Never silently discard acknowledged work.

Keep the first transfer on the existing schema. Review any subsequent schema
change independently, with transactional version markers, interruption tests
and an explicit list of compatible readers and writers.

Keep the optional [App Server recovery journal](../../../packages/daemon/src/server/app-server-recovery.ts)
outside the restored workspace. Preserve revocations and recovery epochs. An action
that started without a terminal receipt has an unknown effect. Block automatic
re-execution until reconciliation. A recorded completion must survive restart
without repeating the action.

The [migration plan](plans/rust-runtime-migration.md) defines the evidence needed
before a candidate can take ownership or replace the desktop shell.
