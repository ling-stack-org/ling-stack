# Orca Pattern Reuse For Ling Implementation Plan

Status: P0, P1, and P2.1 read-only remote projection implemented locally
Owner: Desktop, daemon, Computer Use, and Remote Access maintainers
Last verified: 2026-12-28 (local P1 source and focused checks), 2026-12-01 (comparison baseline)
Document type: implementation plan

## Owning design

- [Orca Pattern Reuse For Ling](../orca-pattern-reuse-for-ling.md)
- [Bundled Embedded Cua Driver Detailed Design](../cua-driver-bundled-embedded-detailed-design.md)
- [Desktop Computer Use PiP](../../clients/desktop-computer-use-picture-in-picture.md)
- [Mobile Remote Access Detailed Design](../mobile-remote-access-detailed-design.md)
- [Implementation Status](../../governance/implementation-status.md)

This plan adds the Orca-derived observation and action contract behind Ling's existing CUA
Driver, daemon authority, approval, audit, and App Server seams. It does not replace a native
provider or widen the mobile authority model.

## Current baseline

- `packages/contracts/src/computer-use.ts` exposes Computer Use runtime projections, preview descriptors, approval state, and terminal status.
- `packages/daemon/src/features/computer-use/registry.ts` provides scoped projections, event replay, descriptor leases, and terminal retention.
- `packages/daemon/src/features/plugins/cua-driver-generation-broker.ts` owns the CUA Driver MCP dispatch and locked-control action fence.
- `apps/desktop/main/cua-driver/` owns bundled provider lifecycle, readiness, lease publication, generation recovery, and platform adapters.
- `packages/daemon/src/server/app-server-codex-host.ts` owns Ling and Codex App Server binding, thread resume, and durable event delivery.
- `packages/contracts/src/remote-access.ts`, `packages/remote-protocol/`, `packages/remote-client/`, and `apps/mobile/` already define a conversation-focused remote protocol.
- Signed, clean-host, assistive-technology, and target-platform Computer Use release gates remain open in the existing plans.

## Delivery order

The first delivery is P0 and stays within the existing daemon and CUA Driver seams. P1 adds
operator tooling and bounded observation improvements. P2 remains a product decision for
remote projections and requires a separate security reopening.

## P0 contract and action receipt

### Delivered behavior

The bundled generation broker owns one active observation for its shared driver. Each
observation belongs to a Run session, lease identity, provider session and target. A new
observation supersedes the previous one, including across concurrent Runs. Observations
expire after 60 seconds. The cache accepts up to 512 elements, 32,768 tree characters and
64 changed indexes per diff. Indexes advance monotonically except when the same element
can be positively identified by its runtime ID. Provider tokens remain private. Locked
control uses the explicit process, window and mapped native index required by Desktop.

The bundled MCP tool schema requires `snapshotId` and `snapshotRevision` on mutations.
Use `get_window_state` for window actions. Discovery calls such as `list_apps` can
supply a context for launching an app. Ling derives the action ID from the session and
tool call ID. The daemon caches up to 2,048 completed evidence records for exact retries.
A mutation consumes the snapshot even when transport completion is uncertain. New
actions after navigation or scrolling require a new observation. External changes are
observable through new captures, descriptor revocation and provider invalidation.
There is no continuous monitor of arbitrary changes made outside Ling.

The daemon uses the existing approval decision for the exact tool input and rechecks
the Run, projection, target, MCP authority, Desktop lease and locked-control fence.
Automatic readback requires an unrestricted, automatically permitted window observation
and a separately enabled `get_window_state` tool with allow policy. Otherwise the driver
must provide its own readback or the result remains unverified. No text match is inferred
from a success message. A readback failure does not cause a second write.

The SQLite control-plane event `computer_action.receipt` records content-free evidence.
The private registry retains up to 32 provider results for lookup within 60 seconds.
The existing snapshot, events and SSE routes carry optional `lastAction` evidence.
Desktop replays retained intermediate events on reconnection before reconciling its
snapshot. Gaps in retention fall back to the current projection. External MCP servers,
the native provider, Host admission restrictions and mobile authority are unchanged.

### P0.1 Add the observation and action contracts

Add a focused contract module under `packages/contracts/src/` with the following concepts:

- `ComputerObservationSnapshot`
- `ComputerTargetReference`
- `ComputerActionOperation`
- `ComputerActionRequest`
- `ComputerActionReceipt`
- `ComputerActionVerification`
- `ComputerActionError`
- `ComputerTreeDiff`
- `ComputerTreeTruncation`

Keep screenshot bytes and native handles out of the renderer-safe contract. Use opaque descriptor
references for preview sources. Keep all bounded string, tree, element, and screenshot limits in
the contract validator.

Files to add or update:

- `packages/contracts/src/computer-use-actions.ts`
- `packages/contracts/src/computer-use-validation.ts`
- `packages/contracts/src/index.ts`
- `packages/contracts/test/computer-use-actions.test.ts`

Required tests:

- valid observation and receipt round trips;
- rejection of invalid snapshot IDs, negative indexes, duplicate targets, and oversized fields;
- safe serialization that excludes native handles, credentials, and unrestricted screenshot bytes;
- terminal and failed receipts preserve the action identity.

### P0.2 Create the snapshot cache module

Introduce a daemon-owned module behind a small interface. It stores the latest bounded snapshot
for an application and window, resolves element references, and rejects stale references.

Proposed seam:

```ts
interface ComputerSnapshotCache {
  remember(snapshot: ComputerObservationSnapshot): void;
  current(target: ComputerTargetReference): ComputerObservationSnapshot | undefined;
  resolveElement(request: Pick<ComputerActionRequest, "snapshotId" | "snapshotRevision" | "target"> & { readonly elementIndex: number }): ComputerElementReference;
  forget(target: ComputerTargetReference): void;
}
```

Files to add or update:

- `packages/daemon/src/features/computer-use/snapshot-cache.ts`
- `packages/daemon/test/computer-use-actions.test.ts`
- `packages/daemon/src/features/computer-use/registry.ts`

Implementation rules:

- retain element identity only within the bounded cache lifetime;
- prefer provider runtime identity when reindexing a subtree;
- never reuse a dropped element index inside the same snapshot lineage;
- clear target-specific cache entries after provider restart or window replacement;
- keep screenshot data outside the element resolution cache.

### P0.3 Normalize CUA Driver action results

Update the existing CUA Driver MCP dispatch path so every accepted mutating tool call receives
an action ID, the current run and Computer Use session scope, and the snapshot identity supplied
by the model or caller.

Primary seam:

- `packages/daemon/src/features/plugins/cua-driver-generation-broker.ts`

Supporting modules:

- `packages/daemon/src/features/plugins/cua-driver-lease-client.ts`
- `packages/daemon/src/features/computer-use/windows-target-validation.ts`
- `packages/daemon/src/features/computer-use/locked-control-registry.ts`
- `packages/daemon/src/features/computer-use/locked-control-audit.ts`

The broker remains responsible for lease and locked-control fencing. The new action module
adds snapshot validation and receipt normalization around the provider call. It must assert the
action fence again after the provider result before publishing the receipt.

Required failure mapping:

| Condition | Receipt result |
|---|---|
| Snapshot ID or revision is stale | `rejected` with `stale_observation` |
| Element index is absent from the current snapshot | `rejected` with `element_not_found` |
| Approval or lease is revoked | `rejected` with existing Ling authority error |
| Provider call succeeds with no readback | `accepted` and `verification: unverified` |
| Readback differs from requested value | `accepted` and `verification: value_mismatch` |
| Post-result authority fence fails | `rejected` with authority rotation error |

### P0.4 Add action-level event evidence

Extend the existing Computer Use event projection with an action receipt reference. Keep the
full provider result in the daemon audit path and publish only the sanitized receipt and bounded
tree diff to renderer consumers.

Files to update:

- `packages/contracts/src/computer-use.ts`
- `packages/contracts/src/computer-use-validation.ts`
- `packages/daemon/src/features/computer-use/registry.ts`
- `packages/daemon/src/features/computer-use/routes.ts`
- `apps/desktop/main/computer-use/daemon-projection-client.ts`

Add tests for event ordering, reconnect replay, terminal revocation, and an action receipt that
arrives immediately before a session terminal event.

### P0.5 P0 verification

Local evidence on 2026-12-28 includes the TypeScript tests
`computer-use-actions.test.ts` in Contracts and daemon, daemon
`computer-use-action-run.test.ts`, and Desktop `computer-use-action-replay.test.ts`.
The focused checks passed on the local macOS worktree based on `90367263c`.

| Package | Passing tests | Scope |
|---|---:|---|
| Contracts | 16 | Computer Use and bundled driver contracts |
| Daemon | 306 | Computer Use, CUA Driver and locked control |
| Desktop | 207 | Computer Use, projection client, lease publisher, proxy, restricted generation and locked targets |
| API client | 5 | Computer Use transport and validation |

All four packages passed `typecheck:ci`. The repository Markdown link check passed.
The Run test uses a local HTTP daemon, real approval handling and SQLite with a fixture
runner and lease client. It verifies one approved click, one audit record, terminal
replay and absence of raw provider data from the projection. The Desktop test exercises
the daemon projection client with simulated HTTP reconnects. No signed application,
real OS input, live model, clean-host or assistive-technology acceptance is implied.


Run the narrow contract and daemon suites first. Then run the owning package typechecks and the
Computer Use Desktop tests. The P0 exit condition is:

- an element action cannot use a stale snapshot;
- an accepted action has one receipt and one audit reference;
- approval, lease, and locked-control revocation still stop the action;
- reconnect replay preserves receipt order and terminal state;
- no renderer projection contains native handles, secrets, or unrestricted frame data.

P0 does not close the signed package, clean-host, or platform accessibility gates owned by the
existing CUA Driver and PiP plans.

## P1 operator and observation improvements

### P1.1 Add a `ling computer` CLI Adapter

Add a CLI Adapter only after the daemon action contract is stable. The CLI should expose the
Orca-inspired command names while using Ling daemon routes and the Computer Use route token.

Initial commands:

- `ling computer capabilities`
- `ling computer list-apps`
- `ling computer list-windows`
- `ling computer get-app-state`
- `ling computer click`
- `ling computer set-value`
- `ling computer type-text`
- `ling computer press-key`
- `ling computer hotkey`
- `ling computer scroll`
- `ling computer drag`
- `ling computer wait`

Files to add or update:

- `packages/cli/src/computer/`
- `packages/daemon/src/features/computer-use/routes.ts`
- `packages/api-client/src/endpoints/computer-use.ts`
- `packages/api-client/src/computer-use.ts`

The CLI must not launch a native helper or bypass daemon authority. It must support JSON output
that contains the same action receipt used by Desktop.

### P1.2 Add wait and bounded tree query

Add a wait module that polls observation state through a bounded deadline and returns when a
text, enabled-state, window-title, or revision condition holds. Add query and max-elements
parameters to tree reads so large windows do not force full-tree transfer.

Tests must cover timeout, provider restart, target disappearance, disabled-state capability
absence, and a successful condition after a new snapshot revision.

### P1.3 Add background and foreground delivery semantics

Normalize provider delivery into the Ling action receipt. Background delivery is the default when
the provider supports it. Foreground recovery requires an explicit operation flag and remains
subject to the existing user-facing Computer Control permission and approval path.

The implementation must record whether the provider actually delivered in the background or
foreground. It must not infer delivery from the requested mode.

### P1 delivered behavior

The P1 CLI Adapter is available through the daemon-backed `ling computer` command family. It
supports capabilities, bounded observations, the approved mutation names, JSON output, human
output, scoped route-token authentication, explicit Run/tool-call/approval identity, and an
optional `--foreground` request flag. The CLI never starts a native helper or calls a provider
outside the daemon.

The API Client exposes the same capabilities and command routes and provides a bounded wait
helper. Wait conditions cover query text, window title, enabled state and minimum revision.
Timeouts are finite and observations are the only operation polled. Tree reads pass through
`query` and `max_elements` without returning provider-native data.

The daemon rejects mutations without a Run or explicit approval, maps provider/lease failures
to a safe command failure, and forwards a requested foreground mode as provider input. Action
receipts retain only the provider-reported delivery value. A requested mode is never copied
into a receipt when the provider does not report it.

Focused evidence on the delivery branch includes contracts, API Client and daemon operator
route tests, plus package type checks and builds. Native input, signed packages, clean-host,
assistive-technology, and cross-platform acceptance remain open.

## P2 read-only remote projection

P2 is now reopened as a read-only observation capability. The first slice adds
`computer_use.read`, a `computer_use.list` command, and a bounded
`computer_use.snapshot` event. The projection is derived from the daemon-owned
`ComputerUseProjectionRegistry` only after the existing Remote Gateway authentication,
workspace binding, and capability checks succeed.

The remote DTO contains only `workspaceId`, session status, a display-safe target label,
an event revision, the latest sanitized action receipt, a bounded tree diff, a redacted
approval summary, and `updatedAt`. It never contains `cwd`, native window/process IDs,
preview descriptors, screenshot bytes, provider handles, raw provider results, run IDs,
or input text. A mobile client may observe this snapshot. It cannot click, type, scroll,
approve, stop, or otherwise inject a Computer Use action.

P2.1 implementation files:

- `packages/contracts/src/remote-access.ts`
- `packages/remote-protocol/src/validation/`
- `packages/remote-client/src/`
- `packages/daemon/src/features/remote-access/`
- `apps/mobile/src/remote/`

Opening any mutating Computer Use capability remains a separate authority review. That review
must define device capability, local confirmation, revocation, audit lineage, workspace binding,
and reconnect behavior before a new command is designed.

## Test matrix

| Layer | Focus | Expected evidence |
|---|---|---|
| Contracts | parsing, limits, redaction, action identity | focused contract test report |
| Daemon Computer Use | cache, stale index, receipt, replay, revocation | daemon test report |
| MCP broker | lease fence before and after provider call | broker regression report |
| Desktop CUA | provider result normalization and lifecycle | Desktop unit test report |
| CLI Adapter | JSON and human output, route token, timeout | CLI test report |
| Web or Desktop renderer | sanitized receipt and tree diff projection | renderer or browser evidence |
| Signed platform | permissions, helper provenance, clean host | existing release artifacts only |
| Mobile | read-only projection contract and fixture state | real-device evidence required for P2 closure |

## Documentation and status updates

After P0 source delivery, update the owning CUA and PiP plans with the new contract links and
mark only source-level checks that actually passed. Keep signed package, clean-host, native
accessibility, and real-device acceptance open until their evidence exists.

Add the design and plan to `docs/design/integrations/README.md`. Update
`docs/design/governance/implementation-status.md` only when the implementation lands and its
validation evidence is available.

## Rollback and compatibility

The first release uses additive fields and a versioned action receipt. Existing Computer Use
projections remain readable when the receipt is absent. A provider that cannot return a post-
action snapshot reports `unverified` and does not claim verification. No data migration is
required for the contract-only P0 work.

## Closure

Close P0 when the contract, daemon, broker, and replay tests pass and the action receipt is
visible through the normal Desktop projection path. Close P1 after CLI, wait, tree query, and
delivery semantics pass their package checks. Close P2 only after a separate remote authority
decision and real-device evidence.
