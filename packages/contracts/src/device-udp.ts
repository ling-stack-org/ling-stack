export const HARDWARE_PROTOCOL_UDP_SCHEMA_VERSION_V1 = "1.0" as const;

export interface HardwareProtocolUdpConnectionProfileV1 {
  readonly schemaVersion: typeof HARDWARE_PROTOCOL_UDP_SCHEMA_VERSION_V1;
  readonly host: string;
  readonly port: number;
  readonly profileRevision: string;
  readonly connectionRevision: string;
  readonly family?: "udp4" | "udp6";
  readonly localAddress?: string;
  readonly localPort?: number;
  readonly requestTimeoutMs?: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isBoundedString = (value: unknown, maximum = 128): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= maximum && value.trim() === value;

const isIntegerInRange = (value: unknown, minimum: number, maximum: number): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= minimum && value <= maximum;

const hasOnlyKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const allowed = new Set(keys);
  return Object.keys(value).every((key) => allowed.has(key));
};

export function isHardwareProtocolUdpConnectionProfileV1(
  value: unknown,
): value is HardwareProtocolUdpConnectionProfileV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "schemaVersion", "host", "port", "profileRevision", "connectionRevision",
    "family", "localAddress", "localPort", "requestTimeoutMs",
  ])) return false;
  return value.schemaVersion === HARDWARE_PROTOCOL_UDP_SCHEMA_VERSION_V1
    && isBoundedString(value.host, 255)
    && isIntegerInRange(value.port, 1, 65_535)
    && isBoundedString(value.profileRevision)
    && isBoundedString(value.connectionRevision)
    && (value.family === undefined || value.family === "udp4" || value.family === "udp6")
    && (value.localAddress === undefined || isBoundedString(value.localAddress, 255))
    && (value.localPort === undefined || isIntegerInRange(value.localPort, 0, 65_535))
    && (value.requestTimeoutMs === undefined || isIntegerInRange(value.requestTimeoutMs, 1, 120_000));
}
