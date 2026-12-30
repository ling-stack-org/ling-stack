import type {
  RemoteDeviceCapabilitiesCommandV1,
  RemoteDeviceCapabilitiesSnapshotV1,
  RemoteDeviceListCommandV1,
  RemoteDeviceListSnapshotV1,
  RemoteDeviceTaskApproveCommandV1,
  RemoteDeviceTaskRevokeCommandV1,
  RemoteDeviceTaskSnapshotV1,
  RemoteDeviceTaskStatusCommandV1,
} from "@ling-stack/contracts";

/**
 * Narrow bridge used by the Remote Gateway. The implementation owns the device
 * credentials and broker; this interface only returns redacted projections and
 * accepts exact approval/revoke requests.
 */
export interface RemoteDeviceTaskFacade {
  listDevices(command: RemoteDeviceListCommandV1): RemoteDeviceListSnapshotV1;
  getCapabilities(command: RemoteDeviceCapabilitiesCommandV1): RemoteDeviceCapabilitiesSnapshotV1;
  getTaskStatus(command: RemoteDeviceTaskStatusCommandV1): RemoteDeviceTaskSnapshotV1;
  approveTask(command: RemoteDeviceTaskApproveCommandV1): RemoteDeviceTaskSnapshotV1;
  revokeTask(command: RemoteDeviceTaskRevokeCommandV1): RemoteDeviceTaskSnapshotV1;
}
