import type { RemoteBindingV1, RemoteClientState } from "@ling-stack/remote-client";

/**
 * The Mobile entry point only receives scope from the authenticated pairing.
 * It deliberately does not invent a server owner id or accept one from a form.
 */
export interface MobileDeveloperSessionScope {
  readonly ownerDeviceId: string;
  readonly workspaceId: string;
  readonly workspaceBindingId: string;
  readonly gatewayId: string;
  readonly targetDeviceId: string;
}

export function resolveMobileDeveloperSessionScope(
  binding: RemoteBindingV1 | undefined,
  state: RemoteClientState,
): MobileDeveloperSessionScope {
  if (state.connection !== "connected" || !binding || binding.status !== "active" || !binding.deviceId || !binding.gatewayId) {
    throw new Error("mobile_developer_scope_unavailable");
  }
  const workspaceBindingId = state.workspaceBindingId ?? state.policy?.workspaceBindingId ?? binding.workspaceBindingId;
  if (!workspaceBindingId || binding.workspaceBindingId !== workspaceBindingId) {
    throw new Error("mobile_developer_workspace_binding_unavailable");
  }
  const workspaceId = state.policy?.workspaceId ?? state.workspace?.workspaceId;
  if (!workspaceId) throw new Error("mobile_developer_workspace_unavailable");
  if (state.policy?.workspaceBindingId !== undefined && state.policy.workspaceBindingId !== workspaceBindingId) {
    throw new Error("mobile_developer_workspace_binding_changed");
  }
  return {
    ownerDeviceId: binding.deviceId,
    workspaceId,
    workspaceBindingId,
    gatewayId: binding.gatewayId,
    targetDeviceId: binding.deviceId,
  };
}
