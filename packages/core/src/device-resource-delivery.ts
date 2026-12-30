import { randomUUID } from "node:crypto";

import {
  isDeviceResourceCompatibilityContextV1,
  isDeviceResourceDeliveryBindingV1,
  isDeviceResourceDeliveryRecordV1,
  type DeviceProfileV1,
  type DeviceResourceCompatibilityContextV1,
  type DeviceResourceDeliveryBindingV1,
  type DeviceResourceDeliveryRuntimeKindV1,
  type DeviceResourceDeliveryFailureCodeV1,
  type DeviceResourceDeliveryRecordV1,
  type DeviceResourceManifestV1,
} from "@ling-stack/contracts";

import {
  DeviceResourceRegistry,
  DeviceResourceRegistryError,
  type DeviceResourceInstallInput,
} from "./resource-registry.js";
import {
  DeviceResourceArtifactTransferError,
  DeviceResourceArtifactTransferManager,
} from "./device-resource-artifact-transfer.js";
import { deviceResourceArtifactDigestV1 } from "./device-resource-security.js";

export interface DeviceResourceDeliveryStore {
  read(deliveryId: string): DeviceResourceDeliveryRecordV1 | undefined;
  list(): readonly DeviceResourceDeliveryRecordV1[];
  write(record: DeviceResourceDeliveryRecordV1): void;
  /** Commit synchronous catalog and delivery writes together when the storage supports it. */
  transaction?<T>(operation: () => T): T;
}

export class InMemoryDeviceResourceDeliveryStore implements DeviceResourceDeliveryStore {
  readonly #records = new Map<string, DeviceResourceDeliveryRecordV1>();

  read(deliveryId: string): DeviceResourceDeliveryRecordV1 | undefined {
    return this.#records.get(deliveryId);
  }

  list(): readonly DeviceResourceDeliveryRecordV1[] {
    return [...this.#records.values()].sort((left, right) => left.updatedAt.localeCompare(right.updatedAt));
  }

  write(record: DeviceResourceDeliveryRecordV1): void {
    this.#records.set(record.deliveryId, record);
  }
}

export type DeviceResourceDeliveryErrorCode =
  | "not_found"
  | "invalid_record"
  | "invalid_transition"
  | "binding_mismatch"
  | "already_exists"
  | "artifact_unavailable";

export class DeviceResourceDeliveryError extends Error {
  constructor(readonly code: DeviceResourceDeliveryErrorCode, message: string) {
    super(message);
    this.name = "DeviceResourceDeliveryError";
  }
}

export interface DeviceResourceDeliveryManagerOptions {
  readonly store?: DeviceResourceDeliveryStore;
  readonly registry: DeviceResourceRegistry;
  readonly now?: () => string;
  readonly artifactTransferManager?: DeviceResourceArtifactTransferManager;
}

export interface DeviceResourceDeliveryStageInput {
  readonly deliveryId?: string;
  readonly manifest: DeviceResourceManifestV1;
  readonly compatibility: DeviceResourceCompatibilityContextV1;
  readonly artifactDigest: string;
  readonly artifactTransferId?: string;
  readonly binding: DeviceResourceDeliveryBindingV1;
}

export interface DeviceResourceChannelActivationInputV1 {
  readonly delivery: DeviceResourceDeliveryRecordV1;
  readonly artifactBytes: Uint8Array;
}

export interface DeviceResourceChannelVerificationV1 {
  readonly verified: true;
  readonly runtimeId: string;
  readonly runtimeKind: DeviceResourceDeliveryRuntimeKindV1;
  readonly resourceId: string;
  readonly revision: string;
  readonly artifactDigest: string;
}

/** Native Mobile/PC/Edge/target package channel supplied by the owning runtime. */
export interface DeviceResourceChannelExecutorV1 {
  activate(input: DeviceResourceChannelActivationInputV1): void | Promise<void>;
  verify(input: DeviceResourceChannelActivationInputV1): DeviceResourceChannelVerificationV1 | Promise<DeviceResourceChannelVerificationV1>;
  rollback(input: DeviceResourceChannelActivationInputV1): void | Promise<void>;
  /** Discard a partially installed candidate, including after activate itself rejects. */
  abortActivation?(input: DeviceResourceChannelActivationInputV1): void | Promise<void>;
  readActiveProfile?(delivery: DeviceResourceDeliveryRecordV1): Promise<DeviceProfileV1>;
}

export class DeviceResourceDeliveryManager {
  readonly #channelResources = new Set<string>();
  readonly store: DeviceResourceDeliveryStore;
  readonly registry: DeviceResourceRegistry;
  readonly now: () => string;
  readonly artifactTransferManager?: DeviceResourceArtifactTransferManager;

  constructor(options: DeviceResourceDeliveryManagerOptions) {
    this.store = options.store ?? new InMemoryDeviceResourceDeliveryStore();
    this.registry = options.registry;
    this.now = options.now ?? (() => new Date().toISOString());
    this.artifactTransferManager = options.artifactTransferManager;
    this.recoverAfterRestart();
  }

  stage(input: DeviceResourceDeliveryStageInput): DeviceResourceDeliveryRecordV1 {
    const deliveryId = input.deliveryId ?? randomUUID();
    if (this.store.read(deliveryId)) {
      throw new DeviceResourceDeliveryError("already_exists", `resource delivery already exists: ${deliveryId}`);
    }
    this.validateBinding(input.binding, input.compatibility);
    if (input.artifactTransferId !== undefined) {
      const transfer = this.artifactTransferManager?.read(input.artifactTransferId);
      if (!transfer || transfer.deliveryId !== deliveryId || transfer.artifactDigest !== input.artifactDigest) {
        throw new DeviceResourceDeliveryError("artifact_unavailable", "resource artifact transfer is missing or does not match the delivery");
      }
    }
    this.registry.validateInstall({
      manifest: input.manifest,
      compatibility: input.compatibility,
      artifactDigest: input.artifactDigest,
    });
    const now = this.now();
    const record: DeviceResourceDeliveryRecordV1 = {
      schemaVersion: "1.0",
      deliveryId,
      resourceId: input.manifest.resourceId,
      revision: input.manifest.revision,
      artifactDigest: input.artifactDigest,
      ...(input.artifactTransferId === undefined ? {} : { artifactTransferId: input.artifactTransferId }),
      manifest: input.manifest,
      compatibility: input.compatibility,
      binding: input.binding,
      state: "staged",
      attempt: 1,
      createdAt: now,
      updatedAt: now,
    };
    this.write(record);
    return record;
  }

  verify(deliveryId: string): DeviceResourceDeliveryRecordV1 {
    const current = this.require(deliveryId);
    if (current.state !== "staged") {
      throw new DeviceResourceDeliveryError("invalid_transition", `delivery cannot be verified from ${current.state}`);
    }
    try {
      this.verifyArtifactTransfer(current);
      this.registry.validateInstall(this.installInput(current));
    } catch (error) {
      return this.fail(current, failureFor(error, "compatibility_failed", this.now()));
    }
    return this.write({ ...current, state: "verified", updatedAt: this.now(), failure: undefined });
  }

  activate(deliveryId: string): DeviceResourceDeliveryRecordV1 {
    const current = this.require(deliveryId);
    if (current.state !== "verified") {
      throw new DeviceResourceDeliveryError("invalid_transition", `delivery cannot be activated from ${current.state}`);
    }
    this.assertChannelIdle(current);
    const activating = this.write({ ...current, state: "activating", attempt: current.attempt + 1, updatedAt: this.now(), failure: undefined });
    try {
      this.registry.install(this.installInput(activating));
      this.registry.activate(activating.resourceId);
      return this.write({ ...activating, state: "active", updatedAt: this.now() });
    } catch (error) {
      return this.fail(activating, failureFor(error, "activation_failed", this.now()));
    }
  }

  async activateThroughChannel(deliveryId: string, executor: DeviceResourceChannelExecutorV1): Promise<DeviceResourceDeliveryRecordV1> {
    const current = this.require(deliveryId);
    if (current.state !== "verified") {
      throw new DeviceResourceDeliveryError("invalid_transition", `delivery cannot be activated from ${current.state}`);
    }
    this.assertChannelIdle(current);
    this.registry.validateInstall(this.installInput(current));
    const artifactBytes = this.readArtifactBytes(current);
    const activating = this.write({ ...current, state: "activating", attempt: current.attempt + 1, updatedAt: this.now(), failure: undefined });
    const input = { delivery: activating, artifactBytes } satisfies DeviceResourceChannelActivationInputV1;
    this.#channelResources.add(current.resourceId);
    let installed = false;
    try {
      this.registry.validateInstall(this.installInput(activating));
      await executor.activate(input);
      installed = true;
      const verification = await executor.verify(input);
      if (!isChannelVerificationFor(verification, activating)) {
        throw new DeviceResourceDeliveryError("binding_mismatch", "native resource channel verification did not match the delivery binding");
      }
      return this.commit(() => {
        this.registry.installActive(this.installInput(activating));
        return this.write({ ...activating, state: "active", updatedAt: this.now(), failure: undefined });
      });
    } catch (error) {
      const failure = failureFor(error, "activation_failed", this.now());
      try {
        if (executor.abortActivation) await executor.abortActivation(input);
        else if (installed) await executor.rollback(input);
      } catch (rollbackError) {
        const detail = failureFor(rollbackError, "activation_failed", this.now());
        return this.fail(activating, { ...failure, message: `${failure.message.slice(0, 480)}; rollback failed: ${detail.message.slice(0, 500)}` });
      }
      return this.fail(activating, failure);
    } finally {
      this.#channelResources.delete(current.resourceId);
    }
  }

  /**
   * Re-read a package that is already active through its owning platform
   * channel. This is deliberately separate from activation so a runtime
   * upgrade can prove the native package that is installed before committing
   * its lifecycle record.
   */
  async verifyActiveThroughChannel(
    deliveryId: string,
    executor: DeviceResourceChannelExecutorV1,
  ): Promise<DeviceResourceChannelVerificationV1> {
    const current = this.require(deliveryId);
    if (current.state !== "active") {
      throw new DeviceResourceDeliveryError("invalid_transition", `delivery cannot be read back from ${current.state}`);
    }
    this.assertChannelIdle(current);
    this.registry.validateInstall(this.installInput(current));
    const artifactBytes = this.readArtifactBytes(current);
    const input = { delivery: current, artifactBytes } satisfies DeviceResourceChannelActivationInputV1;
    this.#channelResources.add(current.resourceId);
    try {
      const verification = await executor.verify(input);
      if (!isChannelVerificationFor(verification, current)) {
        throw new DeviceResourceDeliveryError("binding_mismatch", "native resource channel verification did not match the active delivery");
      }
      return verification;
    } finally {
      this.#channelResources.delete(current.resourceId);
    }
  }

  rollback(deliveryId: string): DeviceResourceDeliveryRecordV1 {
    const current = this.require(deliveryId);
    if (current.state !== "active") {
      throw new DeviceResourceDeliveryError("invalid_transition", `delivery cannot be rolled back from ${current.state}`);
    }
    this.assertChannelIdle(current);
    try {
      this.registry.rollback(current.resourceId);
    } catch (error) {
      return this.fail(current, failureFor(error, "activation_failed", this.now()));
    }
    return this.write({ ...current, state: "rolled_back", updatedAt: this.now() });
  }

  async rollbackThroughChannel(deliveryId: string, executor: DeviceResourceChannelExecutorV1): Promise<DeviceResourceDeliveryRecordV1> {
    const current = this.require(deliveryId);
    if (current.state !== "active") {
      throw new DeviceResourceDeliveryError("invalid_transition", `delivery cannot be rolled back from ${current.state}`);
    }
    this.assertChannelIdle(current);
    const registered = this.registry.read(current.resourceId);
    if (registered?.state !== "active" || registered.manifest.revision !== current.revision
      || registered.manifest.digest !== current.artifactDigest || !registered.previousRevision
      || !this.registry.store.readRevision(current.resourceId, registered.previousRevision)) {
      throw new DeviceResourceDeliveryError("invalid_transition", "delivery does not own a current resource with a previous revision");
    }
    this.registry.validateInstall(this.installInput(current));
    const input = { delivery: current, artifactBytes: this.readArtifactBytes(current) } satisfies DeviceResourceChannelActivationInputV1;
    this.#channelResources.add(current.resourceId);
    try {
      await executor.rollback(input);
      return this.commit(() => {
        this.registry.rollback(current.resourceId);
        return this.write({ ...current, state: "rolled_back", updatedAt: this.now() });
      });
    } finally {
      this.#channelResources.delete(current.resourceId);
    }
  }

  private commit<T>(operation: () => T): T {
    return this.store.transaction ? this.store.transaction(operation) : operation();
  }

  private assertChannelIdle(record: DeviceResourceDeliveryRecordV1): void {
    if (this.#channelResources.has(record.resourceId)) {
      throw new DeviceResourceDeliveryError("invalid_transition", "a resource channel operation is in progress");
    }
  }

  recoverAfterRestart(): readonly DeviceResourceDeliveryRecordV1[] {
    const recovered: DeviceResourceDeliveryRecordV1[] = [];
    for (const record of this.store.list()) {
      if (record.state !== "activating") continue;
      recovered.push(this.fail(record, { code: "interrupted", message: "resource delivery was interrupted before activation completed", at: this.now() }));
    }
    return recovered;
  }

  read(deliveryId: string): DeviceResourceDeliveryRecordV1 | undefined {
    return this.store.read(deliveryId);
  }

  readActive(deliveryId: string): DeviceResourceDeliveryRecordV1 | undefined {
    const delivery = this.read(deliveryId);
    if (delivery?.state !== "active") return undefined;
    const current = this.registry.read(delivery.resourceId);
    if (current?.state !== "active" || current.manifest.revision !== delivery.revision
      || current.manifest.digest !== delivery.artifactDigest) return undefined;
    try {
      this.registry.validateInstall(this.installInput(delivery));
    } catch (error) {
      if (error instanceof DeviceResourceRegistryError) return undefined;
      throw error;
    }
    return delivery;
  }

  list(): readonly DeviceResourceDeliveryRecordV1[] {
    return this.store.list();
  }

  private validateBinding(binding: DeviceResourceDeliveryBindingV1, compatibility: DeviceResourceCompatibilityContextV1): void {
    if (!isDeviceResourceDeliveryBindingV1(binding)
      || !isDeviceResourceCompatibilityContextV1(compatibility)
      || binding.platform !== compatibility.platform) {
      throw new DeviceResourceDeliveryError("binding_mismatch", "delivery binding platform must match compatibility context");
    }
    const expectedRuntime = binding.channel === "mobile_app"
      ? "mobile"
      : binding.channel === "pc_runtime"
        ? "pc"
        : binding.channel === "edge_runtime"
          ? "edge"
          : binding.channel === "target_maintenance"
            ? "target"
            : undefined;
    if (expectedRuntime && binding.runtimeKind !== expectedRuntime) {
      throw new DeviceResourceDeliveryError("binding_mismatch", "delivery channel is not valid for the runtime kind");
    }
    if (binding.runtimeKind === "target" && !binding.targetId) {
      throw new DeviceResourceDeliveryError("binding_mismatch", "target runtime delivery requires targetId");
    }
  }

  private installInput(record: DeviceResourceDeliveryRecordV1): DeviceResourceInstallInput {
    return {
      manifest: record.manifest,
      compatibility: record.compatibility,
      artifactDigest: record.artifactDigest,
    };
  }

  private verifyArtifactTransfer(record: DeviceResourceDeliveryRecordV1): void {
    if (record.artifactTransferId === undefined) return;
    const transferManager = this.artifactTransferManager;
    if (!transferManager) throw new DeviceResourceDeliveryError("artifact_unavailable", "resource artifact transfer manager is not configured");
    try {
      const bytes = transferManager.readCompleteBytes(record.artifactTransferId);
      if (deviceResourceArtifactDigestV1(bytes) !== record.artifactDigest) {
        throw new DeviceResourceDeliveryError("artifact_unavailable", "resource artifact transfer digest does not match the delivery");
      }
    } catch (error) {
      if (error instanceof DeviceResourceDeliveryError) throw error;
      if (error instanceof DeviceResourceArtifactTransferError) {
        throw new DeviceResourceDeliveryError("artifact_unavailable", error.message);
      }
      throw error;
    }
  }

  private readArtifactBytes(record: DeviceResourceDeliveryRecordV1): Uint8Array {
    if (record.artifactTransferId === undefined) {
      throw new DeviceResourceDeliveryError("artifact_unavailable", "native resource channel requires a completed artifact transfer");
    }
    const transferManager = this.artifactTransferManager;
    if (!transferManager) throw new DeviceResourceDeliveryError("artifact_unavailable", "resource artifact transfer manager is not configured");
    try {
      return transferManager.readCompleteBytes(record.artifactTransferId);
    } catch (error) {
      if (error instanceof DeviceResourceArtifactTransferError) {
        throw new DeviceResourceDeliveryError("artifact_unavailable", error.message);
      }
      throw error;
    }
  }

  private fail(record: DeviceResourceDeliveryRecordV1, failure: { readonly code: DeviceResourceDeliveryFailureCodeV1; readonly message: string; readonly at: string }): DeviceResourceDeliveryRecordV1 {
    return this.write({ ...record, state: "failed", updatedAt: failure.at, failure });
  }

  private write(record: DeviceResourceDeliveryRecordV1): DeviceResourceDeliveryRecordV1 {
    if (!isDeviceResourceDeliveryRecordV1(record)) {
      throw new DeviceResourceDeliveryError("invalid_record", "resource delivery record is invalid");
    }
    this.store.write(record);
    return record;
  }

  private require(deliveryId: string): DeviceResourceDeliveryRecordV1 {
    const record = this.store.read(deliveryId);
    if (!record) throw new DeviceResourceDeliveryError("not_found", `resource delivery is not found: ${deliveryId}`);
    return record;
  }
}

function isChannelVerificationFor(value: unknown, record: DeviceResourceDeliveryRecordV1): value is DeviceResourceChannelVerificationV1 {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return Object.keys(candidate).every(key => ["verified", "runtimeId", "runtimeKind", "resourceId", "revision", "artifactDigest"].includes(key))
    && candidate.verified === true
    && candidate.runtimeId === record.binding.runtimeId
    && candidate.runtimeKind === record.binding.runtimeKind
    && candidate.resourceId === record.resourceId
    && candidate.revision === record.revision
    && candidate.artifactDigest === record.artifactDigest;
}

function failureFor(error: unknown, fallback: DeviceResourceDeliveryFailureCodeV1, at: string): {
  readonly code: DeviceResourceDeliveryFailureCodeV1;
  readonly message: string;
  readonly at: string;
} {
  const code = error instanceof DeviceResourceDeliveryError && error.code === "artifact_unavailable"
    ? "artifact_unavailable"
    : error instanceof DeviceResourceRegistryError
    ? error.code === "digest_mismatch" ? "digest_mismatch"
      : error.code === "signature_invalid" ? "signature_invalid"
      : error.code === "incompatible" ? "compatibility_failed"
        : error.code === "dependency_missing" ? "dependency_missing" : fallback
    : fallback;
  return {
    code,
    message: error instanceof Error ? error.message.slice(0, 1024) : String(error).slice(0, 1024),
    at,
  };
}
