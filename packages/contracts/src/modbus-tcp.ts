export const MODBUS_TCP_CONTRACT_VERSION_V1 = "1.0" as const;
export const MODBUS_TCP_PROTOCOL_ID_V1 = 0 as const;
export const MODBUS_TCP_DEFAULT_PORT_V1 = 502 as const;
export const MODBUS_TCP_MIN_ADU_BYTES_V1 = 8 as const;
export const MODBUS_TCP_MAX_ADU_BYTES_V1 = 260 as const;

export interface ModbusTcpConnectionProfileV1 {
  readonly schemaVersion: typeof MODBUS_TCP_CONTRACT_VERSION_V1;
  readonly host: string;
  readonly port: number;
  readonly unitId: number;
  readonly profileRevision: string;
  readonly connectionRevision: string;
}

export interface ModbusTcpFrameMetadataV1 {
  readonly schemaVersion: typeof MODBUS_TCP_CONTRACT_VERSION_V1;
  readonly direction: "request" | "response";
  readonly transactionId: number;
  readonly protocolId: typeof MODBUS_TCP_PROTOCOL_ID_V1;
  readonly unitId: number;
  readonly functionCode: number;
  readonly pduLength: number;
  readonly endpoint: string;
  readonly connectionRevision: string;
}

/**
 * A protocol capture record stores the exact ADU bytes alongside the decoded
 * identity needed to replay and audit the exchange without a live device.
 * Endpoint and connection revision are descriptive metadata; they do not grant
 * a connection or execution authority.
 */
export interface ModbusTcpCaptureRecordV1 {
  readonly schemaVersion: typeof MODBUS_TCP_CONTRACT_VERSION_V1;
  readonly sequence: number;
  readonly capturedAt: string;
  readonly direction: "request" | "response";
  readonly transactionId: number;
  readonly protocolId: typeof MODBUS_TCP_PROTOCOL_ID_V1;
  readonly unitId: number;
  readonly functionCode: number;
  readonly pduLength: number;
  readonly endpoint: string;
  readonly connectionRevision: string;
  readonly bytesHex: string;
}

export interface ModbusTcpCaptureSnapshotV1 {
  readonly schemaVersion: typeof MODBUS_TCP_CONTRACT_VERSION_V1;
  readonly captureId: string;
  readonly createdAt: string;
  readonly endpoint: string;
  readonly connectionRevision: string;
  readonly records: readonly ModbusTcpCaptureRecordV1[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isBoundedString = (value: unknown, max = 512): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max;

const isIntegerInRange = (value: unknown, minimum: number, maximum: number): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= minimum && value <= maximum;

const hasOnlyKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const allowed = new Set(keys);
  return Object.keys(value).every(key => allowed.has(key));
};

export function isModbusTcpConnectionProfileV1(value: unknown): value is ModbusTcpConnectionProfileV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "schemaVersion", "host", "port", "unitId", "profileRevision", "connectionRevision",
  ])) return false;
  return value.schemaVersion === MODBUS_TCP_CONTRACT_VERSION_V1
    && isBoundedString(value.host, 255)
    && isIntegerInRange(value.port, 1, 65_535)
    && isIntegerInRange(value.unitId, 0, 255)
    && isBoundedString(value.profileRevision, 128)
    && isBoundedString(value.connectionRevision, 128);
}

export function isModbusTcpFrameMetadataV1(value: unknown): value is ModbusTcpFrameMetadataV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "schemaVersion", "direction", "transactionId", "protocolId", "unitId", "functionCode",
    "pduLength", "endpoint", "connectionRevision",
  ])) return false;
  return value.schemaVersion === MODBUS_TCP_CONTRACT_VERSION_V1
    && (value.direction === "request" || value.direction === "response")
    && isIntegerInRange(value.transactionId, 0, 65_535)
    && value.protocolId === MODBUS_TCP_PROTOCOL_ID_V1
    && isIntegerInRange(value.unitId, 0, 255)
    && isIntegerInRange(value.functionCode, 1, 255)
    && isIntegerInRange(value.pduLength, 2, MODBUS_TCP_MAX_ADU_BYTES_V1 - 6)
    && isBoundedString(value.endpoint, 320)
    && isBoundedString(value.connectionRevision, 128);
}

export function isModbusTcpCaptureRecordV1(value: unknown): value is ModbusTcpCaptureRecordV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "schemaVersion", "sequence", "capturedAt", "direction", "transactionId", "protocolId",
    "unitId", "functionCode", "pduLength", "endpoint", "connectionRevision", "bytesHex",
  ])) return false;
  return value.schemaVersion === MODBUS_TCP_CONTRACT_VERSION_V1
    && isIntegerInRange(value.sequence, 1, 2_000_000)
    && isBoundedString(value.capturedAt, 128)
    && (value.direction === "request" || value.direction === "response")
    && isIntegerInRange(value.transactionId, 0, 65_535)
    && value.protocolId === MODBUS_TCP_PROTOCOL_ID_V1
    && isIntegerInRange(value.unitId, 0, 255)
    && isIntegerInRange(value.functionCode, 1, 255)
    && isIntegerInRange(value.pduLength, 2, MODBUS_TCP_MAX_ADU_BYTES_V1 - 6)
    && isBoundedString(value.endpoint, 320)
    && isBoundedString(value.connectionRevision, 128)
    && typeof value.bytesHex === "string"
    && value.bytesHex.length >= 16
    && value.bytesHex.length <= MODBUS_TCP_MAX_ADU_BYTES_V1 * 2
    && value.bytesHex.length % 2 === 0
    && /^[0-9a-f]+$/u.test(value.bytesHex);
}

export function isModbusTcpCaptureSnapshotV1(value: unknown): value is ModbusTcpCaptureSnapshotV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "schemaVersion", "captureId", "createdAt", "endpoint", "connectionRevision", "records",
  ])) return false;
  return value.schemaVersion === MODBUS_TCP_CONTRACT_VERSION_V1
    && isBoundedString(value.captureId, 128)
    && isBoundedString(value.createdAt, 128)
    && isBoundedString(value.endpoint, 320)
    && isBoundedString(value.connectionRevision, 128)
    && Array.isArray(value.records)
    && value.records.length <= 2_000_000
    && value.records.every(isModbusTcpCaptureRecordV1);
}
