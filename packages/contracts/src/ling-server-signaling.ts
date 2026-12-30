export const LING_SERVER_SIGNALING_SCHEMA_VERSION_V1 = "1.0" as const;

export const LING_SERVER_SIGNALING_SESSION_STATES_V1 = [
  "awaiting_offer",
  "answer_pending",
  "connected",
  "closed",
  "expired",
  "failed",
] as const;
export type LingServerSignalingSessionStateV1 = (typeof LING_SERVER_SIGNALING_SESSION_STATES_V1)[number];

export const LING_SERVER_SIGNALING_FRAME_KINDS_V1 = [
  "offer",
  "answer",
  "ice_candidate",
  "ice_complete",
  "keepalive",
  "close",
] as const;
export type LingServerSignalingFrameKindV1 = (typeof LING_SERVER_SIGNALING_FRAME_KINDS_V1)[number];

export const LING_SERVER_SIGNALING_PRESENCE_STATES_V1 = ["online", "draining", "offline"] as const;
export type LingServerSignalingPresenceStateV1 = (typeof LING_SERVER_SIGNALING_PRESENCE_STATES_V1)[number];

export const LING_SERVER_SIGNALING_LIMITS_V1 = {
  maxSessionTtlMs: 10 * 60_000,
  maxFrameBytes: 64 * 1024,
  maxSdpBytes: 64 * 1024,
  maxCandidateBytes: 4 * 1024,
  maxFramesPerPage: 256,
  maxPresenceTtlMs: 90_000,
} as const;

export interface LingServerSignalingSessionV1 {
  readonly schemaVersion: typeof LING_SERVER_SIGNALING_SCHEMA_VERSION_V1;
  readonly sessionId: string;
  readonly serverId: string;
  readonly routeId: string;
  readonly initiatorPeerId: string;
  readonly initiatorPeerEpoch: number;
  readonly responderPeerId: string;
  readonly responderPeerEpoch: number;
  readonly state: LingServerSignalingSessionStateV1;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly revision: number;
  readonly lastSequence: number;
  readonly lastActivityAt: string;
  readonly closedAt?: string;
}

export interface LingServerSignalingOfferV1 {
  readonly type: "offer";
  readonly sdp: string;
  readonly peerSignature?: string;
}

export interface LingServerSignalingAnswerV1 {
  readonly type: "answer";
  readonly sdp: string;
  readonly peerSignature?: string;
}

export interface LingServerSignalingIceCandidateV1 {
  readonly type: "ice_candidate";
  readonly candidate: string;
  readonly sdpMid?: string;
  readonly sdpMLineIndex?: number;
  readonly usernameFragment?: string;
}

export interface LingServerSignalingIceCompleteV1 {
  readonly type: "ice_complete";
}

export interface LingServerSignalingKeepaliveV1 {
  readonly type: "keepalive";
  readonly observedAt: string;
}

export interface LingServerSignalingCloseV1 {
  readonly type: "close";
  readonly reason?: "completed" | "cancelled" | "failed" | "revoked";
}

export type LingServerSignalingFramePayloadV1 =
  | LingServerSignalingOfferV1
  | LingServerSignalingAnswerV1
  | LingServerSignalingIceCandidateV1
  | LingServerSignalingIceCompleteV1
  | LingServerSignalingKeepaliveV1
  | LingServerSignalingCloseV1;

export interface LingServerSignalingFrameV1 {
  readonly schemaVersion: typeof LING_SERVER_SIGNALING_SCHEMA_VERSION_V1;
  readonly sessionId: string;
  readonly serverId: string;
  readonly fromPeerId: string;
  readonly fromPeerEpoch: number;
  readonly toPeerId: string;
  readonly sequence: number;
  readonly nonce: string;
  readonly sentAt: string;
  readonly kind: LingServerSignalingFrameKindV1;
  readonly payload: LingServerSignalingFramePayloadV1;
}

export interface LingServerSignalingPresenceV1 {
  readonly schemaVersion: typeof LING_SERVER_SIGNALING_SCHEMA_VERSION_V1;
  readonly serverId: string;
  readonly peerId: string;
  readonly peerEpoch: number;
  readonly state: LingServerSignalingPresenceStateV1;
  readonly observedAt: string;
  readonly expiresAt: string;
  readonly connectionCount: number;
  readonly revision: number;
}

export interface LingServerSignalingFramePageV1 {
  readonly sessionId: string;
  readonly frames: readonly LingServerSignalingFrameV1[];
  readonly nextSequence: number;
  readonly hasMore: boolean;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isText = (value: unknown, max = 512): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max;

const isTimestamp = (value: unknown): value is string =>
  typeof value === "string" && Number.isFinite(Date.parse(value));

const isChoice = <T extends string>(value: unknown, choices: readonly T[]): value is T =>
  typeof value === "string" && choices.includes(value as T);

const hasOnlyKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const allowed = new Set(keys);
  return Object.keys(value).every(key => allowed.has(key));
};

const isPositiveInteger = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;

const isNonNegativeInteger = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

function isSdp(value: unknown): value is string {
  return isText(value, LING_SERVER_SIGNALING_LIMITS_V1.maxSdpBytes);
}

export function isLingServerSignalingSessionV1(value: unknown): value is LingServerSignalingSessionV1 {
  return isRecord(value)
    && hasOnlyKeys(value, [
      "schemaVersion", "sessionId", "serverId", "routeId", "initiatorPeerId", "initiatorPeerEpoch",
      "responderPeerId", "responderPeerEpoch", "state", "createdAt", "expiresAt", "revision", "lastSequence",
      "lastActivityAt", "closedAt",
    ])
    && value.schemaVersion === LING_SERVER_SIGNALING_SCHEMA_VERSION_V1
    && isText(value.sessionId)
    && isText(value.serverId)
    && isText(value.routeId)
    && isText(value.initiatorPeerId)
    && isPositiveInteger(value.initiatorPeerEpoch)
    && isText(value.responderPeerId)
    && value.responderPeerId !== value.initiatorPeerId
    && isPositiveInteger(value.responderPeerEpoch)
    && isChoice(value.state, LING_SERVER_SIGNALING_SESSION_STATES_V1)
    && isTimestamp(value.createdAt)
    && isTimestamp(value.expiresAt)
    && isPositiveInteger(value.revision)
    && isNonNegativeInteger(value.lastSequence)
    && isTimestamp(value.lastActivityAt)
    && (value.closedAt === undefined || isTimestamp(value.closedAt));
}

export function isLingServerSignalingFramePayloadV1(value: unknown): value is LingServerSignalingFramePayloadV1 {
  if (!isRecord(value) || typeof value.type !== "string") return false;
  switch (value.type) {
    case "offer":
      return hasOnlyKeys(value, ["type", "sdp", "peerSignature"]) && isSdp(value.sdp)
        && (value.peerSignature === undefined ||
          (typeof value.peerSignature === "string" && /^[A-Za-z0-9_-]{86}$/.test(value.peerSignature)));
    case "answer":
      return hasOnlyKeys(value, ["type", "sdp", "peerSignature"]) && isSdp(value.sdp)
        && (value.peerSignature === undefined ||
          (typeof value.peerSignature === "string" && /^[A-Za-z0-9_-]{86}$/.test(value.peerSignature)));
    case "ice_candidate":
      return hasOnlyKeys(value, ["type", "candidate", "sdpMid", "sdpMLineIndex", "usernameFragment"])
        && isText(value.candidate, LING_SERVER_SIGNALING_LIMITS_V1.maxCandidateBytes)
        && (value.sdpMid === undefined || isText(value.sdpMid, 256))
        && (value.sdpMLineIndex === undefined || isNonNegativeInteger(value.sdpMLineIndex))
        && (value.usernameFragment === undefined || isText(value.usernameFragment, 256));
    case "ice_complete":
      return hasOnlyKeys(value, ["type"]);
    case "keepalive":
      return hasOnlyKeys(value, ["type", "observedAt"]) && isTimestamp(value.observedAt);
    case "close":
      return hasOnlyKeys(value, ["type", "reason"])
        && (value.reason === undefined || isChoice(value.reason, ["completed", "cancelled", "failed", "revoked"] as const));
    default:
      return false;
  }
}

export function isLingServerSignalingFrameV1(value: unknown): value is LingServerSignalingFrameV1 {
  return isRecord(value)
    && hasOnlyKeys(value, [
      "schemaVersion", "sessionId", "serverId", "fromPeerId", "fromPeerEpoch", "toPeerId", "sequence", "nonce",
      "sentAt", "kind", "payload",
    ])
    && value.schemaVersion === LING_SERVER_SIGNALING_SCHEMA_VERSION_V1
    && isText(value.sessionId)
    && isText(value.serverId)
    && isText(value.fromPeerId)
    && isPositiveInteger(value.fromPeerEpoch)
    && isText(value.toPeerId)
    && value.toPeerId !== value.fromPeerId
    && isPositiveInteger(value.sequence)
    && isText(value.nonce, 256)
    && isTimestamp(value.sentAt)
    && isChoice(value.kind, LING_SERVER_SIGNALING_FRAME_KINDS_V1)
    && isLingServerSignalingFramePayloadV1(value.payload)
    && value.payload.type === value.kind;
}

export function isLingServerSignalingPresenceV1(value: unknown): value is LingServerSignalingPresenceV1 {
  return isRecord(value)
    && hasOnlyKeys(value, ["schemaVersion", "serverId", "peerId", "peerEpoch", "state", "observedAt", "expiresAt", "connectionCount", "revision"])
    && value.schemaVersion === LING_SERVER_SIGNALING_SCHEMA_VERSION_V1
    && isText(value.serverId)
    && isText(value.peerId)
    && isPositiveInteger(value.peerEpoch)
    && isChoice(value.state, LING_SERVER_SIGNALING_PRESENCE_STATES_V1)
    && isTimestamp(value.observedAt)
    && isTimestamp(value.expiresAt)
    && isNonNegativeInteger(value.connectionCount)
    && isPositiveInteger(value.revision);
}

export function isLingServerSignalingFramePageV1(value: unknown): value is LingServerSignalingFramePageV1 {
  return isRecord(value)
    && hasOnlyKeys(value, ["sessionId", "frames", "nextSequence", "hasMore"])
    && isText(value.sessionId)
    && Array.isArray(value.frames)
    && value.frames.length <= LING_SERVER_SIGNALING_LIMITS_V1.maxFramesPerPage
    && value.frames.every(isLingServerSignalingFrameV1)
    && isNonNegativeInteger(value.nextSequence)
    && typeof value.hasMore === "boolean";
}
