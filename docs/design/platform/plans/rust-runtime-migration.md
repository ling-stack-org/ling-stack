# Rust runtime migration plan

**Status** — Proposed, unscheduled. No implementation or platform acceptance is claimed.

[Architecture](../rust-runtime-architecture.md) · [Proposed decision](../../../adr/0002-rust-runtime-ownership.md) · [Implementation status](../../governance/implementation-status.md)

## First change

Start with the pure [`transitionRun` decision](../../../../packages/core/src/state-machines.ts).
It exercises stale state, approval waits, cancellation and retry without opening
SQLite, starting a worker or changing a client. The TypeScript Daemon retains
exclusive production ownership.

1. Refresh the source baseline. Open a tracking issue before implementation under
   the [contribution guidelines](../../../../CONTRIBUTING.md#before-you-start).
   Record a concrete target such as startup time, memory, or recovery reliability
   and the acceptable tradeoffs. Capture measurements before choosing a replacement.
   The [background read probe](../../../../packages/daemon/experiments/read-scheduling/README.md)
   can supply one isolated workload. Its historical numbers cover only that build.
2. In a test-only PR, build a fixture corpus from the supported Run statuses and
   events. Cover missing, matching and stale `expectedStatus` values. Review expected
   results against the [Core tests](../../../../packages/core/test/state-machines.test.mjs).
   Preserve the existing suite and type-check new TypeScript tests and helpers.
3. In a separate PR, run the same fixtures through a pure Rust function with
   native tests. Compare success, source and destination states, rejection code
   and current status. Wire both suites into the applicable CI checks. Keep the
   candidate out of the production build and record every difference.

| Current status | Expected status | Event | Required decision |
| --- | --- | --- | --- |
| `running` | `running` | `approval_requested` | Move to `waiting_for_approval` |
| `waiting_for_approval` | omitted | `approval_denied` | Move to `failed` |
| `failed` | `failed` | `retry` | Move to `queued` |
| `cancelled` | `running` | `runner_succeeded` | Reject with `stale_transition` before checking terminal status |
| `cancelled` | omitted | `runner_succeeded` | Reject with `terminal_state` |
| `queued` | omitted | `runner_succeeded` | Reject with `invalid_transition` |

Proceed only when every case agrees and independent review confirms the expected
semantics. Resolve a suspected baseline defect separately. The decision table
does not authorize execution or demonstrate transaction or recovery safety.

## Migration order

Each row is separately reviewable. Keep existing clients and the incumbent
service usable throughout. Work on isolated helpers and Desktop can proceed
independently of a workspace transfer.

| Step | Scope | Evidence required to advance |
| --- | --- | --- |
| Isolate native operations | Select a measured bottleneck or isolation need. Reuse an existing helper protocol where possible. For [patch previews](../../../../packages/daemon/src/features/runs/patch-actions.ts), pass only approved text inputs and leave path checks, approvals and writes with the Host. | Compare output, limits, errors, cancellation, process cleanup and overhead. Keep the existing path when isolation or measured benefit is insufficient. |
| Separate Pi | Exercise the private worker protocol under the current Daemon first. Select the embedded or worker path explicitly before dispatch. | Match streaming, tool approval, interruption, user input, usage and restoration. Reject stale callbacks, incompatible versions and unapproved tools. Never switch runners to retry an uncertain effect. |
| Build the kernel offline | Move related decisions, queue claims, leases, approval and workflow rules in small groups. Exercise storage with synthetic historical workspaces. | Compare canonical projections, committed state, immutable bytes, file references, audit records and restart outcomes. No candidate connections to live stores or external services. |
| Exercise a complete Daemon | Run clients against independent copies using the same fixture commands. Cover local APIs, App Server, Remote Gateway, extensions, settings and startup recovery. | The acceptance cases below pass against both runtimes. A missing workspace capability blocks transfer. Old clients can reconnect or receive the documented incompatibility response before mutation. |
| Transfer ownership | Rehearse the [handoff and rollback procedure](../rust-runtime-architecture.md#ownership-transfer-and-rollback) on disposable workspaces, then evaluate an explicitly selected workspace with a compatible release pair. | Prove one owner under contention, a safe stop at each fault point and preservation of every acknowledged change. Review release and downgrade evidence before changing any default. |
| Evaluate Tauri | Run both shells against the same service, Web build and plugin selection. Keep Electron available independently of worker and kernel decisions. | Meet the Desktop checks below on each target and justify the change with complete process and install measurements. |
| Extend to other hosts | Use the existing [Device Fabric plan](../../integrations/plans/ling-device-support-platform-implementation-plan.md) for separate host enrollment, delegation and verification. | Each host enforces its own grants and produces attributable evidence. Phone-to-PC synchronization works independently of remote execution permission. |

## Acceptance cases

Use disposable workspaces and deterministic adapters for replay. Record the
candidate revisions, OS, architecture, storage version, client and worker versions,
fixture identity and observed outcomes. The linked tests describe existing
behavior. Extend them with cross-runtime cases as the corresponding code lands.

| Risk | Exercise and expected result | Starting point |
| --- | --- | --- |
| Concurrent ownership | Race both launch orders, aliases of one workspace, an unresponsive incumbent and a process crash. Only the lease holder recovers or dispatches. An ambiguous owner stops startup. | [Runtime ownership](../../../../packages/daemon/test/runtime-supervisor-ownership.test.mjs) |
| Historical data loss | Exercise old runner IDs, pending approvals, interrupted migrations, session files and artifact hashes. Retry migration after rollback. Keep immutable snapshots and fingerprints unchanged. | [Compatibility rules](../business-compatibility-boundary-hardening.md) · [Runner migration](../../../../packages/core/test/runner-id-migration.test.mjs) |
| Duplicate effects | Terminate the worker before an effect, after start and after completion. Recheck fences and approval identity. Block unknown effects, reuse completed evidence and reject late callbacks after cancellation or reassignment. | [Approval recovery](../../../../packages/daemon/test/approval-resume-recovery.test.mjs) |
| Lost subscriptions | Disconnect a controller, restart the owner and resume. Test valid, expired, cross-subject and revoked access. Require an authorized snapshot for a stale cursor. Restore a workspace without restoring the external recovery journal. Revoked grants stay revoked. | [App Server restart](../../../../packages/daemon/test/app-server-restart-acceptance.test.mjs) · [Recovery journal](../../../../packages/daemon/src/server/app-server-recovery.ts) |
| Divergent phone and PC history | Drop the reply after commit, retry, restart during projection publication, and reconnect. Verify one message, one dispatch intent and matching authorized history. Reject conflicting reuse, tool requests and revoked devices. | [Command store](../../../../packages/core/test/remote-command-store.test.mjs) · [Remote conversation](../../../../packages/daemon/test/remote-conversation-facade.test.mjs) · [Reply authority](../../../../packages/daemon/test/remote-reply-authority.test.mjs) |
| Unsafe downgrade | Test failure before and after the candidate's first write and after a client receives a receipt. A compatible prior owner must see the latest committed work. Otherwise keep admission closed and repair forward. | [Ownership transfer](../rust-runtime-architecture.md#ownership-transfer-and-rollback) |
| Desktop regression | Exercise owned and reused Daemons, restart, browser isolation, downloads, tab control, user takeover, Computer Use preview, plugin install, upgrade, restart and offline rollback from an upgraded profile. | [Desktop shell](../../clients/desktop-shell.md) · [Plugin distribution](../../integrations/plugin-independent-packaging.md) |

## Evidence for a rollout decision

- **Correctness.** Require zero unexplained contract differences, duplicate effects,
  lost acknowledged writes or permission expansions. Keep current test coverage.
  Validate real provider and tool behavior separately from deterministic replay.
- **Performance.** Compare matched hardware, builds, workspace history and workloads.
  Record sample counts, cold and warm time to ready, idle and peak memory across
  the process tree, local request and event latency at p50 and p95, restart recovery
  time and installed size. Separate model/network time from local overhead. Count
  WebView, Chromium, worker and plugin costs under the same measurement method.
- **Platform evidence.** Verify installed macOS arm64 and Windows x64 packages on
  clean and upgraded profiles. Record development, signing and production release
  evidence separately under [Desktop acceptance](../../../release/desktop.md).
  Verify physical phone reconnect, revocation, LAN and cross-network operation
  independently. A loopback test covers only its own transport.
- **Decision.** Record which candidate met the target, which platforms remain open
  and how to revert the selected version pair. Keep the incumbent if a required
  capability fails or the measured outcome does not justify the operational cost.
  Decide on the runtime and each shell separately.
