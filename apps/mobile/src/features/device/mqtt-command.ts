import type {
  DeviceActionRequestV1,
  JsonValue,
  MobileDeviceExecutionRecordV1,
  MobileMqttProfileV1,
} from "@ling-stack/contracts";

import { MobileDeviceExecutionFacade, type MobileDeviceExecutionStorage } from "../../device/mobile-device-execution.ts";
import type { MobileDeviceTransportBridgeFactory } from "../../device/mobile-device-transport-bridge.ts";

export interface MqttCommandTarget {
  readonly transport: "lan" | "usb_ethernet";
  readonly host: string;
  readonly port: number;
  readonly capabilityId: string;
  readonly commandTopic: string;
  readonly stateTopic: string;
  readonly commandValuePath: string;
  readonly stateValuePath: string;
  readonly freshnessTtlMs: number;
  readonly timeoutMs: number;
  /** Lowercase SHA-256 digest of the pinned DER broker certificate. */
  readonly tlsCertificateSha256?: string;
}

export interface MqttCommandConfirmation {
  readonly target: MqttCommandTarget;
  readonly action: DeviceActionRequestV1;
  readonly value: JsonValue;
}

const pathPattern = /^[A-Za-z_][A-Za-z0-9_.-]*(?:\.[A-Za-z_][A-Za-z0-9_.-])*$/u;
const topicPattern = /^[^\u0000-\u001f\u007f#+]+$/u;

export function mqttCommandTarget(input: MqttCommandTarget): MqttCommandTarget {
  if (!/^[a-zA-Z0-9.-]+$/u.test(input.host.trim())) throw new Error("MQTT 主机需要填写 IPv4 地址或主机名。");
  if (!Number.isSafeInteger(input.port) || input.port < 1 || input.port > 65_535) throw new Error("MQTT 端口需要填写 1–65535。");
  if (!input.capabilityId.trim() || !input.commandTopic.trim() || !input.stateTopic.trim()
    || !topicPattern.test(input.commandTopic) || !topicPattern.test(input.stateTopic)) throw new Error("MQTT topic 不能为空，也不能包含通配符或控制字符。");
  if (input.commandTopic.trim() === input.stateTopic.trim()) throw new Error("命令和状态需要使用不同的 topic，以免把命令回显当成设备状态。");
  if (!pathPattern.test(input.commandValuePath) || !pathPattern.test(input.stateValuePath)) throw new Error("MQTT JSON 路径格式无效。");
  if (!Number.isSafeInteger(input.freshnessTtlMs) || input.freshnessTtlMs < 1 || input.freshnessTtlMs > 86_400_000) throw new Error("状态新鲜度需要填写 1–86400000 毫秒。");
  if (!Number.isSafeInteger(input.timeoutMs) || input.timeoutMs < 1 || input.timeoutMs > 86_400_000) throw new Error("超时需要填写 1–86400000 毫秒。");
  if (input.tlsCertificateSha256 !== undefined && !/^[0-9a-f]{64}$/u.test(input.tlsCertificateSha256.trim())) {
    throw new Error("MQTT TLS 证书 SHA-256 需要填写 64 位小写十六进制值。");
  }
  return {
    ...input,
    host: input.host.trim(),
    capabilityId: input.capabilityId.trim(),
    commandTopic: input.commandTopic.trim(),
    stateTopic: input.stateTopic.trim(),
    commandValuePath: input.commandValuePath.trim(),
    stateValuePath: input.stateValuePath.trim(),
    ...(input.tlsCertificateSha256 === undefined ? {} : { tlsCertificateSha256: input.tlsCertificateSha256.trim() }),
  };
}

export function parseMqttJsonValue(raw: string): JsonValue {
  let value: unknown;
  try { value = JSON.parse(raw); } catch (error) { throw new Error("MQTT 写入值必须是合法 JSON。", { cause: error }); }
  if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean" || Array.isArray(value)
    || (typeof value === "object" && value !== null)) return value as JsonValue;
  throw new Error("MQTT 写入值必须是 JSON 值。");
}

export function setMqttJsonPath(path: string, value: JsonValue): JsonValue {
  if (!pathPattern.test(path)) throw new Error("MQTT JSON 路径格式无效。");
  const segments = path.split(".");
  const root: Record<string, JsonValue> = {};
  let current = root;
  segments.forEach((segment, index) => {
    if (index === segments.length - 1) current[segment] = value;
    else {
      const child: Record<string, JsonValue> = {};
      current[segment] = child;
      current = child;
    }
  });
  return root;
}

export async function executeMqttCommand(
  target: MqttCommandTarget,
  value: JsonValue,
  taskId: string,
  ownerId: string,
  storage: MobileDeviceExecutionStorage,
  bridgeFactory: (targetDeviceId: string, ownerId: string, now?: () => string) => MobileDeviceTransportBridgeFactory,
  confirm: (input: MqttCommandConfirmation) => Promise<boolean>,
  now?: () => string,
): Promise<MobileDeviceExecutionRecordV1> {
  const clockNow = now ?? (() => new Date().toISOString());
  const selected = mqttCommandTarget(target);
  const targetDeviceId = `${taskId}:target`;
  const profileRevision = `${taskId}:profile`;
  const profile: MobileMqttProfileV1 = {
    schemaVersion: "1.0",
    capabilityId: selected.capabilityId,
    commandTopic: selected.commandTopic,
    stateTopic: selected.stateTopic,
    commandValuePath: selected.commandValuePath,
    stateValuePath: selected.stateValuePath,
    profileRevision,
    freshnessTtlMs: selected.freshnessTtlMs,
    timeoutMs: selected.timeoutMs,
    ...(selected.tlsCertificateSha256 === undefined ? {} : { tlsCertificateSha256: selected.tlsCertificateSha256 }),
  };
  const binding = {
    transport: selected.transport,
    protocol: "mqtt" as const,
    endpointRef: `${selected.tlsCertificateSha256 === undefined ? "mqtt" : "mqtts"}://${selected.host}:${selected.port}`,
    connectionRevision: `${taskId}:connection`,
    protocolProfile: profile,
    requiresOsPermission: false,
    requiresTargetAuthorization: true,
    networkScoped: true,
  };
  const action: DeviceActionRequestV1 = {
    actionId: `${taskId}:command`,
    taskId,
    targetDeviceId,
    capabilityId: selected.capabilityId,
    capabilitySchemaVersion: "1.0",
    capabilitySnapshotId: profileRevision,
    idempotencyKey: `${taskId}:command`,
    normalizedInput: setMqttJsonPath(selected.commandValuePath, value),
  };
  const facade = new MobileDeviceExecutionFacade({ ownerId, storage, bridgeFactory: bridgeFactory(targetDeviceId, ownerId, clockNow), now: clockNow });
  await facade.createTask({ taskId, targetDeviceId, binding });
  if (!(await confirm({ target: selected, action, value }))) return facade.restore(taskId);
  await facade.authorizeTarget(taskId);
  await facade.connect(taskId);
  try {
    await facade.approveAction(taskId, action, new Date(Date.parse(clockNow()) + 60_000).toISOString());
    const record = await facade.dispatch(taskId, { attemptId: `${taskId}:attempt`, action, requiresApproval: true, approved: true });
    if (record.taskStatus === "verifying") return await facade.verify(taskId, action);
    return record;
  } finally {
    await facade.disconnect(taskId);
  }
}
