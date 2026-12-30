import {
  isLingServerRelayChannelV1, isPcMobileCollaborationV1, samePcMobileTaskBindingV1,
  type RemoteOwnerReceiptPreparationV1, type PcMobileTaskBindingV1,
} from "@ling-stack/contracts";
import { RemoteProtocolError } from "../errors.js";
import { assertStrictKeys, expectEnum, expectIdentifier, expectRecord, expectSafeInteger } from "./primitives.js";
import { validateLingServerIdentityV1, validateLingServerPeerEnrollmentV1 } from "./server-connectivity.js";

export function validateReceiptSharingConfiguration(value: unknown) {
  const path = "$receiptSharingConfiguration";
  const record = expectRecord(value, path);
  assertStrictKeys(record, ["server", "pcEnrollment", "mobileEnrollment"], [], path);
  const server = validateLingServerIdentityV1(record.server);
  const pcEnrollment = validateLingServerPeerEnrollmentV1(record.pcEnrollment);
  const mobileEnrollment = validateLingServerPeerEnrollmentV1(record.mobileEnrollment);
  if (pcEnrollment.peerKind !== "pc" || mobileEnrollment.peerKind !== "mobile" || pcEnrollment.peerId === mobileEnrollment.peerId
    || [pcEnrollment, mobileEnrollment].some(peer => peer.serverId !== server.serverId || peer.serverIdentityEpoch !== server.identityEpoch)) {
    throw new RemoteProtocolError("invalid_field", "Enrollments must identify the PC and Mobile registered with this server identity", path);
  }
  return { server, pcEnrollment, mobileEnrollment };
}

function peer(value: unknown, path: string) {
  const record = expectRecord(value, path);
  assertStrictKeys(record, ["peerId", "peerEpoch"], [], path);
  return { peerId: expectIdentifier(record.peerId, path + ".peerId"), peerEpoch: expectSafeInteger(record.peerEpoch, path + ".peerEpoch", { minimum: 1 }) };
}

export function matchesOwnerReceiptSelectionV1(accepted: PcMobileTaskBindingV1, requested: PcMobileTaskBindingV1): boolean {
  // Only pre-authorization receipt grants can lack the workspace on disk.
  const legacy = accepted.workspaceBindingId === undefined && accepted.mobileAuthorizationRevision === undefined;
  return accepted.mobileJournalRevision <= requested.mobileJournalRevision
    && samePcMobileTaskBindingV1(accepted, {
      ...requested, workspaceBindingId: legacy ? undefined : requested.workspaceBindingId,
      mobileJournalRevision: accepted.mobileJournalRevision,
    });
}

export function validateRemoteOwnerReceiptPreparationV1(value: unknown, path = "$ownerReceipt"): RemoteOwnerReceiptPreparationV1 {
  const record = expectRecord(value, path);
  const status = expectEnum(record.status, ["pending", "denied", "ready"] as const, path + ".status");
  const keys = status === "ready" ? ["status", "collaboration", "server", "pc", "mobile", "relay"] : ["status", "collaboration"];
  assertStrictKeys(record, keys, [], path);
  const collaboration = record.collaboration;
  if (!isPcMobileCollaborationV1(collaboration) || "pendingArtifact" in collaboration || "lastReceipt" in collaboration
    || collaboration.task.mobileOwnerId !== collaboration.mobileId || collaboration.pcId === collaboration.mobileId) {
    throw new RemoteProtocolError("invalid_field", "Invalid receipt collaboration binding", path + ".collaboration");
  }
  if (status !== "ready") return { status, collaboration };
  const server = validateLingServerIdentityV1(record.server);
  const pc = peer(record.pc, path + ".pc");
  const mobile = peer(record.mobile, path + ".mobile");
  const relay = record.relay;
  if (!isLingServerRelayChannelV1(relay) || relay.state !== "open" || relay.serverId !== server.serverId
    || pc.peerId !== collaboration.pcId || mobile.peerId !== collaboration.mobileId
    || !((relay.initiatorPeerId === pc.peerId && relay.initiatorPeerEpoch === pc.peerEpoch
      && relay.responderPeerId === mobile.peerId && relay.responderPeerEpoch === mobile.peerEpoch)
      || (relay.initiatorPeerId === mobile.peerId && relay.initiatorPeerEpoch === mobile.peerEpoch
      && relay.responderPeerId === pc.peerId && relay.responderPeerEpoch === pc.peerEpoch))) {
    throw new RemoteProtocolError("invalid_field", "Receipt relay differs from its authorized peer pair", path + ".relay");
  }
  return { status, collaboration, server, pc, mobile, relay };
}
