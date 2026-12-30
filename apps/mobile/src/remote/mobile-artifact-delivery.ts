import type { PcMobileCollaborationV1, RemoteArtifactSelectionV1 } from "@ling-stack/contracts";
import type { RemoteArtifactReceiverFactoryV1, RemoteSessionClient } from "@ling-stack/remote-client";
import {
  MobileArtifactStagingManagerV1, type MobileArtifactStagingStorageV1, type MobileArtifactTargetVerifierV1,
} from "../device/mobile-artifact-staging.ts";
import { MobileArtifactTransportCoordinatorV1, type MobileArtifactCollaborationV1 } from "../device/mobile-artifact-transport.ts";

export interface MobileArtifactRequest {
  readonly selection: RemoteArtifactSelectionV1;
  readonly verifier: MobileArtifactTargetVerifierV1;
  readonly signal?: AbortSignal;
}

/** The relay authenticates each envelope. Only persisted staging progress advances the Mobile byte cursor. */
export function mobileArtifactReceiver(storage: MobileArtifactStagingStorageV1, verifier: MobileArtifactTargetVerifierV1): RemoteArtifactReceiverFactoryV1 {
  return ({ preparation, check, now, sendMessage }) => {
    let record: PcMobileCollaborationV1 = preparation.collaboration;
    const { collaborationId, task } = record;
    const { offer } = preparation;
    const binding = {
      transferId: offer.transferId, artifactId: offer.artifact.artifactId, sourceWorkspaceId: offer.sourceWorkspaceId,
      targetDeviceId: task.targetDeviceId, targetConnectionRevision: task.targetConnectionRevision,
    };
    const collaboration: MobileArtifactCollaborationV1 = {
      get(id) {
        if (id !== collaborationId) throw new Error("Artifact collaboration changed");
        return record;
      },
      applyMessage(message, updatedAt) {
        const transfer = record.artifactTransfer;
        if (!transfer || message.collaborationId !== collaborationId || message.senderId !== record.mobileId
          || message.sequence !== (record.lastMobileSequence ?? 0) + 1
          || !(message.kind === "artifact_accept" && transfer.state === "offered"
            || message.kind === "artifact_complete" && transfer.state === "receiving" && transfer.receivedBytes === transfer.totalBytes)) {
          throw new Error("Unexpected Mobile artifact transition");
        }
        return record = { ...record, updatedAt, lastMobileSequence: message.sequence,
          artifactTransfer: message.kind === "artifact_accept" ? { ...transfer, state: "accepted", updatedAt } : transfer };
      },
      recordArtifactVerification(id, verified, updatedAt) {
        const transfer = record.artifactTransfer;
        if (!transfer || id !== collaborationId || transfer.transferId !== verified.transferId
          || transfer.contentSha256 !== verified.contentSha256 || transfer.state !== "receiving") {
          throw new Error("Artifact target readback changed");
        }
        return record = { ...record, updatedAt, artifactTransfer: { ...transfer, updatedAt, state: "verified",
          ...(verified.verificationRef ? { verificationRef: verified.verificationRef } : {}) } };
      },
    };
    const staging = new MobileArtifactStagingManagerV1({ now, storage: {
      read: async id => { check(); const row = await storage.read(id); check(); return row; },
      write: async row => { check(); await storage.write(row); check(); },
    } });
    const coordinator = new MobileArtifactTransportCoordinatorV1({
      collaboration, staging, now,
      runtime: { sendMessage, receive: envelope => {
        check();
        if (envelope.sequence !== record.lastPcSequence + 1) throw new Error("Artifact envelope is out of order");
        return collaboration.get(envelope.collaborationId);
      } },
    });
    return async envelope => {
      const { transfer } = await coordinator.receiveEnvelope(envelope);
      check();
      record = { ...record, state: "running", pendingArtifact: offer, updatedAt: transfer.updatedAt,
        lastPcSequence: envelope.sequence, artifactTransfer: transfer };
      if (envelope.message.kind === "artifact_offer") {
        await coordinator.acceptArtifact(collaborationId, { ...binding, acceptedAt: now() });
      } else if (transfer.receivedBytes === transfer.totalBytes) {
        const result = await coordinator.completeArtifact(collaborationId, {
          ...binding, sizeBytes: offer.sizeBytes, contentSha256: offer.artifact.contentSha256, verification: "verified", verifiedAt: now(),
        }, { verify: async input => { check(); const result = await verifier.verify(input); check(); return result; } });
        return result.transfer;
      }
      return undefined;
    };
  };
}

export function receiveMobileArtifact(client: RemoteSessionClient, storage: MobileArtifactStagingStorageV1, request: MobileArtifactRequest) {
  return client.receiveArtifact(request.selection, mobileArtifactReceiver(storage, request.verifier), request.signal);
}
