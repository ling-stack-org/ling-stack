import type {
  DeveloperArtifactPinV1,
  DeveloperDeviceSessionV1,
  DeveloperJobKindV1,
  DeveloperJobRecordV1,
  DeveloperJobStateV1,
  DeveloperSessionModeV1,
  DeveloperTargetPinV1,
  DeveloperToolBindingV1,
  DeveloperSessionHostProjectV1,
} from "@ling-stack/contracts";

export interface DesktopDeveloperSessionScope {
  readonly ownerId: string;
  readonly workspaceId: string;
  readonly desktopInstanceId: string;
}

export interface DesktopDeveloperSessionCreateInput {
  readonly sessionId: string;
  readonly mode: DeveloperSessionModeV1;
  readonly target: DeveloperTargetPinV1;
  readonly effectiveCapabilities: readonly string[];
  readonly tools?: readonly DeveloperToolBindingV1[];
}

export type DesktopDeveloperSessionNativeRequest = DeveloperSessionHostProjectV1;

export type DesktopDeveloperSessionAction =
  | { readonly action: "authorize" | "suspend" | "revoke"; readonly sessionId: string }
  | { readonly action: "start-job"; readonly sessionId: string; readonly jobId: string; readonly kind: DeveloperJobKindV1; readonly artifact?: DeveloperArtifactPinV1 }
  | { readonly action: "complete-job"; readonly jobId: string; readonly state: Extract<DeveloperJobStateV1, "succeeded" | "failed" | "unknown" | "cancelled">; readonly outputRefs?: readonly string[]; readonly errorCode?: DeveloperJobRecordV1["errorCode"] }
  | { readonly action: "reconnect-job"; readonly jobId: string; readonly target: DeveloperTargetPinV1 };

export interface DesktopDeveloperSessionCapabilities {
  scope(): Promise<DesktopDeveloperSessionScope>;
  list(): Promise<readonly DeveloperDeviceSessionV1[]>;
  create(input: DesktopDeveloperSessionCreateInput): Promise<DeveloperDeviceSessionV1>;
  act(action: DesktopDeveloperSessionAction): Promise<DeveloperDeviceSessionV1 | DeveloperJobRecordV1>;
  runNative(request: DesktopDeveloperSessionNativeRequest): Promise<DeveloperDeviceSessionV1>;
}
