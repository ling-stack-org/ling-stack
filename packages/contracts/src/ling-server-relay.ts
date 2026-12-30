export const LING_SERVER_RELAY_SCHEMA_VERSION_V1 = "1.0" as const;

export const LING_SERVER_RELAY_STATES_V1 = ["open", "closed", "expired"] as const;
export type LingServerRelayStateV1 = (typeof LING_SERVER_RELAY_STATES_V1)[number];

export const LING_SERVER_RELAY_LIMITS_V1 = {
  maxChannelTtlMs: 10 * 60_000,
  maxFramePayloadBytes: 128 * 1024,
  maxFramePayloadEncodedBytes: 4 * Math.ceil((128 * 1024) / 3),
  maxFramesPerPage: 256,
} as const;

export interface LingServerRelayChannelV1 {
  readonly schemaVersion: typeof LING_SERVER_RELAY_SCHEMA_VERSION_V1;
  readonly relayId: string;
  readonly serverId: string;
  readonly routeId: string;
  readonly initiatorPeerId: string;
  readonly initiatorPeerEpoch: number;
  readonly responderPeerId: string;
  readonly responderPeerEpoch: number;
  readonly state: LingServerRelayStateV1;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly revision: number;
  readonly lastServerSequence: number;
  readonly lastInitiatorSequence: number;
  readonly lastResponderSequence: number;
  readonly closedAt?: string;
}

/**
 * The server forwards this payload without decoding it.  It is base64url so
 * the JSON control channel cannot reinterpret arbitrary peer bytes.
 */
export interface LingServerRelayFrameV1 {
  readonly schemaVersion: typeof LING_SERVER_RELAY_SCHEMA_VERSION_V1;
  readonly relayId: string;
  readonly serverId: string;
  readonly routeId: string;
  readonly fromPeerId: string;
  readonly fromPeerEpoch: number;
  readonly toPeerId: string;
  readonly senderSequence: number;
  readonly serverSequence: number;
  readonly nonce: string;
  readonly sentAt: string;
  readonly payloadBase64Url: string;
}

export interface LingServerRelayFramePageV1 {
  readonly relayId: string;
  readonly frames: readonly LingServerRelayFrameV1[];
  readonly nextServerSequence: number;
  readonly hasMore: boolean;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isText = (value: unknown, max = 512): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max;

const isTimestamp = (value: unknown): value is string =>
  isText(value, 80) && Number.isFinite(Date.parse(value));

const isPositiveInteger = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;

const isNonNegativeInteger = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

const hasOnlyKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean =>
  Object.keys(value).every((key) => keys.includes(key));

function isBase64Url(value: unknown): value is string {
  return typeof value === "string"
    && value.length <= LING_SERVER_RELAY_LIMITS_V1.maxFramePayloadEncodedBytes
    && value.length % 4 !== 1
    && /^[A-Za-z0-9_-]*$/.test(value);
}

function isPeerPair(value: Record<string, unknown>): boolean {
  return isText(value.initiatorPeerId)
    && isPositiveInteger(value.initiatorPeerEpoch)
    && isText(value.responderPeerId)
    && value.responderPeerId !== value.initiatorPeerId
    && isPositiveInteger(value.responderPeerEpoch);
}

export function isLingServerRelayChannelV1(value: unknown): value is LingServerRelayChannelV1 {
  return isRecord(value)
    && hasOnlyKeys(value, [
      "schemaVersion", "relayId", "serverId", "routeId", "initiatorPeerId", "initiatorPeerEpoch",
      "responderPeerId", "responderPeerEpoch", "state", "createdAt", "expiresAt", "revision",
      "lastServerSequence", "lastInitiatorSequence", "lastResponderSequence", "closedAt",
    ])
    && value.schemaVersion === LING_SERVER_RELAY_SCHEMA_VERSION_V1
    && isText(value.relayId)
    && isText(value.serverId)
    && isText(value.routeId)
    && isPeerPair(value)
    && typeof value.state === "string"
    && LING_SERVER_RELAY_STATES_V1.includes(value.state as LingServerRelayStateV1)
    && isTimestamp(value.createdAt)
    && isTimestamp(value.expiresAt)
    && isPositiveInteger(value.revision)
    && isNonNegativeInteger(value.lastServerSequence)
    && isNonNegativeInteger(value.lastInitiatorSequence)
    && isNonNegativeInteger(value.lastResponderSequence)
    && (value.closedAt === undefined || isTimestamp(value.closedAt));
}

export function isLingServerRelayFrameV1(value: unknown): value is LingServerRelayFrameV1 {
  return isRecord(value)
    && hasOnlyKeys(value, [
      "schemaVersion", "relayId", "serverId", "routeId", "fromPeerId", "fromPeerEpoch", "toPeerId",
      "senderSequence", "serverSequence", "nonce", "sentAt", "payloadBase64Url",
    ])
    && value.schemaVersion === LING_SERVER_RELAY_SCHEMA_VERSION_V1
    && isText(value.relayId)
    && isText(value.serverId)
    && isText(value.routeId)
    && isText(value.fromPeerId)
    && isPositiveInteger(value.fromPeerEpoch)
    && isText(value.toPeerId)
    && value.toPeerId !== value.fromPeerId
    && isPositiveInteger(value.senderSequence)
    && isPositiveInteger(value.serverSequence)
    && isText(value.nonce, 256)
    && isTimestamp(value.sentAt)
    && isBase64Url(value.payloadBase64Url);
}

export function isLingServerRelayFramePageV1(value: unknown): value is LingServerRelayFramePageV1 {
  return isRecord(value)
    && hasOnlyKeys(value, ["relayId", "frames", "nextServerSequence", "hasMore"])
    && isText(value.relayId)
    && Array.isArray(value.frames)
    && value.frames.length <= LING_SERVER_RELAY_LIMITS_V1.maxFramesPerPage
    && value.frames.every(isLingServerRelayFrameV1)
    && isNonNegativeInteger(value.nextServerSequence)
    && typeof value.hasMore === "boolean";
}
