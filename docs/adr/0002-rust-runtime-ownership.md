# ADR 0002 — Rust runtime ownership

## Status

Proposed. [ADR 0001](0001-platform-kernel-and-extension-host.md) remains in force.
The implementation and the Desktop shell choice are pending separate decisions.

## Context

Ling needs one durable owner for a workspace even when a browser, Desktop, CLI,
a controller and a paired phone are connected at once. Core and Daemon share
synchronous store operations, recovery and execution policy. Pi currently runs
inside the Node.js service. Changing the runtime and the Desktop shell together
would make failures in storage, execution and rendering difficult to isolate.

## Decision

Evaluate a Rust Daemon containing the kernel, supervisor and storage. Keep
transactions local to that process. Exchange complete commands, receipts and
events across process boundaries. Retain TypeScript clients and run Pi in a
supervised Node worker with a private protocol. Transfer a workspace only when
the candidate can independently enforce all of its existing contracts.

Retain Electron as the baseline during migration. Evaluate Tauri against the same
Daemon and Web build, with a separate decision for each target platform.

## Consequences

One owner can check permissions, record effects and reconcile work after a
restart. The worker boundary introduces protocol versioning, cancellation,
packaging and failure recovery costs. Node still ships wherever Pi requires it.
Memory, startup time and deployment benefits require measurement. Keeping the
TypeScript runtime remains an option if the evidence does not justify migration.

## Migration

Start with offline comparisons of pure decisions. Rehearse recovery against
isolated workspace copies and verify both directions of ownership transfer.
Permit one live owner at a time. A replacement that cannot read historical
evidence or prevent duplicate effects must stay offline.

See the [runtime design](../design/platform/rust-runtime-architecture.md) and
[migration plan](../design/platform/plans/rust-runtime-migration.md).
