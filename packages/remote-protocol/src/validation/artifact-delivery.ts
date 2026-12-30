import {
  isDeveloperArtifactPinV1, isPcMobileArtifactOfferV1, isPcMobileTaskBindingV1,
  type RemoteArtifactPreparationV1, type RemoteArtifactSelectionV1,
} from "@ling-stack/contracts";
import { RemoteProtocolError } from "../errors.js";
import { canonicalizeJson } from "../canonical.js";
import type { PcMobileArtifactRelayBindingV1 } from "../pc-mobile-artifact-relay.js";
import { validateRemoteOwnerReceiptPreparationV1 } from "./owner-receipt.js";
import { assertStrictKeys, expectRecord, expectSafeInteger } from "./primitives.js";

export function validateRemoteArtifactSelectionV1(value: unknown, path = "$artifact"): RemoteArtifactSelectionV1 {
  const selection = expectRecord(value, path);
  assertStrictKeys(selection, ["task", "artifact", "sizeBytes"], [], path);
  if (!isPcMobileTaskBindingV1(selection.task) || !(selection.task.projectAction?.workspaceId ?? selection.task.workspaceBindingId)
    || !isDeveloperArtifactPinV1(selection.artifact) || typeof selection.artifact.contentSha256 !== "string") {
    throw new RemoteProtocolError("invalid_field", "Missing artifact pin or workspace-bound task", path);
  }
  return { task: selection.task, artifact: selection.artifact,
    sizeBytes: expectSafeInteger(selection.sizeBytes, path + ".sizeBytes", { minimum: 1, maximum: 128 * 1024 * 1024 }) };
}

export function validateRemoteArtifactPreparationV1(value: unknown, path = "$artifact"): RemoteArtifactPreparationV1 {
  const { offer, ...route } = expectRecord(value, path);
  const ready = validateRemoteOwnerReceiptPreparationV1(route, path);
  const { collaboration } = ready;
  if (ready.status !== "ready" || ready.relay.lastServerSequence !== 0
    || ready.relay.lastInitiatorSequence !== 0 || ready.relay.lastResponderSequence !== 0
    || collaboration.state !== "offered" || collaboration.lastPcSequence !== 0 || (collaboration.lastMobileSequence ?? 0) !== 0
    || collaboration.artifactTransfer || collaboration.lastMobileRevision !== collaboration.task.mobileJournalRevision
    || !isPcMobileArtifactOfferV1(offer) || !offer.sizeBytes || typeof offer.artifact.contentSha256 !== "string"
    || offer.sourceWorkspaceId !== (collaboration.task.projectAction?.workspaceId ?? collaboration.task.workspaceBindingId)) {
    throw new RemoteProtocolError("invalid_field", "Expected a fresh relay for a bounded artifact offer", path);
  }
  return { ...ready, offer: { ...offer, sizeBytes: offer.sizeBytes } };
}

export function remoteArtifactGrantV1(prepared: RemoteArtifactPreparationV1, selection: RemoteArtifactSelectionV1) {
  const { collaboration, offer, pc, mobile, server } = prepared;
  const { task, collaborationId } = collaboration;
  if (canonicalizeJson({ task, artifact: offer.artifact, sizeBytes: offer.sizeBytes }) !== canonicalizeJson(selection)) {
    throw new RemoteProtocolError("invalid_field", "Artifact offer differs from the reviewed selection", "$artifact");
  }
  const binding: PcMobileArtifactRelayBindingV1 = {
    ...(task.mobileAuthorizationRevision === undefined ? {} : { reviewedTask: task }),
    collaborationId, taskId: task.taskId, mobileOwnerId: task.mobileOwnerId, workspaceBindingId: offer.sourceWorkspaceId,
    targetDeviceId: task.targetDeviceId, targetConnectionRevision: task.targetConnectionRevision, transferId: offer.transferId,
    artifactId: offer.artifact.artifactId, contentSha256: offer.artifact.contentSha256, totalBytes: offer.sizeBytes,
  };
  return { collaborationId, serverId: server.serverId, pcId: pc.peerId, pcEpoch: pc.peerEpoch,
    mobileId: mobile.peerId, mobileEpoch: mobile.peerEpoch, binding };
}
