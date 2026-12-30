import {
  isMobileBacnetIpProfileV1, isMobileCoapProfileV1,
  type DeviceActionRequestV1, type MobileBacnetIpProfileV1, type MobileCoapProfileV1, type MobileDeviceExecutionRecordV1,
} from "@ling-stack/contracts";
import { isMobileCoapResourcePath, type MobileUdpProtocolV1 } from "../../device/mobile-bacnet-coap-bridge.ts";
import { mobileDeviceDigest } from "../../device/mobile-device-digest.ts";
import { MobileDeviceExecutionFacade, type MobileDeviceExecutionStorage } from "../../device/mobile-device-execution.ts";
import type { MobileDeviceTransportBridgeFactory } from "../../device/mobile-device-transport-bridge.ts";
import { deviceHost, numberInRange } from "./device-network-input.ts";
import type { MobileNetworkTransport } from "./modbus-register-read.ts";

export type UdpReadForm = { host: string; port: string } & (
  | { protocol: "bacnet_ip"; objectType: string; objectInstance: string; propertyId: string }
  | { protocol: "coap"; path: string }
);

type ReadProfile = MobileBacnetIpProfileV1 | MobileCoapProfileV1;

function readProfile(form: UdpReadForm, taskId: string, nonce: number): ReadProfile {
  const host = deviceHost(form.host);
  if (/^[0-9.]+$/.test(host)) {
    const parts = host.split(".");
    if (parts.length !== 4 || parts.some(part => Number(part) > 255 || String(Number(part)) !== part)
      || Number(parts[0]) === 0 || Number(parts[0]) >= 224) throw new Error("请填写单个设备的 IPv4 地址。");
  }
  const port = numberInRange(form.port, 1, 65535, "端口");
  const base = { schemaVersion: "1.0" as const, host, port, profileRevision: `${taskId}:profile` };
  if (form.protocol === "bacnet_ip") return {
    ...base, invokeId: nonce & 255,
    objectType: numberInRange(form.objectType, 0, 1023, "对象类型"),
    objectInstance: numberInRange(form.objectInstance, 0, 4194303, "对象实例"),
    propertyId: numberInRange(form.propertyId, 0, 4294967295, "属性编号"),
  };
  if (!isMobileCoapResourcePath(form.path)) throw new Error("请填写以 / 开头的资源路径，不含空格、查询串或片段。");
  return { ...base, method: "get", path: form.path };
}

function resource(profile: ReadProfile): string {
  return "path" in profile ? `GET ${profile.path}`
    : `对象 ${profile.objectType} · 实例 ${profile.objectInstance} · 属性 ${profile.propertyId}`;
}

export async function readUdpResource(
  form: UdpReadForm, taskId: string, ownerId: string, storage: MobileDeviceExecutionStorage,
  bridgeFactory: (targetDeviceId: string) => MobileDeviceTransportBridgeFactory,
  confirm: (endpoint: string, resource: string) => Promise<boolean>,
  transport: MobileNetworkTransport = "lan",
): Promise<MobileDeviceExecutionRecordV1 | undefined> {
  const nonce = Number.parseInt(mobileDeviceDigest(taskId).slice(0, 4), 16);
  const profile = readProfile(form, taskId, nonce);
  const protocol = form.protocol;
  const endpointRef = `${transport === "lan" ? (protocol === "bacnet_ip" ? "bacnet-ip" : "coap") : "usb-ethernet"}://${profile.host}:${profile.port}`;
  const targetDeviceId = "udp:" + mobileDeviceDigest([ownerId, endpointRef, resource(profile)]);
  const action: DeviceActionRequestV1 = {
    actionId: `${taskId}:read`, taskId, targetDeviceId, capabilitySchemaVersion: "1.0",
    capabilityId: protocol === "bacnet_ip" ? "bacnet.read_property" : "coap.get",
    capabilitySnapshotId: profile.profileRevision, idempotencyKey: `${taskId}:read`,
    normalizedInput: "invokeId" in profile
      ? { invokeId: profile.invokeId, objectType: profile.objectType, objectInstance: profile.objectInstance, propertyId: profile.propertyId }
      : { messageId: nonce },
  };
  if (!await confirm(endpointRef, resource(profile))) return;
  const expiresAt = new Date(Date.now() + 60_000).toISOString();
  const execution = new MobileDeviceExecutionFacade({ ownerId, storage, bridgeFactory: bridgeFactory(targetDeviceId) });
  await execution.createTask({ taskId, targetDeviceId, binding: {
    transport, protocol, endpointRef, connectionRevision: `${taskId}:connection`, protocolProfile: profile,
    requiresOsPermission: false, requiresTargetAuthorization: true, networkScoped: true,
  } });
  await execution.authorizeTarget(taskId);
  await execution.connect(taskId);
  try {
    await execution.approveAction(taskId, action, expiresAt);
    const result = await execution.dispatch(taskId, { attemptId: `${taskId}:attempt`, action, requiresApproval: true, approved: true });
    if (result.taskStatus === "verifying") await execution.verify(taskId, action);
  } finally {
    await execution.disconnect(taskId);
  }
  return execution.restore(taskId);
}

export function udpReading(record: MobileDeviceExecutionRecordV1, protocol: MobileUdpProtocolV1) {
  const profile = record.binding.protocolProfile;
  if (record.binding.protocol !== protocol || !((protocol === "bacnet_ip" && isMobileBacnetIpProfileV1(profile))
    || (protocol === "coap" && isMobileCoapProfileV1(profile) && profile.method === "get"))) return;
  const verification = record.lastVerification;
  const rule = verification?.rule;
  const value = record.taskStatus === "succeeded" && verification?.status === "verified"
    && verification.actionId === record.lastReceipt?.actionId && record.lastReceipt.status === "completed"
    && rule && typeof rule === "object" && "protocol" in rule && rule.protocol === protocol
    && rule.profileRevision === profile.profileRevision && typeof rule.value === "string" ? rule.value : undefined;
  const status = value !== undefined ? "已验证" : record.taskStatus === "failed" ? "设备拒绝"
    : record.taskStatus === "unknown" ? "结果待确认" : "未完成读取";
  return { taskId: record.taskId, endpoint: `${profile.host}:${profile.port}`, resource: resource(profile),
    value, status, detail: record.lastReceipt?.redactedDetails ?? verification?.reason,
    at: verification?.checkedAt ?? record.updatedAt };
}
