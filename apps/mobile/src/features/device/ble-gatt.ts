import type {
  DeviceActionRequestV1,
  MobileBleGattProfileV1,
  MobileBleGattServiceSnapshotV1,
  MobileDeviceExecutionRecordV1,
} from "@ling-stack/contracts";

import { MobileDeviceExecutionFacade, type MobileDeviceExecutionStorage } from "../../device/mobile-device-execution.ts";
import { validateBleGattValue, type MobileBleGattAdapter } from "../../device/mobile-ble-gatt-bridge.ts";
import type { MobileDeviceTransportBridgeFactory } from "../../device/mobile-device-transport-bridge.ts";

export interface BleGattReadTarget {
  readonly peripheralId: string;
  readonly serviceUuid: string;
  readonly characteristicUuid: string;
  readonly profileRevision: string;
}

export interface BleGattWriteConfirmation {
  readonly target: BleGattWriteTarget;
  readonly action: DeviceActionRequestV1;
}

export interface BleGattWriteTarget extends BleGattReadTarget {
  readonly writeCharacteristicUuid: string;
  readonly writeWithResponse: boolean;
  readonly maxWriteBytes: number;
}

export interface BleGattSelection {
  readonly peripheralId: string;
  readonly services: readonly MobileBleGattServiceSnapshotV1[];
  readonly service?: MobileBleGattServiceSnapshotV1;
  readonly readCharacteristicUuid?: string;
  readonly writeCharacteristicUuid?: string;
  readonly writeWithResponse?: boolean;
}

/** Discovery belongs to one peripheral. Keep the scan filter independent of manual service selection. */
export function selectBleGattPeripheral(peripheralId: string, services: BleGattSelection["services"] = []): BleGattSelection {
  return { peripheralId, services };
}

export function selectBleGattAttribute(
  selection: BleGattSelection,
  service: MobileBleGattServiceSnapshotV1,
  choice?: { readonly uuid: string; readonly property: "read" | "write" | "write_without_response" },
): BleGattSelection {
  if (!selection.services.includes(service)) return selection;
  const reset = { peripheralId: selection.peripheralId, services: selection.services, service };
  if (!choice) return reset;
  const characteristic = service.characteristics.find(item => item.uuid === choice.uuid);
  if (!characteristic?.properties.includes(choice.property)) return selection;
  const current = service === selection.service ? selection : reset;
  return choice.property === "read"
    ? { ...current, readCharacteristicUuid: choice.uuid }
    : { ...current, writeCharacteristicUuid: choice.uuid, writeWithResponse: choice.property === "write" };
}

export interface BleGattPermissionRequest {
  (): Promise<boolean>;
}

export interface BleGattScanner {
  scan(serviceUuid?: string): Promise<readonly unknown[]>;
}

export async function scanBleGatt(
  scanner: BleGattScanner,
  requestPermission: BleGattPermissionRequest,
  serviceUuid?: string,
): Promise<readonly unknown[]> {
  if (!(await requestPermission())) return [];
  return scanner.scan(serviceUuid);
}

export async function readBleGatt(
  target: BleGattReadTarget,
  taskId: string,
  ownerId: string,
  storage: MobileDeviceExecutionStorage,
  bridgeFactory: (targetDeviceId: string) => MobileDeviceTransportBridgeFactory,
  requestPermission: BleGattPermissionRequest,
): Promise<MobileDeviceExecutionRecordV1> {
  const targetDeviceId = `${taskId}:target`;
  const facade = new MobileDeviceExecutionFacade({ ownerId, storage, bridgeFactory: bridgeFactory(targetDeviceId) });
  const binding = createBinding(target);
  const action: DeviceActionRequestV1 = {
    actionId: `${taskId}:read`, taskId, targetDeviceId, capabilityId: "ble.gatt.read",
    capabilitySchemaVersion: "1.0", capabilitySnapshotId: target.profileRevision, idempotencyKey: `${taskId}:read`,
    normalizedInput: { serviceUuid: target.serviceUuid, characteristicUuid: target.characteristicUuid },
  };
  await facade.createTask({ taskId, targetDeviceId, binding });
  if (!(await requestPermission())) {
    await facade.denyOsPermission(taskId);
    return facade.restore(taskId);
  }
  await facade.grantOsPermission(taskId);
  await facade.authorizeTarget(taskId);
  await facade.connect(taskId);
  try {
    const record = await facade.dispatch(taskId, { attemptId: `${taskId}:attempt`, action, requiresApproval: false, approved: false });
    if (record.taskStatus === "verifying") return await facade.verify(taskId, action);
    return record;
  } finally {
    await facade.disconnect(taskId);
  }
}

export async function writeBleGatt(
  target: BleGattWriteTarget,
  payloadBase64: string,
  taskId: string,
  ownerId: string,
  storage: MobileDeviceExecutionStorage,
  bridgeFactory: (targetDeviceId: string) => MobileDeviceTransportBridgeFactory,
  requestPermission: BleGattPermissionRequest,
  confirm: (input: BleGattWriteConfirmation) => Promise<boolean>,
): Promise<MobileDeviceExecutionRecordV1> {
  validateBleGattValue(payloadBase64, target.maxWriteBytes);
  const targetDeviceId = `${taskId}:target`;
  const facade = new MobileDeviceExecutionFacade({ ownerId, storage, bridgeFactory: bridgeFactory(targetDeviceId) });
  const binding = createBinding(target);
  const action: DeviceActionRequestV1 = {
    actionId: `${taskId}:write`, taskId, targetDeviceId, capabilityId: "ble.gatt.write",
    capabilitySchemaVersion: "1.0", capabilitySnapshotId: target.profileRevision, idempotencyKey: `${taskId}:write`,
    normalizedInput: {
      serviceUuid: target.serviceUuid, characteristicUuid: target.writeCharacteristicUuid,
      payloadBase64, withResponse: target.writeWithResponse,
    },
    expectedVerification: { serviceUuid: target.serviceUuid, characteristicUuid: target.characteristicUuid, valueBase64: payloadBase64 },
  };
  await facade.createTask({ taskId, targetDeviceId, binding });
  if (!(await requestPermission())) {
    await facade.denyOsPermission(taskId);
    return facade.restore(taskId);
  }
  await facade.grantOsPermission(taskId);
  if (!(await confirm({ target, action }))) return facade.restore(taskId);
  await facade.authorizeTarget(taskId);
  await facade.connect(taskId);
  try {
    await facade.approveAction(taskId, action, new Date(Date.now() + 60_000).toISOString());
    const record = await facade.dispatch(taskId, { attemptId: `${taskId}:attempt`, action, requiresApproval: true, approved: true });
    if (record.taskStatus === "verifying") return await facade.verify(taskId, action);
    return record;
  } finally {
    await facade.disconnect(taskId);
  }
}

function createBinding(target: BleGattReadTarget | BleGattWriteTarget) {
  const profile: MobileBleGattProfileV1 = {
    schemaVersion: "1.0", peripheralId: target.peripheralId, serviceUuid: target.serviceUuid,
    readCharacteristicUuid: target.characteristicUuid,
    ...("writeCharacteristicUuid" in target ? { writeCharacteristicUuid: target.writeCharacteristicUuid } : {}),
    writeWithResponse: "writeWithResponse" in target ? target.writeWithResponse : true,
    maxWriteBytes: "maxWriteBytes" in target ? target.maxWriteBytes : 512,
    profileRevision: target.profileRevision,
  };
  return {
    transport: "ble_gatt" as const, protocol: "ble_gatt" as const,
    endpointRef: `ble://${target.peripheralId}`, connectionRevision: `${target.profileRevision}:connection`,
    protocolProfile: profile, requiresOsPermission: true, requiresTargetAuthorization: true, networkScoped: false,
  };
}

export function createBleGattScanner(adapter: Pick<MobileBleGattAdapter, "discover"> & { scan?: (serviceUuid?: string) => Promise<readonly unknown[]> }): BleGattScanner {
  if (!adapter.scan) throw new Error("BLE scan is unavailable");
  return { scan: adapter.scan.bind(adapter) };
}
