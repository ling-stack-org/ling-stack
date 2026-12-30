export const MOBILE_BLE_GATT_PROFILE_SCHEMA_VERSION_V1 = "1.0" as const;

export const MOBILE_BLE_GATT_CAPABILITY_IDS_V1 = [
  "ble.gatt.read",
  "ble.gatt.write",
] as const;
export type MobileBleGattCapabilityIdV1 = (typeof MOBILE_BLE_GATT_CAPABILITY_IDS_V1)[number];

export interface MobileBleGattProfileV1 {
  readonly schemaVersion: typeof MOBILE_BLE_GATT_PROFILE_SCHEMA_VERSION_V1;
  /** Stable identifier returned by the platform BLE API for the selected peripheral. */
  readonly peripheralId: string;
  readonly serviceUuid: string;
  readonly readCharacteristicUuid?: string;
  readonly writeCharacteristicUuid?: string;
  readonly notifyCharacteristicUuid?: string;
  readonly writeWithResponse: boolean;
  readonly maxWriteBytes: number;
  readonly profileRevision: string;
}

export interface MobileBleGattScanResultV1 {
  readonly peripheralId: string;
  readonly name?: string;
  readonly rssi?: number;
  readonly serviceUuids?: readonly string[];
}

export interface MobileBleGattCharacteristicSnapshotV1 {
  readonly uuid: string;
  readonly properties: readonly ("read" | "write" | "write_without_response" | "notify" | "indicate")[];
}

export interface MobileBleGattServiceSnapshotV1 {
  readonly uuid: string;
  readonly characteristics: readonly MobileBleGattCharacteristicSnapshotV1[];
}

export interface MobileBleGattNotificationV1 {
  readonly handle: string;
  readonly serviceUuid: string;
  readonly characteristicUuid: string;
  readonly valueBase64: string;
}

export interface MobileBleGattConnectionV1 {
  readonly targetDeviceId: string;
  readonly endpointRef: string;
  readonly connectionRevision: string;
  readonly profile: MobileBleGattProfileV1;
}

const UUID_PATTERN = /^(?:[0-9a-f]{4}|[0-9a-f]{8}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/iu;
const ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9:_.-]{0,127}$/u;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isString = (value: unknown, maximum = 512): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= maximum && value.trim() === value;

const isIntegerInRange = (value: unknown, minimum: number, maximum: number): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= minimum && value <= maximum;

const hasOnlyKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const allowed = new Set(keys);
  return Object.keys(value).every(key => allowed.has(key));
};

function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

function isBase64(value: unknown): value is string {
  return typeof value === "string" && value.length % 4 === 0 && /^[A-Za-z0-9+/]*={0,2}$/u.test(value);
}

export function isMobileBleGattProfileV1(value: unknown): value is MobileBleGattProfileV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "schemaVersion", "peripheralId", "serviceUuid", "readCharacteristicUuid", "writeCharacteristicUuid",
    "notifyCharacteristicUuid", "writeWithResponse", "maxWriteBytes", "profileRevision",
  ])) return false;
  const read = value.readCharacteristicUuid;
  const write = value.writeCharacteristicUuid;
  const notify = value.notifyCharacteristicUuid;
  return value.schemaVersion === MOBILE_BLE_GATT_PROFILE_SCHEMA_VERSION_V1
    && isString(value.peripheralId, 256)
    && isUuid(value.serviceUuid)
    && (read === undefined || isUuid(read))
    && (write === undefined || isUuid(write))
    && (notify === undefined || isUuid(notify))
    && (read !== undefined || write !== undefined || notify !== undefined)
    && typeof value.writeWithResponse === "boolean"
    && isIntegerInRange(value.maxWriteBytes, 1, 512)
    && isString(value.profileRevision, 128);
}

export function isMobileBleGattScanResultV1(value: unknown): value is MobileBleGattScanResultV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, ["peripheralId", "name", "rssi", "serviceUuids"])) return false;
  return isString(value.peripheralId, 256)
    && (value.name === undefined || isString(value.name, 256))
    && (value.rssi === undefined || (typeof value.rssi === "number" && Number.isFinite(value.rssi)))
    && (value.serviceUuids === undefined || (Array.isArray(value.serviceUuids) && value.serviceUuids.length <= 64
      && value.serviceUuids.every(isUuid)));
}

export function isMobileBleGattNotificationV1(value: unknown): value is MobileBleGattNotificationV1 {
  return isRecord(value)
    && hasOnlyKeys(value, ["handle", "serviceUuid", "characteristicUuid", "valueBase64"])
    && isString(value.handle, 128)
    && isUuid(value.serviceUuid)
    && isUuid(value.characteristicUuid)
    && isBase64(value.valueBase64);
}

export function isMobileBleGattServiceSnapshotV1(value: unknown): value is MobileBleGattServiceSnapshotV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, ["uuid", "characteristics"])) return false;
  if (!isUuid(value.uuid) || !Array.isArray(value.characteristics) || value.characteristics.length > 512) return false;
  return value.characteristics.every((characteristic) => {
    if (!isRecord(characteristic) || !hasOnlyKeys(characteristic, ["uuid", "properties"])) return false;
    return isUuid(characteristic.uuid)
      && Array.isArray(characteristic.properties)
      && characteristic.properties.length <= 5
      && characteristic.properties.every((property) => [
        "read", "write", "write_without_response", "notify", "indicate",
      ].includes(property as string));
  });
}

export function isMobileBleGattConnectionV1(value: unknown): value is MobileBleGattConnectionV1 {
  return isRecord(value)
    && hasOnlyKeys(value, ["targetDeviceId", "endpointRef", "connectionRevision", "profile"])
    && isString(value.targetDeviceId)
    && isString(value.endpointRef)
    && isString(value.connectionRevision)
    && isMobileBleGattProfileV1(value.profile);
}
