import { createHash } from "node:crypto";
import { DEFAULT_WORKSPACE_ID } from "@ling-stack/core";
import type { RunStoreRegistry } from "../../runtime/store-registry.js";
import { appendControlPlaneEvent, type ControlPlaneEventHub } from "../control-plane/events.js";
import type { ComputerUseProjectionRegistry } from "./registry.js";
import type { ComputerActionOwner } from "./computer-actions.js";
import { ComputerActionFailure } from "./snapshot-cache.js";

function fingerprint(name: string, input: unknown): string {
  return createHash("sha256").update(JSON.stringify([name, input])).digest("hex");
}

/** Approval decisions belong to one runner invocation and exact input, never to MCP arguments. */
export class ComputerApprovals {
  private readonly grants = new Map<string, { digest: string; approvalId?: string }>();

  grant(callId: string, name: string, input: unknown, approvalId?: string): void {
    this.grants.set(callId, { digest: fingerprint(name, input), approvalId });
  }

  take(callId: string, name: string, input: unknown) {
    const grant = this.grants.get(callId);
    this.grants.delete(callId);
    if (!grant || grant.digest !== fingerprint(name, input)) return;
    return grant.approvalId ? { approvalId: grant.approvalId } : { policyAllowed: true };
  }
}

export function createComputerActionOwner(cwd: string, registry: ComputerUseProjectionRegistry,
  stores: RunStoreRegistry, events: ControlPlaneEventHub): ComputerActionOwner {
  return {
    assertActive(execution, target) {
      const { runId, computerUseSessionId, approvalId, toolCallId } = execution;
      const store = stores.findStoreForRun(runId, cwd);
      const projection = registry.get(cwd, computerUseSessionId);
      if (!store || store.getRun(runId)?.status !== "running" || projection?.runId !== runId
        || projection.status !== "running") throw new ComputerActionFailure("authority_rotated");
      if (target?.window !== undefined) {
        const preview = projection.preview;
        const source = preview && registry.resolvePrivateDescriptor(cwd, preview.descriptorId, preview.revision);
        if (!source || source.target.processId !== target.pid || source.target.nativeWindowId !== String(target.window)) {
          throw new ComputerActionFailure("stale_observation");
        }
      }
      if (approvalId) {
        const approval = store.getApprovalRequest(approvalId);
        if (!approval || approval.runId !== runId || approval.toolCallId !== toolCallId
          || approval.actionType !== "mcp_tool_call" || approval.status !== "approved") {
          throw new ComputerActionFailure("approval_revoked");
        }
      }
    },
    publish(execution, evidence, result) {
      const { runId, computerUseSessionId, approvalId } = execution;
      const store = stores.findStoreForRun(runId, cwd);
      if (!store) throw new ComputerActionFailure("authority_rotated");
      appendControlPlaneEvent(store, events, {
        workspaceId: DEFAULT_WORKSPACE_ID, cwd, domain: "runs", entityType: "computer_action",
        entityId: evidence.auditId, action: "computer_action.receipt",
        data: { runId, computerUseSessionId, ...evidence, ...(approvalId ? { approvalId } : {}) },
      });
      registry.publishAction(cwd, computerUseSessionId, evidence, result);
    },
  };
}
