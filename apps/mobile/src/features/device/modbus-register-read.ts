import { isMobileModbusTcpProfileV1, type DeviceActionRequestV1, type MobileDeviceExecutionRecordV1 } from "@ling-stack/contracts";

import { deviceHost, numberInRange } from "./device-network-input.ts";
import { MobileDeviceExecutionFacade, type MobileDeviceExecutionStorage } from "../../device/mobile-device-execution.ts";
import type { MobileDeviceTransportBridgeFactory } from "../../device/mobile-device-transport-bridge.ts";

export interface RegisterForm {
  host: string;
  port: string;
  unitId: string;
  address: string;
}

export type MobileNetworkTransport = "lan" | "usb_ethernet";

export interface RegisterTarget {
  host: string;
  port: number;
  unitId: number;
  address: number;
}

export interface RegisterWriteConfirmation {
  readonly target: RegisterTarget;
  readonly action: DeviceActionRequestV1;
}

export function registerTarget(form: RegisterForm): RegisterTarget {
  return {
    host: deviceHost(form.host), port: numberInRange(form.port, 1, 65535, "端口"),
    unitId: numberInRange(form.unitId, 0, 255, "Unit ID"), address: numberInRange(form.address, 0, 65535, "寄存器地址"),
  };
}

export function registerValue(value: string): number {
  return numberInRange(value, 0, 65_535, "寄存器值");
}

export async function readHoldingRegister(
  target: RegisterTarget, taskId: string, ownerId: string, storage: MobileDeviceExecutionStorage,
  bridgeFactory: (targetDeviceId: string) => MobileDeviceTransportBridgeFactory,
  transport: MobileNetworkTransport = "lan",
): Promise<MobileDeviceExecutionRecordV1> {
  const targetDeviceId = `${taskId}:target`;
  const profileRevision = `${taskId}:profile`;
  const facade = new MobileDeviceExecutionFacade({ ownerId, storage, bridgeFactory: bridgeFactory(targetDeviceId) });
  const binding = {
    transport, protocol: "modbus_tcp" as const,
    endpointRef: `${transport === "lan" ? "lan" : "usb-ethernet"}://${target.host}:${target.port}`, connectionRevision: `${taskId}:connection`,
    protocolProfile: { schemaVersion: "1.0" as const, host: target.host, port: target.port, unitId: target.unitId, profileRevision },
    requiresOsPermission: false, requiresTargetAuthorization: true, networkScoped: true,
  };
  const action: DeviceActionRequestV1 = {
    actionId: `${taskId}:read`, taskId, targetDeviceId, capabilityId: "modbus.read_holding_registers",
    capabilitySchemaVersion: "1.0", capabilitySnapshotId: profileRevision, idempotencyKey: `${taskId}:read`,
    normalizedInput: { transactionId: 1, unitId: target.unitId, address: target.address, quantity: 1 },
  };
  await facade.createTask({ taskId, targetDeviceId, binding });
  await facade.authorizeTarget(taskId);
  await facade.connect(taskId);
  try {
    const record = await facade.dispatch(taskId, { attemptId: `${taskId}:attempt`, action, requiresApproval: false, approved: false });
    if (record.taskStatus === "verifying") await facade.verify(taskId, action);
  } finally {
    await facade.disconnect(taskId);
  }
  return facade.restore(taskId);
}

/**
 * Executes one explicitly confirmed Modbus FC06 write on a phone-owned task.
 * The confirmation callback runs before the approval is persisted.  The
 * approval is then bound to the action digest and current connection revision
 * by the Mobile execution journal before any write frame is sent.
 */
export async function writeSingleRegister(
  target: RegisterTarget,
  value: number,
  taskId: string,
  ownerId: string,
  storage: MobileDeviceExecutionStorage,
  bridgeFactory: (targetDeviceId: string) => MobileDeviceTransportBridgeFactory,
  confirm: (input: RegisterWriteConfirmation) => Promise<boolean>,
  transport: MobileNetworkTransport = "lan",
): Promise<MobileDeviceExecutionRecordV1> {
  if (!Number.isSafeInteger(value) || value < 0 || value > 65_535) throw new Error("寄存器值需要填写 0–65535 之间的整数。");
  const targetDeviceId = `${taskId}:target`;
  const profileRevision = `${taskId}:profile`;
  const facade = new MobileDeviceExecutionFacade({ ownerId, storage, bridgeFactory: bridgeFactory(targetDeviceId) });
  const binding = {
    transport, protocol: "modbus_tcp" as const,
    endpointRef: `${transport === "lan" ? "lan" : "usb-ethernet"}://${target.host}:${target.port}`, connectionRevision: `${taskId}:connection`,
    protocolProfile: { schemaVersion: "1.0" as const, host: target.host, port: target.port, unitId: target.unitId, profileRevision },
    requiresOsPermission: false, requiresTargetAuthorization: true, networkScoped: true,
  };
  const action: DeviceActionRequestV1 = {
    actionId: `${taskId}:write`, taskId, targetDeviceId, capabilityId: "modbus.write_single_register",
    capabilitySchemaVersion: "1.0", capabilitySnapshotId: profileRevision, idempotencyKey: `${taskId}:write`,
    normalizedInput: { transactionId: 1, unitId: target.unitId, address: target.address, value },
    expectedVerification: { address: target.address, values: [value] },
  };
  await facade.createTask({ taskId, targetDeviceId, binding });
  await facade.authorizeTarget(taskId);
  await facade.connect(taskId);
  try {
    if (!(await confirm({ target, action }))) return facade.restore(taskId);
    const expiresAt = new Date(Date.now() + 60_000).toISOString();
    await facade.approveAction(taskId, action, expiresAt);
    const record = await facade.dispatch(taskId, { attemptId: `${taskId}:attempt`, action, requiresApproval: true, approved: true });
    if (record.taskStatus === "verifying") return await facade.verify(taskId, action);
    return record;
  } finally {
    await facade.disconnect(taskId);
  }
}

export function registerReading(record: MobileDeviceExecutionRecordV1) {
  const profile = record.binding.protocolProfile;
  if ((!record.taskId.startsWith("modbus_read_") && !record.taskId.startsWith("modbus_write_"))
    || record.binding.protocol !== "modbus_tcp" || !isMobileModbusTcpProfileV1(profile)) return;
  const operation = record.taskId.startsWith("modbus_write_") ? "write" as const : "read" as const;
  const verification = record.lastVerification;
  const rule = verification?.rule;
  const verified = record.taskStatus === "succeeded" && verification?.status === "verified"
    && record.lastReceipt?.status === "completed" && verification.actionId === record.lastReceipt.actionId
    && verification.actionId === record.currentAttempt?.actionId;
  let reading: { address: number; value: number; at: string } | undefined;
  if (operation === "read" && verified
    && rule && typeof rule === "object" && "functionCode" in rule && rule.functionCode === 3 && rule.unitId === profile.unitId
    && typeof rule.address === "number" && Array.isArray(rule.values) && rule.values.length === 1
    && typeof rule.values[0] === "number") {
    reading = { address: rule.address, value: rule.values[0], at: verification.checkedAt };
  }
  const write = operation === "write" && verified && rule && typeof rule === "object" && "address" in rule && "values" in rule
    && typeof rule.address === "number" && Array.isArray(rule.values) && rule.values.length === 1 && typeof rule.values[0] === "number"
    ? { address: rule.address, value: rule.values[0], at: verification.checkedAt } : undefined;
  const status = (reading || write) ? "已验证" : record.taskStatus === "unknown" ? "结果待确认"
    : record.taskStatus === "failed" ? (operation === "write" ? "写入失败" : "读取失败")
    : operation === "write" ? "未完成写入" : "未完成读取";
  return { taskId: record.taskId, ownerId: record.ownerId, operation, journalRevision: record.journal.at(-1)?.sequence ?? 0,
    shareable: !!record.currentAttempt && ["succeeded", "failed", "unknown"].includes(record.taskStatus), host: profile.host, port: profile.port, unitId: profile.unitId, status,
    at: reading?.at ?? write?.at ?? record.updatedAt, reading, write, detail: record.lastReceipt?.redactedDetails ?? record.lastVerification?.reason };
}
