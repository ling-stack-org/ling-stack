import {
  isDeviceSecretReferenceV1,
  type DeviceSecretReferenceV1,
} from "@ling-stack/contracts";

/**
 * A target-scoped secret request. The action id is part of the broker boundary
 * so an implementation can bind the materialisation to an admitted attempt.
 */
export interface DeviceSecretResolveInputV1 {
  readonly actionId: string;
  readonly targetDeviceId: string;
  readonly reference: DeviceSecretReferenceV1;
  readonly now: string;
}

export interface DeviceSecretResolutionV1 {
  readonly secretRef: string;
  readonly targetDeviceId: string;
  readonly revision: string;
  /** Material is returned to the authorized executor and is never persisted by this module. */
  readonly value: string;
}

/** A manager-issued lease binds the in-memory material to its audit row. */
export interface DeviceSecretLeaseV1 extends DeviceSecretResolutionV1 {
  readonly auditId: string;
}

export type DeviceSecretBrokerErrorCode =
  | "invalid_reference"
  | "target_mismatch"
  | "revision_mismatch"
  | "expired"
  | "not_found"
  | "unavailable";

export class DeviceSecretBrokerError extends Error {
  constructor(readonly code: DeviceSecretBrokerErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "DeviceSecretBrokerError";
  }
}

/** Implemented by a keychain, platform vault, or remote target-owned broker. */
export interface DeviceSecretBrokerV1 {
  resolve(input: DeviceSecretResolveInputV1): DeviceSecretResolutionV1;
}

interface RegisteredSecret {
  readonly reference: DeviceSecretReferenceV1;
  readonly value: string;
}

/**
 * In-memory broker for local execution and fixtures. It deliberately has no
 * persistence API: callers must provide a real platform/remote broker when
 * secrets need to survive process restart.
 */
export class InMemoryDeviceSecretBroker implements DeviceSecretBrokerV1 {
  readonly #secrets = new Map<string, RegisteredSecret>();

  register(reference: DeviceSecretReferenceV1, value: string): void {
    if (!isDeviceSecretReferenceV1(reference) || typeof value !== "string" || value.length === 0) {
      throw new DeviceSecretBrokerError("invalid_reference", "device secret reference or material is invalid");
    }
    this.#secrets.set(secretKey(reference.targetDeviceId, reference.ref), { reference: { ...reference }, value });
  }

  revoke(targetDeviceId: string, secretRef: string): void {
    this.#secrets.delete(secretKey(targetDeviceId, secretRef));
  }

  resolve(input: DeviceSecretResolveInputV1): DeviceSecretResolutionV1 {
    if (!isDeviceSecretReferenceV1(input.reference) || input.targetDeviceId !== input.reference.targetDeviceId) {
      throw new DeviceSecretBrokerError("target_mismatch", "secret reference is not bound to the requested target");
    }
    const stored = this.#secrets.get(secretKey(input.targetDeviceId, input.reference.ref));
    if (!stored) throw new DeviceSecretBrokerError("not_found", "target secret is not available");
    assertDeviceSecretReferenceBinding(stored.reference, input);
    return {
      secretRef: input.reference.ref,
      targetDeviceId: input.targetDeviceId,
      revision: input.reference.revision,
      value: stored.value,
    };
  }
}

export function assertDeviceSecretReferenceBinding(registered: DeviceSecretReferenceV1, input: DeviceSecretResolveInputV1): void {
  const { reference, targetDeviceId, now, actionId } = input;
  if (!isDeviceSecretReferenceV1(reference) || reference.targetDeviceId !== targetDeviceId) {
    throw new DeviceSecretBrokerError("target_mismatch", "secret reference is not bound to the requested target");
  }
  const at = Date.parse(now);
  if (!actionId?.trim() || !Number.isFinite(at)) {
    throw new DeviceSecretBrokerError("invalid_reference", "secret resolution context is invalid");
  }
  if (registered.targetDeviceId !== targetDeviceId || registered.ref !== reference.ref || registered.purpose !== reference.purpose) {
    throw new DeviceSecretBrokerError("target_mismatch", "target secret purpose or binding does not match");
  }
  if (registered.revision !== reference.revision) {
    throw new DeviceSecretBrokerError("revision_mismatch", "target secret revision does not match");
  }
  if (at >= Math.min(Date.parse(registered.expiresAt), Date.parse(reference.expiresAt))) {
    throw new DeviceSecretBrokerError("expired", "secret reference has expired");
  }
}

export function assertDeviceSecretResolution(reference: DeviceSecretReferenceV1, resolution: DeviceSecretResolutionV1): void {
  if (resolution?.targetDeviceId !== reference.targetDeviceId || resolution.secretRef !== reference.ref) {
    throw new DeviceSecretBrokerError("target_mismatch", "secret broker returned an unrelated target reference");
  }
  if (resolution.revision !== reference.revision) {
    throw new DeviceSecretBrokerError("revision_mismatch", "secret broker returned a different revision");
  }
  if (typeof resolution.value !== "string" || !resolution.value.length) {
    throw new DeviceSecretBrokerError("unavailable", "target secret material is unavailable");
  }
}

function secretKey(targetDeviceId: string, secretRef: string): string {
  return `${targetDeviceId}\u0000${secretRef}`;
}
