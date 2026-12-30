import type { RemoteRegisterReadReviewV1 } from "@ling-stack/contracts";
import type { RemoteClientState } from "@ling-stack/remote-client";

export interface RegisterReadReviewSession {
  readonly sessionId: string;
  readonly rows: readonly RemoteRegisterReadReviewV1[];
}

/** Only rows fetched by the current session may supply approval controls. */
export function registerReadView(
  state: RemoteClientState,
  sessionId: string | undefined,
  review: RegisterReadReviewSession | undefined,
) {
  if (state.connection === "revoked" || !state.workspaceBindingId
      || state.workspaceBindingId !== state.policy?.workspaceBindingId
      || !state.policy.capabilities.includes("device.read")
      || !state.policy.capabilities.includes("device.approve")) return {};
  if (state.connection === "connected") {
    if (!sessionId) return {};
    if (review?.sessionId === sessionId) return { current: review.rows };
  }
  const history = state.registerReadHistory;
  return history?.rows.length ? { history } : {};
}
