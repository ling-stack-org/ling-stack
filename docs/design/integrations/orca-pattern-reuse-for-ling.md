# Orca Pattern Reuse For Ling

Status: accepted for the bundled Computer Use P0 and operator/observation P1 implementation
Owner: Desktop, daemon, Computer Use, and Remote Access maintainers
Last verified: 2026-12-28 (local P1 source and focused checks), 2026-12-01 (source comparison)
Document type: integration design

## Purpose

This document records the comparison between the open-source Orca repository and the Ling
implementation at the inspected source snapshots. It decides which Orca ideas can be reused,
which code needs an Adapter, and which Orca product modules do not fit Ling's existing
ownership model.

The comparison uses Orca commit `5168040ac1bb77a38990bd3d753059760d51948a` and Ling HEAD
`90367263c68cb6be804a47d489e36fd44542c682` in the inspected worktree.

## Source and license facts

Orca is published under MIT. Ling is also published under MIT. A substantial copied portion
of Orca source must retain the Orca copyright and license notice. This permission does not
cover third-party dependencies, native binaries, fonts, screenshots, or other assets that may
have their own terms.

The source comparison is based on these Orca areas:

- `src/shared/computer/computer-use-runtime-types.ts`
- `src/main/computer/action-contracts/`
- `src/main/computer/desktop-script/`
- `src/main/computer/macos-native/`
- `src/cli/computer/`
- `src/shared/remote-runtime/pairing/`
- `mobile/`
- `docs/site/content/docs/cli/computer-use.mdx`
- `docs/site/content/docs/mobile.mdx`
- `docs/site/content/docs/agents/codex.mdx`

The Ling comparison is based on these areas:

- `packages/contracts/src/computer-use.ts`
- `packages/daemon/src/features/computer-use/`
- `packages/daemon/src/features/plugins/cua-driver-*`
- `apps/desktop/main/cua-driver/`
- `packages/daemon/src/server/app-server-codex-host.ts`
- `packages/contracts/src/remote-access.ts`
- `packages/remote-protocol/`
- `packages/remote-client/`
- `packages/daemon/src/features/remote-access/`
- `apps/mobile/src/`

## Decision summary

| Orca area | Ling seam | Reuse decision |
|---|---|---|
| Computer Use result types and error taxonomy | Daemon Computer Use tool result | Port selected types and error meanings through a Ling contract |
| Snapshot → action → snapshot | CUA Driver MCP broker and Computer Use registry | Adopt as the primary Ling interaction contract |
| Element index and window validation | CUA Driver tool dispatch | Port validation rules through a Ling Adapter |
| Action verification and readback | MCP result normalization | Add a Ling action receipt module |
| Snapshot cache and subtree indexing | Provider-specific CUA Adapter | Port the algorithm behind a Ling interface |
| `orca computer` CLI | `packages/cli` | Add only if a Ling CLI surface is required, backed by daemon routes |
| Native helper and platform IPC | Bundled CUA Driver and Desktop owner | Keep Ling's implementation and use Orca as a behavior reference |
| Codex account and CLI launch | Ling Codex App Server host | Keep Ling's App Server path |
| Mobile pairing and remote control | Ling Remote Access and Mobile modules | Keep Ling's protocol and borrow recovery patterns |
| Worktree and session product model | Ling Worktree, Thread, Run, and App Server | Do not copy the Orca product model |

## Target Ling design

The design adds one deep Computer Use module at the daemon tool seam. Model and UI callers
learn a compact interface, while provider-specific accessibility details, snapshot retention,
readback, and error normalization stay inside the implementation.

### Observation snapshot interface

The observation module returns a provider-neutral snapshot with these fields:

```ts
interface ComputerObservationSnapshot {
  readonly snapshotId: string;
  readonly revision: number;
  readonly target: {
    readonly applicationId?: string;
    readonly windowId?: string;
    readonly windowIndex?: number;
  };
  readonly tree: string;
  readonly elementCount: number;
  readonly elementIndexes: readonly number[];
  readonly focusedElementIndex?: number;
  readonly disabledElementIndexes?: readonly number[];
  readonly screenshot?: ComputerUsePreviewDescriptorReference;
  readonly treeDiff?: ComputerTreeDiff;
  readonly truncation?: ComputerTreeTruncation;
}
```

An element index is valid only for the snapshot revision that returned it. A target change,
navigation, scroll, provider restart, or stale revision causes the action to be rejected with
a typed stale-observation error.

### Action request and receipt interface

The action module accepts a request that carries the observation identity and returns a receipt
that includes the post-action observation when the provider supports it.

```ts
interface ComputerActionRequest {
  readonly actionId: string;
  readonly snapshotId: string;
  readonly snapshotRevision: number;
  readonly target: ComputerTargetReference;
  readonly operation: ComputerActionOperation;
  readonly approvalId?: string;
}

interface ComputerActionReceipt {
  readonly schemaVersion: 1;
  readonly auditId: string;
  readonly treeDiff?: ComputerTreeDiff;
  readonly actionId: string;
  readonly accepted: boolean;
  readonly delivery?: "background" | "foreground";
  readonly verification: ComputerActionVerification;
  readonly snapshot?: ComputerObservationSnapshot;
  readonly error?: ComputerActionError;
}
```

The daemon derives the action ID from the Run-scoped tool call. It accepts only the
snapshot ID, revision and action arguments from the model. A versioned receipt contains
an audit ID and reports delivery only if the driver reports it. The preview projection
carries an optional `lastAction` containing evidence and a bounded index diff. The
post-action snapshot, native references and provider result stay out of this projection.
The durable control-plane record uses the same audit ID. A successful provider return
without a usable readback is represented as `unverified`, with a reason that does not repeat
secret or unrestricted input content.

### Ling ownership and seams

| Module | Interface | Adapter or implementation responsibility |
|---|---|---|
| `computer-observation` | Read a current target snapshot and a bounded subtree | CUA Driver MCP Adapter maps provider output to the contract |
| `computer-action` | Validate, dispatch, and verify one action | Existing MCP broker, approval, lease, and locked-control seams remain authoritative |
| `computer-snapshot-cache` | Resolve an element only from a current snapshot | Provider identity and index retention stay private to the module |
| `computer-action-errors` | Stable error codes and safe messages | Maps provider, approval, lease, and stale-observation failures |
| `computer-cli-adapter` | Optional `ling computer` commands | Calls daemon routes and never talks to a helper directly |
| `remote-computer-projection` | Future read-only remote projection | Must remain separate from conversation remote capabilities until reopened by security review |

The Desktop CUA Driver remains the native provider owner. The daemon remains the authority for
session identity, approval, lease generation, revocation, and audit. The renderer receives
sanitized projections and cannot create authority.

## Reuse decisions by Orca module

### Port selected Computer Use types and validation rules

Orca's runtime types cover app identity, window identity, screenshot status, action path,
delivery, and verification. Ling should port the meanings that fit the CUA Driver contract,
then use Ling naming and validation helpers. The result must not expose Orca-specific provider
handles or helper paths.

Orca's validation for element-versus-coordinate targeting, complete drag pairs, window target
exclusivity, key restrictions, and bounded text input should be ported as pure validation
functions. These functions belong behind the Ling action interface and should be shared by
daemon routes and the optional CLI Adapter.

### Adopt snapshot → action → snapshot

Every mutating action must reference the latest observation. The adapter consumes the observation before dispatch.
It uses inline post-action data or requests a bounded, screenshot-free read when the
Run permits automatic window reads. A one-time approval for a capture cannot authorize
another capture. When no fresh observation is available the caller must observe again. The receipt records
whether the result was verified, unverified, or rejected.

The existing Ling Computer Use event sequence, descriptor lease, locked-control revision, and
audit records provide the persistence and authority primitives. Orca's snapshot cache algorithm
can be adapted behind the observation module without replacing those primitives.

### Keep Ling's native CUA implementation

Orca's native macOS and Windows helpers are coupled to Orca's permission setup, helper process
protocol, packaging, and platform release gates. Ling already owns bundled CUA Driver activation,
lease publication, provider integrity, generation fencing, and fail-closed readiness. The two
implementations must not be combined under one caller-facing authority.

### Keep Ling's Codex App Server path

Orca launches the Codex CLI with a worktree cwd and manages account homes. Ling starts
`codex app-server --stdio`, validates the negotiated protocol, binds the selected thread to the
cwd, and uses `thread/resume` for an existing thread. The Ling App Server host remains the
integration point for Codex session continuity.

### Keep Ling's Remote Access protocol

Orca's mobile surface controls worktrees, terminals, files, agent accounts, and browser views.
Ling's Remote Access contracts currently expose conversation read/send, profile, and unpair
capabilities. Ling's mobile design keeps Computer Use and terminal control outside the remote
conversation protocol. Orca's pairing recovery, ordered snapshots, resume cursors, revoke
events, and reconnect behavior can inform future Ling work, but Orca's broad mobile authority
must not be copied into the current protocol.

## Safety invariants

- A stale snapshot cannot dispatch an element-targeted action.
- Every accepted mutating action has an action ID and a receipt.
- Approval, lease, run, and Computer Use session scope are checked before dispatch and after the provider result.
- A provider restart or lease revocation invalidates outstanding action requests.
- Verification never echoes secret input or unrestricted desktop pixels into ordinary transcript state.
- Renderer and mobile projections cannot create or extend Computer Use authority.
- A hidden or closed preview changes presentation only. Stop continues through the daemon acknowledgement path.
- Codex session resume remains bound to the Ling App Server host and the validated cwd.

## Out of scope

- Replacing the bundled Ling CUA Driver with Orca's helper.
- Copying Orca's Codex account manager or `CODEX_HOME` layout.
- Adding terminal, file, source-control, or account control to Ling Mobile through this design.
- Claiming that Ling can take over an already-open private Codex Desktop session.
- Copying Orca branding, screenshots, fonts, or UI assets.

## Acceptance references

The implementation must be read alongside the existing [Bundled CUA Driver Detailed Design](cua-driver-bundled-embedded-detailed-design.md), [Desktop Computer Use PiP design](../clients/desktop-computer-use-picture-in-picture.md), and [Mobile Remote Access design](mobile-remote-access-detailed-design.md). This document decides reuse seams and does not replace those owning contracts.
