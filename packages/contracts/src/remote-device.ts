import type { DeveloperArtifactPinV1 } from "./developer-device-session.js";
import type { DeviceEventPeerProjectionSnapshotV1 } from "./device-event-peer.js";
import type { DeviceResourceDeliveryBindingV1, DeviceResourceDeliveryRecordV1 } from "./device-resource-delivery.js";
import type { PcMobileArtifactOfferV1, PcMobileCollaborationV1, PcMobileTaskBindingV1 } from "./pc-mobile-collaboration.js";
import type { LingServerIdentityV1 } from "./ling-server-connectivity.js";
import type { LingServerRelayChannelV1 } from "./ling-server-relay.js";
import type {
  CapabilityDescriptorV1,
  DeviceActionResultV1,
  DeviceErrorCodeV1,
  DeviceLifecycleStatusV1,
  DeviceObservationQualityV1,
  DeviceTaskAttemptV1,
  DeviceTaskStatusV1,
  DeviceVerificationResultV1,
  DeviceKindV1,
  DeviceTransportV1,
  JsonValue,
} from "./device.js";

export const REMOTE_MOBILE_DEVICE_EVENT_KINDS_V1 = [
  "task_transition", "approval", "device_state", "action_receipt", "verification", "revocation",
] as const;

/** Task metadata only. The authenticated session supplies the peer identity and workspace. */
export interface RemoteMobileDeviceEventV1 {
  readonly ownerId: string;
  readonly taskId: string;
  readonly targetDeviceId: string;
  readonly connectionRevision: string;
  readonly generation: number;
  readonly sequence: number;
  readonly kind: (typeof REMOTE_MOBILE_DEVICE_EVENT_KINDS_V1)[number];
  readonly occurredAt: string;
  /** A generation transition snapshot is delivered atomically with its first event. */
  readonly snapshot?: DeviceEventPeerProjectionSnapshotV1;
}

/** Device information safe to project to a paired Mobile client. */
export interface RemoteDeviceSummaryV1 {
  readonly deviceId: string;
  readonly displayName: string;
  readonly kind: DeviceKindV1;
  readonly lifecycleStatus: DeviceLifecycleStatusV1;
  readonly adapterId: string;
  readonly adapterVersion: string;
  readonly transports: readonly DeviceTransportV1[];
  readonly profileRevision: string;
  readonly lastSeenAt?: string;
}

/** Capability metadata contains no connection handle or target credential. */
export interface RemoteDeviceCapabilitiesSnapshotV1 {
  readonly deviceId: string;
  readonly snapshotId: string;
  readonly adapterId: string;
  readonly adapterVersion: string;
  readonly connectionRevision: string;
  readonly capabilities: readonly CapabilityDescriptorV1[];
  readonly observedAt: string;
  readonly freshnessUntil: string;
}

export interface RemoteDeviceObservationV1 {
  readonly id: string;
  readonly subjectId: string;
  readonly source: string;
  /** Only public observations carry a value across the remote boundary. */
  readonly value?: JsonValue;
  readonly observedAt: string;
  readonly receivedAt: string;
  readonly freshnessUntil: string;
  readonly quality: DeviceObservationQualityV1;
  readonly provenance: readonly string[];
  readonly redactionClass: "public" | "sensitive" | "secret_adjacent";
}

export interface RemoteDeviceTaskAttemptSummaryV1 {
  readonly attemptId: string;
  readonly actionId: string;
  readonly targetDeviceId: string;
  readonly ownerKind: DeviceTaskAttemptV1["ownerKind"];
  readonly ownerId: string;
  readonly dispatchIntentAt: string;
  readonly status: DeviceTaskAttemptV1["status"];
  readonly receiptStatus?: DeviceActionResultV1["status"];
  readonly errorCode?: DeviceErrorCodeV1;
  readonly verificationStatus?: DeviceVerificationResultV1["status"];
  readonly observationIds: readonly string[];
}

export interface RemoteDeviceTaskSnapshotV1 {
  readonly taskId: string;
  readonly ownerKind: "daemon" | "mobile" | "edge";
  readonly ownerId: string;
  readonly targetDeviceIds: readonly string[];
  readonly status: DeviceTaskStatusV1;
  readonly capabilitySnapshotIds: readonly string[];
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly currentActionId?: string;
  readonly lastVerificationId?: string;
  readonly attempts: readonly RemoteDeviceTaskAttemptSummaryV1[];
  readonly observations: readonly RemoteDeviceObservationV1[];
  readonly generatedAt: string;
}

export interface RemoteDeviceListSnapshotV1 {
  readonly workspaceId: string;
  readonly devices: readonly RemoteDeviceSummaryV1[];
  readonly generatedAt: string;
}

export interface RemoteDeviceListCommandV1 {
  readonly commandId: string;
  readonly workspaceId: string;
}

export interface RemoteDeviceCapabilitiesCommandV1 {
  readonly commandId: string;
  readonly workspaceId: string;
  readonly deviceId: string;
}

export interface RemoteDeviceTaskStatusCommandV1 {
  readonly commandId: string;
  readonly workspaceId: string;
  readonly taskId: string;
}

export interface RemoteDeviceTaskApproveCommandV1 {
  readonly commandId: string;
  readonly workspaceId: string;
  readonly taskId: string;
  readonly actionId: string;
  readonly approvalId: string;
  readonly capabilitySnapshotId: string;
  readonly connectionRevision: string;
  readonly normalizedInputDigest: string;
  readonly approvalExpiresAt: string;
}

export interface RemoteDeviceTaskRevokeCommandV1 {
  readonly commandId: string;
  readonly workspaceId: string;
  readonly taskId: string;
  readonly actionId?: string;
}

export interface RemoteDeviceCapabilitiesRequestedV1 {
  readonly kind: "device_capabilities_requested";
  readonly deviceId: string;
}

export interface RemoteDeviceTaskStatusRequestedV1 {
  readonly kind: "device_task_status_requested";
  readonly taskId: string;
}

export interface RemoteDeviceTaskApprovalRequestedV1 {
  readonly kind: "device_task_approval_requested";
  readonly taskId: string;
  readonly actionId: string;
}

export interface RemoteDeviceTaskRevocationRequestedV1 {
  readonly kind: "device_task_revocation_requested";
  readonly taskId: string;
  readonly actionId?: string;
}



/** Scoped details for a register read the PC operator assigned to this paired device. */
export interface RemoteRegisterReadReviewV1 {
  readonly taskId: string;
  readonly actionId: string;
  readonly targetLabel: string;
  /** Endpoint label for operator confirmation. Credentials and connection handles never cross this boundary. */
  readonly endpointLabel?: string;
  /** Human-readable impact declared by the capability snapshot. */
  readonly impact?: "read_only" | "reversible" | "mutating" | "irreversible" | "critical";
  /** The independent verification that will be performed after dispatch. */
  readonly verification?: string;
  /** The recovery behavior when the transport or verification result is inconclusive. */
  readonly recovery?: string;
  readonly unitId: number;
  readonly functionCode: 3 | 4;
  readonly address: number;
  readonly quantity: number;
  readonly shareReading: boolean;
  readonly status: DeviceTaskStatusV1;
  readonly expiresAt: string;
  readonly approval?: {
    readonly capabilitySnapshotId: string;
    readonly connectionRevision: string;
    readonly normalizedInputDigest: string;
  };
  readonly values?: readonly number[];
}

type RemoteOwnerReceiptCollaborationV1 = Omit<PcMobileCollaborationV1, "pendingArtifact" | "lastReceipt">;

export type RemoteOwnerReceiptPreparationV1 =
  | { readonly status: "pending" | "denied"; readonly collaboration: RemoteOwnerReceiptCollaborationV1 }
  | { readonly status: "ready"; readonly collaboration: RemoteOwnerReceiptCollaborationV1;
      readonly server: LingServerIdentityV1; readonly relay: LingServerRelayChannelV1;
      readonly pc: { readonly peerId: string; readonly peerEpoch: number };
      readonly mobile: { readonly peerId: string; readonly peerEpoch: number } };

/** Both peers explicitly select the same workspace, journal revision and pinned package. */
export interface RemoteArtifactSelectionV1 {
  readonly task: PcMobileTaskBindingV1;
  readonly artifact: DeveloperArtifactPinV1;
  readonly sizeBytes: number;
}

export type RemoteArtifactPreparationV1 = Extract<RemoteOwnerReceiptPreparationV1, { status: "ready" }> & {
  readonly offer: PcMobileArtifactOfferV1 & { readonly sizeBytes: number };
};

/** The Mobile operator selects a published resource revision in one paired workspace. */
export interface RemoteResourceSelectionV1 {
  readonly action: "activate" | "rollback";
  readonly workspaceBindingId: string;
  readonly deliveryId: string;
  readonly resourceId: string;
  readonly revision: string;
  readonly artifactDigest: string;
  readonly binding: DeviceResourceDeliveryBindingV1;
}

/** The Gateway scopes each operation to a single completed artifact transfer. */
export interface RemoteResourceRelayBindingV1 {
  readonly selection: RemoteResourceSelectionV1;
  readonly operationId: string;
  readonly transferId: string;
  readonly totalBytes: number;
  readonly expiresAt: string;
}

export interface RemoteResourcePreparationV1 {
  readonly binding: RemoteResourceRelayBindingV1;
  readonly delivery: DeviceResourceDeliveryRecordV1;
}

export interface RemoteResourceChunkV1 {
  readonly binding: RemoteResourceRelayBindingV1;
  readonly offset: number;
  readonly bytesBase64Url: string;
}

/** A successful receipt requires readback on the selected device. */
export interface RemoteResourceReceiptV1 {
  readonly binding: RemoteResourceRelayBindingV1;
  readonly verified: boolean;
}
