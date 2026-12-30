import { randomUUID } from "node:crypto";

import {
  REMOTE_RESOURCE_CHUNK_BYTES,
  REMOTE_RESOURCE_MAX_BYTES,
  type RemoteResourceChunkV1,
  type RemoteResourcePreparationV1,
  type RemoteResourceReceiptV1,
  type RemoteResourceRelayBindingV1,
  type RemoteResourceSelectionV1,
} from "@ling-stack/contracts";
import {
  DeviceResourceArtifactTransferError,
  DeviceResourceDeliveryError,
  DeviceResourceRegistryError,
  type DeviceResourceArtifactTransferManager,
  type DeviceResourceChannelExecutorV1,
  type DeviceResourceDeliveryManager,
} from "@ling-stack/core";
import {
  canonicalizeJson,
  encodeBase64Url,
  validateRemoteResourcePreparationV1,
} from "@ling-stack/remote-protocol";

export interface RemoteResourceDeliveryScopeV1 {
  readonly sessionId: string;
  readonly deviceId: string;
  readonly deviceEpoch: number;
  readonly workspaceBindingId: string;
}

interface Operation {
  readonly scope: RemoteResourceDeliveryScopeV1;
  readonly binding: RemoteResourceRelayBindingV1;
}

export interface RemoteResourceCompletionV1 {
  readonly operationId: string;
  readonly deliveryId: string;
  readonly state: "active" | "failed" | "rolled_back";
}

/**
 * Owns the Gateway-side half of Mobile data-resource delivery. The resource
 * manager remains the source of truth for catalog and delivery state. This
 * coordinator only exposes a short-lived, session-bound read window and
 * commits the state after Mobile reports local readback.
 */
export class RemoteResourceDeliveryCoordinator {
  readonly #deliveries: DeviceResourceDeliveryManager;
  readonly #transfers: DeviceResourceArtifactTransferManager;
  readonly #now: () => string;
  readonly #operations = new Map<string, Operation>();

  constructor(options: {
    readonly deliveries: DeviceResourceDeliveryManager;
    readonly transfers: DeviceResourceArtifactTransferManager;
    readonly now?: () => string;
  }) {
    this.#deliveries = options.deliveries;
    this.#transfers = options.transfers;
    this.#now = options.now ?? (() => new Date().toISOString());
  }

  prepare(selection: RemoteResourceSelectionV1, scope: RemoteResourceDeliveryScopeV1): RemoteResourcePreparationV1 {
    this.cleanupExpired();
    if (selection.workspaceBindingId !== scope.workspaceBindingId) {
      throw new DeviceResourceDeliveryError("binding_mismatch", "resource workspace binding does not match the authenticated session");
    }
    if (selection.binding.runtimeId !== scope.deviceId) {
      throw new DeviceResourceDeliveryError("binding_mismatch", "resource runtime does not match the authenticated Mobile device");
    }
    const delivery = this.#deliveries.read(selection.deliveryId);
    if (!delivery) throw new DeviceResourceDeliveryError("not_found", `resource delivery is not found: ${selection.deliveryId}`);
    if (canonicalizeJson(delivery.binding) !== canonicalizeJson(selection.binding)
      || delivery.resourceId !== selection.resourceId || delivery.revision !== selection.revision
      || delivery.artifactDigest !== selection.artifactDigest) {
      throw new DeviceResourceDeliveryError("binding_mismatch", "resource selection does not match the durable delivery");
    }
    if (selection.action === "activate" && delivery.state !== "verified") {
      throw new DeviceResourceDeliveryError("invalid_transition", `resource delivery cannot be activated from ${delivery.state}`);
    }
    if (selection.action === "rollback" && delivery.state !== "active") {
      throw new DeviceResourceDeliveryError("invalid_transition", `resource delivery cannot be rolled back from ${delivery.state}`);
    }
    try {
      // Re-check the current publisher trust root and dependency policy before
      // opening a remote read window. A delivery verified under an older policy
      // must not become remotely installable after that policy is revoked.
      this.#deliveries.registry.validateInstall({
        manifest: delivery.manifest,
        compatibility: delivery.compatibility,
        artifactDigest: delivery.artifactDigest,
      });
    } catch (error) {
      if (error instanceof DeviceResourceRegistryError) {
        throw new DeviceResourceDeliveryError("binding_mismatch", `resource trust or compatibility changed: ${error.message}`);
      }
      throw error;
    }
    const transferId = delivery.artifactTransferId;
    if (!transferId) throw new DeviceResourceDeliveryError("artifact_unavailable", "resource delivery has no completed artifact transfer");
    let bytes: Uint8Array;
    try {
      bytes = this.#transfers.readCompleteBytes(transferId);
    } catch (error) {
      if (error instanceof DeviceResourceArtifactTransferError) {
        throw new DeviceResourceDeliveryError("artifact_unavailable", error.message);
      }
      throw error;
    }
    if (bytes.byteLength < 1 || bytes.byteLength > REMOTE_RESOURCE_MAX_BYTES) {
      throw new DeviceResourceDeliveryError("artifact_unavailable", "resource artifact size is outside the remote delivery limit");
    }
    const createdAt = this.#now();
    const expiresAt = new Date(Date.parse(createdAt) + 5 * 60_000).toISOString();
    const binding: RemoteResourceRelayBindingV1 = {
      selection,
      operationId: `resource_${randomUUID()}`,
      transferId,
      totalBytes: bytes.byteLength,
      expiresAt,
    };
    const preparation = validateRemoteResourcePreparationV1({ binding, delivery });
    this.#operations.set(binding.operationId, { scope, binding });
    return preparation;
  }

  readChunk(binding: RemoteResourceRelayBindingV1, offset: number, scope: RemoteResourceDeliveryScopeV1): RemoteResourceChunkV1 {
    const operation = this.requireOperation(binding, scope);
    if (!Number.isSafeInteger(offset) || offset < 0 || offset >= binding.totalBytes || offset % REMOTE_RESOURCE_CHUNK_BYTES !== 0) {
      throw new DeviceResourceDeliveryError("invalid_record", "resource chunk offset is invalid");
    }
    let bytes: Uint8Array;
    try {
      bytes = this.#transfers.readCompleteBytes(operation.binding.transferId);
    } catch (error) {
      if (error instanceof DeviceResourceArtifactTransferError) {
        throw new DeviceResourceDeliveryError("artifact_unavailable", error.message);
      }
      throw error;
    }
    if (bytes.byteLength !== binding.totalBytes) {
      throw new DeviceResourceDeliveryError("artifact_unavailable", "resource artifact size changed during delivery");
    }
    const end = Math.min(offset + REMOTE_RESOURCE_CHUNK_BYTES, bytes.byteLength);
    return { binding: operation.binding, offset, bytesBase64Url: encodeBase64Url(bytes.slice(offset, end)) };
  }

  async complete(receipt: RemoteResourceReceiptV1, scope: RemoteResourceDeliveryScopeV1): Promise<RemoteResourceCompletionV1> {
    const operation = this.requireOperation(receipt.binding, scope);
    const deliveryId = operation.binding.selection.deliveryId;
    try {
      if (!receipt.verified) {
        if (operation.binding.selection.action === "activate") {
          const failed = await this.#deliveries.activateThroughChannel(deliveryId, this.remoteExecutor(operation, false));
          return { operationId: operation.binding.operationId, deliveryId, state: failed.state === "failed" ? "failed" : "failed" };
        }
        return { operationId: operation.binding.operationId, deliveryId, state: "failed" };
      }
      const result = operation.binding.selection.action === "activate"
        ? await this.#deliveries.activateThroughChannel(deliveryId, this.remoteExecutor(operation, true))
        : await this.#deliveries.rollbackThroughChannel(deliveryId, this.remoteExecutor(operation, true));
      return { operationId: operation.binding.operationId, deliveryId, state: result.state === "active" ? "active" : "rolled_back" };
    } finally {
      this.#operations.delete(operation.binding.operationId);
    }
  }

  revokeSession(sessionId: string): void {
    for (const [operationId, operation] of this.#operations) {
      if (operation.scope.sessionId === sessionId) this.#operations.delete(operationId);
    }
  }

  private remoteExecutor(operation: Operation, verified: boolean): DeviceResourceChannelExecutorV1 {
    const delivery = this.#deliveries.read(operation.binding.selection.deliveryId);
    if (!delivery) throw new DeviceResourceDeliveryError("not_found", "resource delivery disappeared during remote completion");
    const verification = {
      verified: true as const,
      runtimeId: delivery.binding.runtimeId,
      runtimeKind: delivery.binding.runtimeKind,
      resourceId: delivery.resourceId,
      revision: delivery.revision,
      artifactDigest: delivery.artifactDigest,
    };
    return {
      activate: async () => undefined,
      verify: async () => {
        if (!verified) throw new Error("Mobile resource readback was not verified");
        return verification;
      },
      rollback: async () => {
        if (!verified) throw new Error("Mobile resource rollback was not verified");
      },
      abortActivation: async () => undefined,
    };
  }

  private requireOperation(binding: RemoteResourceRelayBindingV1, scope: RemoteResourceDeliveryScopeV1): Operation {
    this.cleanupExpired();
    const operation = this.#operations.get(binding.operationId);
    if (!operation || canonicalizeJson(operation.binding) !== canonicalizeJson(binding)
      || canonicalizeJson(operation.scope) !== canonicalizeJson(scope)) {
      throw new DeviceResourceDeliveryError("binding_mismatch", "resource delivery operation is unavailable for this session");
    }
    return operation;
  }

  private cleanupExpired(): void {
    const now = Date.parse(this.#now());
    for (const [operationId, operation] of this.#operations) {
      if (Date.parse(operation.binding.expiresAt) <= now) this.#operations.delete(operationId);
    }
  }
}
