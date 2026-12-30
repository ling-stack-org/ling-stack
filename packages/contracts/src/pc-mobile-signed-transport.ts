import {
  isPcMobileCollaborationMessageV1,
  type PcMobileCollaborationMessageV1,
  type PcMobileTaskBindingV1,
} from "./pc-mobile-collaboration.js";

export const PC_MOBILE_SIGNED_TRANSPORT_SCHEMA_VERSION_V1 = "1.0" as const;
export const PC_MOBILE_SIGNED_TRANSPORT_PEER_KINDS_V1 = ["pc", "mobile"] as const;
export type PcMobileSignedTransportPeerKindV1 = (typeof PC_MOBILE_SIGNED_TRANSPORT_PEER_KINDS_V1)[number];

/** The unsigned projection covered by the transport signature. */
export interface PcMobileSignedTransportUnsignedV1 {
  readonly schemaVersion: typeof PC_MOBILE_SIGNED_TRANSPORT_SCHEMA_VERSION_V1;
  readonly transportId: string;
  readonly collaborationId: string;
  readonly senderId: string;
  readonly senderKind: PcMobileSignedTransportPeerKindV1;
  readonly senderEpoch: number;
  readonly recipientId: string;
  readonly recipientKind: PcMobileSignedTransportPeerKindV1;
  readonly recipientEpoch: number;
  readonly sequence: number;
  readonly nonce: string;
  readonly targetDeviceId: string;
  readonly targetConnectionRevision: string;
  readonly createdAt: string;
  readonly message: PcMobileCollaborationMessageV1;
}

export interface PcMobileSignedTransportEnvelopeV1 extends PcMobileSignedTransportUnsignedV1 {
  readonly signature: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown, max = 512): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max;
const isTimestamp = (value: unknown): value is string =>
  isText(value, 80) && Number.isFinite(Date.parse(value));
const isPositiveInteger = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;
const isChoice = <T extends string>(value: unknown, choices: readonly T[]): value is T =>
  typeof value === "string" && choices.includes(value as T);
const hasOnly = (value: Record<string, unknown>, keys: readonly string[]): boolean =>
  Object.keys(value).every(key => keys.includes(key));

export function isPcMobileSignedTransportEnvelopeV1(value: unknown): value is PcMobileSignedTransportEnvelopeV1 {
  if (!isRecord(value) || !hasOnly(value, [
    "schemaVersion", "transportId", "collaborationId", "senderId", "senderKind", "senderEpoch",
    "recipientId", "recipientKind", "recipientEpoch", "sequence", "nonce", "targetDeviceId",
    "targetConnectionRevision", "createdAt", "message", "signature",
  ])) return false;
  if (value.schemaVersion !== PC_MOBILE_SIGNED_TRANSPORT_SCHEMA_VERSION_V1
    || !isText(value.transportId)
    || !isText(value.collaborationId)
    || !isText(value.senderId)
    || !isChoice(value.senderKind, PC_MOBILE_SIGNED_TRANSPORT_PEER_KINDS_V1)
    || !isPositiveInteger(value.senderEpoch)
    || !isText(value.recipientId)
    || value.recipientId === value.senderId
    || !isChoice(value.recipientKind, PC_MOBILE_SIGNED_TRANSPORT_PEER_KINDS_V1)
    || value.recipientKind === value.senderKind
    || !isPositiveInteger(value.recipientEpoch)
    || !isPositiveInteger(value.sequence)
    || !isText(value.nonce, 256)
    || !isText(value.targetDeviceId)
    || !isText(value.targetConnectionRevision)
    || !isTimestamp(value.createdAt)
    || !isPcMobileCollaborationMessageV1(value.message)
    || !isText(value.signature, 512)) return false;
  const task = value.message.task as PcMobileTaskBindingV1;
  return value.message.schemaVersion === "1.0"
    && value.message.collaborationId === value.collaborationId
    && value.message.senderId === value.senderId
    && value.message.sequence === value.sequence
    && task.targetDeviceId === value.targetDeviceId
    && task.targetConnectionRevision === value.targetConnectionRevision;
}

export function canonicalPcMobileSignedTransportV1(value: PcMobileSignedTransportUnsignedV1): string {
  return canonicalJson(value);
}

export function pcMobileSignedTransportSigningTextV1(unsigned: PcMobileSignedTransportUnsignedV1): string {
  return `ling-pc-mobile-signed-transport-v1:${canonicalPcMobileSignedTransportV1(unsigned)}`;
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record).filter(key => record[key] !== undefined).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(",")}}`;
}
