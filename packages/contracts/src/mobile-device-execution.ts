import type {
  DeviceActionResultV1,
  DeviceTaskAttemptV1,
  DeviceTaskStatusV1,
  DeviceVerificationResultV1,
} from "./device.js";
import { isDeviceActionResultV1, isDeviceTaskAttemptV1, isDeviceVerificationResultV1 } from "./device.js";
import type { MobileBleGattProfileV1 } from "./device-mobile-ble.js";
import { isMobileBleGattProfileV1 } from "./device-mobile-ble.js";

export const MOBILE_DEVICE_EXECUTION_SCHEMA_VERSION_V1 = "1.0" as const;

export const MOBILE_TRANSPORT_KINDS_V1 = [
  "ble_gatt",
  "usb_host",
  "lan",
  "usb_ethernet",
  "local_bridge",
] as const;
export type MobileTransportKindV1 = (typeof MOBILE_TRANSPORT_KINDS_V1)[number];

export const MOBILE_PROTOCOL_KINDS_V1 = [
  "ble_gatt",
  "adb",
  "modbus_tcp",
  "modbus_rtu",
  "bacnet_ip",
  "mqtt",
  "coap",
  "vendor",
] as const;
export type MobileProtocolKindV1 = (typeof MOBILE_PROTOCOL_KINDS_V1)[number];

/**
 * The portable connection details needed by a Mobile Modbus TCP adapter.
 *
 * `connectionRevision` remains on the enclosing binding because it fences the
 * currently approved transport.  `profileRevision` identifies the protocol
 * configuration (host, port and unit) that the adapter must use.
 */
export interface MobileModbusTcpProfileV1 {
  readonly schemaVersion: "1.0";
  readonly host: string;
  readonly port: number;
  readonly unitId: number;
  readonly profileRevision: string;
}

/**
 * Portable MQTT command/state mapping used by the Mobile typed bridge.
 * Broker credentials and socket handles stay outside this profile and belong
 * to the injected platform adapter.
 */
export interface MobileMqttProfileV1 {
  readonly schemaVersion: "1.0";
  readonly capabilityId: string;
  readonly commandTopic: string;
  readonly stateTopic: string;
  readonly commandValuePath: string;
  readonly stateValuePath: string;
  readonly profileRevision: string;
  readonly freshnessTtlMs: number;
  readonly timeoutMs: number;
  /** SHA-256 of a DER peer certificate, required for mqtts endpoints. */
  readonly tlsCertificateSha256?: string;
}

/** Portable BACnet/IP ReadProperty selection for the Mobile UDP bridge. */
export interface MobileBacnetIpProfileV1 {
  readonly schemaVersion: "1.0";
  readonly host: string;
  readonly port: number;
  readonly invokeId: number;
  readonly objectType: number;
  readonly objectInstance: number;
  readonly propertyId: number;
  readonly profileRevision: string;
}

/** Portable CoAP request selection for the Mobile UDP bridge. */
export interface MobileCoapProfileV1 {
  readonly schemaVersion: "1.0";
  readonly host: string;
  readonly port: number;
  readonly method: "get" | "post" | "put" | "delete";
  readonly path: string;
  readonly query?: string;
  readonly profileRevision: string;
}

export const MOBILE_CONNECTION_STATES_V1 = [
  "disconnected",
  "connecting",
  "connected",
  "permission_required",
  "authorization_required",
  "offline",
  "failed",
] as const;
export type MobileConnectionStatusV1 = (typeof MOBILE_CONNECTION_STATES_V1)[number];

export const MOBILE_AUTHORIZATION_STATES_V1 = ["required", "granted", "denied"] as const;
export type MobileAuthorizationStateV1 = (typeof MOBILE_AUTHORIZATION_STATES_V1)[number];

export const MOBILE_FOREGROUND_STATES_V1 = ["active", "suspended"] as const;
export type MobileForegroundStateV1 = (typeof MOBILE_FOREGROUND_STATES_V1)[number];

export const MOBILE_JOURNAL_EVENT_KINDS_V1 = [
  "task_created",
  "permission_changed",
  "target_authorization_changed",
  "connection_changed",
  "action_approved",
  "dispatch_intent",
  "action_receipt",
  "verification",
  "app_suspended",
  "app_resumed",
  "reconciliation",
] as const;
export type MobileJournalEventKindV1 = (typeof MOBILE_JOURNAL_EVENT_KINDS_V1)[number];

export interface MobileTransportBindingV1 {
  readonly transport: MobileTransportKindV1;
  readonly protocol: MobileProtocolKindV1;
  readonly endpointRef: string;
  readonly connectionRevision: string;
  /** Monotonic local authorization revision captured when the target was approved. */
  readonly targetAuthorizationRevision?: string;
  readonly protocolProfile?: MobileModbusTcpProfileV1 | MobileBleGattProfileV1 | MobileMqttProfileV1 | MobileBacnetIpProfileV1 | MobileCoapProfileV1;
  readonly requiresOsPermission: boolean;
  readonly requiresTargetAuthorization: boolean;
  readonly networkScoped: boolean;
}

export interface MobileConnectionStateV1 {
  readonly state: MobileConnectionStatusV1;
  readonly connectionRevision: string;
  readonly changedAt: string;
  readonly errorCode?: "permission_denied" | "authentication_required" | "connection_failed" | "device_offline" | "target_changed";
  readonly redactedDetails?: string;
}

export interface MobileDeviceJournalEventV1 {
  readonly sequence: number;
  readonly kind: MobileJournalEventKindV1;
  readonly at: string;
  readonly taskStatus: DeviceTaskStatusV1;
  readonly connectionState: MobileConnectionStateV1;
  readonly detail?: string;
  readonly attemptId?: string;
  readonly observationIds?: readonly string[];
  readonly approvalExpiresAt?: string;
  readonly request?: {
    readonly actionId: string;
    readonly idempotencyKey: string;
    readonly digest: string;
  };
}

export interface MobileDeviceExecutionRecordV1 {
  readonly schemaVersion: typeof MOBILE_DEVICE_EXECUTION_SCHEMA_VERSION_V1;
  readonly taskId: string;
  readonly ownerId: string;
  readonly targetDeviceId: string;
  readonly taskStatus: DeviceTaskStatusV1;
  readonly binding: MobileTransportBindingV1;
  readonly connection: MobileConnectionStateV1;
  readonly osPermission: MobileAuthorizationStateV1;
  readonly targetAuthorization: MobileAuthorizationStateV1;
  readonly foreground: MobileForegroundStateV1;
  /**
   * Event-stream generation owned by this task journal. Older records may omit
   * this field and are interpreted as generation one for compatibility.
   */
  readonly eventGeneration?: number;
  readonly currentAttempt?: DeviceTaskAttemptV1;
  readonly lastReceipt?: DeviceActionResultV1;
  readonly lastVerification?: DeviceVerificationResultV1;
  readonly journal: readonly MobileDeviceJournalEventV1[];
  readonly updatedAt: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isString = (value: unknown, max = 512): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max;

const isTimestamp = (value: unknown): value is string =>
  typeof value === "string" && Number.isFinite(Date.parse(value));

const isChoice = <T extends string>(value: unknown, choices: readonly T[]): value is T =>
  typeof value === "string" && choices.includes(value as T);

const hasOnlyKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const allowed = new Set(keys);
  return Object.keys(value).every((key) => allowed.has(key));
};

const isBoolean = (value: unknown): value is boolean => typeof value === "boolean";

const isIntegerInRange = (value: unknown, minimum: number, maximum: number): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= minimum && value <= maximum;

/**
 * Keep transport and protocol pairs explicit at the Mobile boundary.  A local
 * bridge is allowed to expose any protocol because its native implementation
 * owns the physical link; direct transports remain limited to protocols that
 * can actually run over that link.
 */
export function isMobileTransportProtocolCombinationV1(
  transport: unknown,
  protocol: unknown,
): transport is MobileTransportKindV1 {
  if (!isChoice(transport, MOBILE_TRANSPORT_KINDS_V1) || !isChoice(protocol, MOBILE_PROTOCOL_KINDS_V1)) {
    return false;
  }
  if (transport === "local_bridge" || protocol === "vendor") return true;
  if (protocol === "ble_gatt") return transport === "ble_gatt";
  if (protocol === "adb") return transport === "usb_host" || transport === "lan";
  if (protocol === "modbus_tcp" || protocol === "bacnet_ip" || protocol === "mqtt" || protocol === "coap") {
    return transport === "lan" || transport === "usb_ethernet";
  }
  if (protocol === "modbus_rtu") return transport === "usb_host";
  return false;
}

export function isMobileModbusTcpProfileV1(value: unknown): value is MobileModbusTcpProfileV1 {
  return isRecord(value)
    && hasOnlyKeys(value, ["schemaVersion", "host", "port", "unitId", "profileRevision"])
    && value.schemaVersion === "1.0"
    && isString(value.host, 255)
    && isIntegerInRange(value.port, 1, 65_535)
    && isIntegerInRange(value.unitId, 0, 255)
    && isString(value.profileRevision, 128);
}

export function isMobileMqttProfileV1(value: unknown): value is MobileMqttProfileV1 {
  return isRecord(value)
    && hasOnlyKeys(value, [
      "schemaVersion", "capabilityId", "commandTopic", "stateTopic", "commandValuePath",
      "stateValuePath", "profileRevision", "freshnessTtlMs", "timeoutMs", "tlsCertificateSha256",
    ])
    && value.schemaVersion === "1.0"
    && isString(value.capabilityId)
    && isString(value.commandTopic, 1_024) && value.commandTopic.trim() === value.commandTopic
    && !/[\u0000-\u001f\u007f#+]/u.test(value.commandTopic)
    && isString(value.stateTopic, 1_024) && value.stateTopic.trim() === value.stateTopic
    && !/[\u0000-\u001f\u007f#+]/u.test(value.stateTopic)
    && isString(value.commandValuePath, 256) && /^[A-Za-z_][A-Za-z0-9_.-]*(?:\.[A-Za-z_][A-Za-z0-9_.-])*$/u.test(value.commandValuePath)
    && isString(value.stateValuePath, 256) && /^[A-Za-z_][A-Za-z0-9_.-]*(?:\.[A-Za-z_][A-Za-z0-9_.-])*$/u.test(value.stateValuePath)
    && isString(value.profileRevision, 128)
    && isIntegerInRange(value.freshnessTtlMs, 1, 86_400_000)
    && isIntegerInRange(value.timeoutMs, 1, 86_400_000)
    && (value.tlsCertificateSha256 === undefined
      || (isString(value.tlsCertificateSha256, 64) && /^[0-9a-f]{64}$/u.test(value.tlsCertificateSha256)));
}

export function isMobileBacnetIpProfileV1(value: unknown): value is MobileBacnetIpProfileV1 {
  return isRecord(value)
    && hasOnlyKeys(value, ["schemaVersion", "host", "port", "invokeId", "objectType", "objectInstance", "propertyId", "profileRevision"])
    && value.schemaVersion === "1.0"
    && isString(value.host, 255)
    && isIntegerInRange(value.port, 1, 65_535)
    && isIntegerInRange(value.invokeId, 0, 255)
    && isIntegerInRange(value.objectType, 0, 1023)
    && isIntegerInRange(value.objectInstance, 0, 0x3fffff)
    && isIntegerInRange(value.propertyId, 0, 0xffffffff)
    && isString(value.profileRevision, 128);
}

export function isMobileCoapProfileV1(value: unknown): value is MobileCoapProfileV1 {
  return isRecord(value)
    && hasOnlyKeys(value, ["schemaVersion", "host", "port", "method", "path", "query", "profileRevision"])
    && value.schemaVersion === "1.0"
    && isString(value.host, 255)
    && isIntegerInRange(value.port, 1, 65_535)
    && isChoice(value.method, ["get", "post", "put", "delete"] as const)
    && isString(value.path, 1_024)
    && value.path.startsWith("/")
    && !/[\u0000-\u001f\u007f]/u.test(value.path)
    && (value.query === undefined || (isString(value.query, 1_024) && !/[\u0000-\u001f\u007f]/u.test(value.query)))
    && isString(value.profileRevision, 128);
}

export function isMobileTransportBindingV1(value: unknown): value is MobileTransportBindingV1 {
  return isRecord(value)
    && hasOnlyKeys(value, [
      "transport", "protocol", "endpointRef", "connectionRevision", "targetAuthorizationRevision", "protocolProfile", "requiresOsPermission",
      "requiresTargetAuthorization", "networkScoped",
    ])
    && isChoice(value.transport, MOBILE_TRANSPORT_KINDS_V1)
    && isChoice(value.protocol, MOBILE_PROTOCOL_KINDS_V1)
    && isMobileTransportProtocolCombinationV1(value.transport, value.protocol)
    && isString(value.endpointRef)
    && isString(value.connectionRevision)
    && (value.targetAuthorizationRevision === undefined || isString(value.targetAuthorizationRevision))
    && (value.protocol === "modbus_tcp"
      ? isMobileModbusTcpProfileV1(value.protocolProfile)
      : value.protocol === "ble_gatt"
        ? isMobileBleGattProfileV1(value.protocolProfile)
        : value.protocol === "mqtt"
          ? isMobileMqttProfileV1(value.protocolProfile)
          : value.protocol === "bacnet_ip"
            ? isMobileBacnetIpProfileV1(value.protocolProfile)
            : value.protocol === "coap"
              ? isMobileCoapProfileV1(value.protocolProfile)
          : value.protocolProfile === undefined)
    && isBoolean(value.requiresOsPermission)
    && isBoolean(value.requiresTargetAuthorization)
    && isBoolean(value.networkScoped);
}

export function isMobileConnectionStateV1(value: unknown): value is MobileConnectionStateV1 {
  return isRecord(value)
    && hasOnlyKeys(value, ["state", "connectionRevision", "changedAt", "errorCode", "redactedDetails"])
    && isChoice(value.state, MOBILE_CONNECTION_STATES_V1)
    && isString(value.connectionRevision)
    && isTimestamp(value.changedAt)
    && (value.errorCode === undefined || isChoice(value.errorCode, [
      "permission_denied", "authentication_required", "connection_failed", "device_offline", "target_changed",
    ] as const))
    && (value.redactedDetails === undefined || isString(value.redactedDetails, 1_024));
}

export function isMobileDeviceJournalEventV1(value: unknown): value is MobileDeviceJournalEventV1 {
  return isRecord(value)
    && hasOnlyKeys(value, ["sequence", "kind", "at", "taskStatus", "connectionState", "detail", "attemptId", "observationIds", "request", "approvalExpiresAt"])
    && typeof value.sequence === "number"
    && Number.isSafeInteger(value.sequence)
    && value.sequence > 0
    && isChoice(value.kind, MOBILE_JOURNAL_EVENT_KINDS_V1)
    && isTimestamp(value.at)
    && isChoice(value.taskStatus, [
      "created", "target_resolved", "capabilities_loaded", "planning", "awaiting_approval", "executing",
      "verifying", "succeeded", "partial", "failed", "cancelled", "unknown",
    ] as const)
    && isMobileConnectionStateV1(value.connectionState)
    && (value.kind === "action_approved"
      ? value.request !== undefined && isTimestamp(value.approvalExpiresAt) && Date.parse(value.approvalExpiresAt) > Date.parse(value.at as string)
      : value.approvalExpiresAt === undefined)
    && (value.request === undefined || ((value.kind === "action_approved" || (value.kind === "dispatch_intent" && isString(value.attemptId)))
      && isRecord(value.request) && hasOnlyKeys(value.request, ["actionId", "idempotencyKey", "digest"])
      && isString(value.request.actionId) && isString(value.request.idempotencyKey)
      && typeof value.request.digest === "string" && /^[a-f0-9]{64}$/u.test(value.request.digest)))
    && (value.detail === undefined || isString(value.detail, 1_024))
    && (value.attemptId === undefined || isString(value.attemptId))
    && (value.observationIds === undefined || (Array.isArray(value.observationIds) && value.observationIds.every((item) => isString(item))));
}

export function isMobileDeviceExecutionRecordV1(value: unknown): value is MobileDeviceExecutionRecordV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "schemaVersion", "taskId", "ownerId", "targetDeviceId", "taskStatus", "binding", "connection",
    "osPermission", "targetAuthorization", "foreground", "eventGeneration", "currentAttempt", "lastReceipt", "lastVerification",
    "journal", "updatedAt",
  ])) return false;
  return value.schemaVersion === MOBILE_DEVICE_EXECUTION_SCHEMA_VERSION_V1
    && isString(value.taskId)
    && isString(value.ownerId)
    && isString(value.targetDeviceId)
    && isChoice(value.taskStatus, [
      "created", "target_resolved", "capabilities_loaded", "planning", "awaiting_approval", "executing",
      "verifying", "succeeded", "partial", "failed", "cancelled", "unknown",
    ] as const)
    && isMobileTransportBindingV1(value.binding)
    && isMobileConnectionStateV1(value.connection)
    && isChoice(value.osPermission, MOBILE_AUTHORIZATION_STATES_V1)
    && isChoice(value.targetAuthorization, MOBILE_AUTHORIZATION_STATES_V1)
    && isChoice(value.foreground, MOBILE_FOREGROUND_STATES_V1)
    && (value.eventGeneration === undefined || isIntegerInRange(value.eventGeneration, 1, Number.MAX_SAFE_INTEGER))
    && Array.isArray(value.journal)
    && value.journal.length <= 4_096
    && value.journal.every((event, index) => isMobileDeviceJournalEventV1(event) && event.sequence === index + 1)
    && (value.currentAttempt === undefined || (isDeviceTaskAttemptV1(value.currentAttempt)
      && value.currentAttempt.taskId === value.taskId && value.currentAttempt.targetDeviceId === value.targetDeviceId
      && value.currentAttempt.ownerKind === "mobile" && value.currentAttempt.ownerId === value.ownerId))
    && (value.lastReceipt === undefined || (isDeviceActionResultV1(value.lastReceipt) && value.lastReceipt.actionId === value.currentAttempt?.actionId))
    && (value.lastVerification === undefined || (isDeviceVerificationResultV1(value.lastVerification) && value.lastVerification.actionId === value.currentAttempt?.actionId))
    && isTimestamp(value.updatedAt);
}
