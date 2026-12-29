import type {
  ComputerActionEvidence,
  ComputerTreeDiff,
  RemoteComputerUseSessionV1,
  RemoteComputerUseSnapshotV1,
} from "@ling-stack/contracts";
import type { ComputerUseProjectionRegistry } from "../computer-use/registry.js";

/**
 * Builds the Mobile-only Computer Use projection. This boundary intentionally
 * copies an allowlisted subset instead of forwarding the Desktop projection.
 */
export function buildRemoteComputerUseSnapshot(input: {
  readonly registry: ComputerUseProjectionRegistry;
  readonly workspaceCwd: string;
  readonly workspaceId: string;
  readonly workspaceBindingId: string;
  readonly generatedAt: string;
}): RemoteComputerUseSnapshotV1 {
  const source = input.registry.snapshot(input.workspaceCwd);
  const sessions = source.projections.map((projection): RemoteComputerUseSessionV1 => ({
    workspaceId: input.workspaceId,
    sessionId: projection.sessionId,
    status: projection.status,
    target: {
      kind: projection.target.kind,
      displayName: projection.target.displayName,
    },
    revision: source.latestSeq,
    ...(projection.lastAction ? { latestReceipt: sanitizeReceipt(projection.lastAction) } : {}),
    ...(projection.lastAction?.treeDiff ? { treeDiff: sanitizeTreeDiff(projection.lastAction.treeDiff) } : {}),
    ...(projection.approvalRequired ? {
      // The local title can contain tool input. Mobile only needs attention state,
      // so keep the remote summary generic and never forward that title.
      approvalRequired: { summary: "Computer Use 需要在电脑端确认" },
    } : {}),
    updatedAt: projection.updatedAt,
  }));
  return {
    workspaceId: input.workspaceId,
    workspaceBindingId: input.workspaceBindingId,
    sessions,
    generatedAt: input.generatedAt,
  };
}

function sanitizeReceipt(receipt: ComputerActionEvidence): ComputerActionEvidence {
  return {
    schemaVersion: 1,
    actionId: receipt.actionId,
    auditId: receipt.auditId,
    accepted: receipt.accepted,
    verification: receipt.verification,
    ...(receipt.delivery ? { delivery: receipt.delivery } : {}),
    ...(receipt.error ? { error: { code: receipt.error.code } } : {}),
    ...(receipt.treeDiff ? { treeDiff: sanitizeTreeDiff(receipt.treeDiff) } : {}),
  };
}

function sanitizeTreeDiff(diff: ComputerTreeDiff): ComputerTreeDiff {
  return {
    added: [...diff.added],
    removed: [...diff.removed],
    changed: [...diff.changed],
    truncated: diff.truncated,
  };
}
