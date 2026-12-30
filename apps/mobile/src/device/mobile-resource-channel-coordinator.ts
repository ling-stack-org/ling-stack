import type { RemoteBindingV1 } from "@ling-stack/remote-client";

import {
  createMobileResourceChannelExecutor,
  MobileResourceChannelError,
  type MobileResourceChannelConfigV1,
  type MobileResourceChannelExecutorV1,
  type MobileResourceChannelActivationInputV1,
  type MobileResourceChannelVerificationV1,
} from "./mobile-resource-channel.ts";
import type { MobileArtifactStorageBackendV1 } from "./mobile-artifact-staging.ts";

export type { MobileResourceChannelExecutorV1 } from "./mobile-resource-channel.ts";

export interface MobileResourceChannelCoordinatorOptions {
  /** The pairing snapshot this local channel is allowed to serve. */
  readonly binding: RemoteBindingV1;
  /** Runtime identity used by DeviceResourceDeliveryBindingV1. */
  readonly runtimeId: string;
  readonly platform: MobileResourceChannelConfigV1["platform"];
  readonly targetId?: string;
  readonly storage: MobileArtifactStorageBackendV1;
  /** Re-reads the durable pairing record before every channel operation. */
  readonly readBinding: () => Promise<RemoteBindingV1 | undefined>;
}

/**
 * Composes the paired Mobile binding with the local AsyncStorage resource
 * channel. It is deliberately a local executor boundary. Artifact delivery
 * and signed Gateway transport remain owned by their existing runtimes.
 */
export class MobileResourceChannelCoordinator implements MobileResourceChannelExecutorV1 {
  readonly #expectedBinding: RemoteBindingV1;
  readonly #readBinding: () => Promise<RemoteBindingV1 | undefined>;
  readonly #executor: MobileResourceChannelExecutorV1;
  #usable = true;

  constructor(options: MobileResourceChannelCoordinatorOptions) {
    if (options.binding.status !== "active") throw new MobileResourceChannelError("Mobile resource channel requires an active pairing");
    if (!options.runtimeId) throw new MobileResourceChannelError("Mobile resource channel runtime identity is required");
    if (!options.binding.workspaceBindingId) throw new MobileResourceChannelError("Mobile resource channel requires an active workspace binding");
    this.#expectedBinding = options.binding;
    this.#readBinding = options.readBinding;
    this.#executor = createMobileResourceChannelExecutor({
      runtimeId: options.runtimeId,
      runtimeKind: "mobile",
      platform: options.platform,
      ...(options.binding.workspaceBindingId === undefined ? {} : { workspaceBindingId: options.binding.workspaceBindingId }),
      ...(options.targetId === undefined ? {} : { targetId: options.targetId }),
    }, options.storage);
  }

  /** Prevents any subsequent local storage operation after revoke or unpair. */
  revoke(): void {
    this.#usable = false;
  }

  async activate(input: MobileResourceChannelActivationInputV1): Promise<void> {
    await this.#assertUsable();
    await this.#executor.activate(input);
  }

  async verify(input: MobileResourceChannelActivationInputV1): Promise<MobileResourceChannelVerificationV1> {
    await this.#assertUsable();
    return await this.#executor.verify(input);
  }

  async rollback(input: MobileResourceChannelActivationInputV1): Promise<void> {
    await this.#assertUsable();
    await this.#executor.rollback(input);
  }

  async abortActivation(input: MobileResourceChannelActivationInputV1): Promise<void> {
    await this.#assertUsable();
    await this.#executor.abortActivation(input);
  }

  async #assertUsable(): Promise<void> {
    if (!this.#usable) throw new MobileResourceChannelError("Mobile resource channel is revoked");
    const current = await this.#readBinding();
    if (!current || current.status !== "active") {
      this.revoke();
      throw new MobileResourceChannelError("Mobile resource channel pairing is no longer active");
    }
    if (!this.#usable) throw new MobileResourceChannelError("Mobile resource channel is revoked");
    if (!sameRemoteBinding(current, this.#expectedBinding)) {
      this.revoke();
      throw new MobileResourceChannelError("Mobile resource channel pairing binding drifted");
    }
  }
}

export function createMobileResourceChannelCoordinator(options: MobileResourceChannelCoordinatorOptions): MobileResourceChannelCoordinator {
  return new MobileResourceChannelCoordinator(options);
}

function sameRemoteBinding(left: RemoteBindingV1, right: RemoteBindingV1): boolean {
  return left.version === right.version
    && left.status === right.status
    && left.gatewayId === right.gatewayId
    && left.gatewayOrigin === right.gatewayOrigin
    && left.gatewayIdentityFingerprint === right.gatewayIdentityFingerprint
    && left.gatewayIdentityPublicKeyJwk.kty === right.gatewayIdentityPublicKeyJwk.kty
    && left.gatewayIdentityPublicKeyJwk.crv === right.gatewayIdentityPublicKeyJwk.crv
    && left.gatewayIdentityPublicKeyJwk.x === right.gatewayIdentityPublicKeyJwk.x
    && left.gatewayIdentityPublicKeyJwk.y === right.gatewayIdentityPublicKeyJwk.y
    && left.deviceId === right.deviceId
    && left.deviceKeyId === right.deviceKeyId
    && left.deviceEpoch === right.deviceEpoch
    && left.pairedAt === right.pairedAt
    && left.workspaceBindingId === right.workspaceBindingId;
}
