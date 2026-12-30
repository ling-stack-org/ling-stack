import {
  isDeviceCredentialDeliveryLeaseV1,
  type DeviceCredentialDeliveryLeaseV1,
} from "@ling-stack/contracts";

/** The one-shot material returned to an enrolled Mobile or Edge executor. */
export interface RemoteDeviceCredentialResolutionV1 {
  readonly secretRef: string;
  readonly targetDeviceId: string;
  readonly revision: string;
  readonly value: string;
}

export interface RemoteDeviceCredentialDeliveryBindingV1 {
  readonly actionId: string;
  readonly recipientOwnerKind: "daemon" | "mobile" | "edge";
  readonly recipientOwnerId: string;
  readonly routeRevision: string;
}

export interface RemoteDeviceCredentialDeliveryResolutionV1 {
  readonly lease: DeviceCredentialDeliveryLeaseV1;
  /** Secret material is returned to the caller and is never cached by this client. */
  readonly resolution: RemoteDeviceCredentialResolutionV1;
}

export interface RemoteDeviceCredentialDeliveryClientOptions {
  readonly origin: string;
  /** The per-lease bearer issued to the native runtime. */
  readonly bearerCredential: string;
  readonly fetchImpl?: typeof globalThis.fetch;
}

export interface RemoteDeviceCredentialDeliveryResolveInputV1 {
  readonly deviceId: string;
  readonly leaseId: string;
  readonly binding: RemoteDeviceCredentialDeliveryBindingV1;
  readonly signal?: AbortSignal;
}

/**
 * Native Mobile/Edge adapter for the Daemon's credential-delivery resolve route.
 * It performs one authenticated request and keeps no lease or secret state.
 */
export class RemoteDeviceCredentialDeliveryClient {
  readonly #origin: string;
  readonly #bearerCredential: string;
  readonly #fetch: typeof globalThis.fetch;

  constructor(options: RemoteDeviceCredentialDeliveryClientOptions) {
    if (!isOrigin(options.origin) || !isText(options.bearerCredential, 8192)) {
      throw new TypeError("Credential delivery client origin and bearer credential are invalid");
    }
    this.#origin = options.origin;
    this.#bearerCredential = options.bearerCredential;
    this.#fetch = options.fetchImpl ?? globalThis.fetch;
  }

  async resolve(input: RemoteDeviceCredentialDeliveryResolveInputV1): Promise<RemoteDeviceCredentialDeliveryResolutionV1> {
    if (!isText(input.deviceId, 512) || !isText(input.leaseId, 256) || !isBinding(input.binding)) {
      throw new TypeError("Credential delivery resolve input is invalid");
    }
    const url = new URL(
      `/device-support/lifecycle/${encodeURIComponent(input.deviceId)}/credential-delivery/${encodeURIComponent(input.leaseId)}/resolve`,
      this.#origin,
    );
    const response = await this.#fetch(url, {
      method: "POST",
      redirect: "error",
      signal: input.signal,
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${this.#bearerCredential}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(input.binding),
    });
    const body: unknown = await response.json();
    if (!response.ok) {
      const message = isRecord(body) && typeof body.message === "string" ? body.message : `credential_delivery_http_${response.status}`;
      throw new Error(message);
    }
    if (!isRecord(body) || !isDeviceCredentialDeliveryLeaseV1(body.lease) || !isResolution(body.resolution)
      || body.lease.targetDeviceId !== input.deviceId
      || body.lease.leaseId !== input.leaseId
      || body.lease.actionId !== input.binding.actionId
      || body.lease.recipientOwnerKind !== input.binding.recipientOwnerKind
      || body.lease.recipientOwnerId !== input.binding.recipientOwnerId
      || body.lease.routeRevision !== input.binding.routeRevision
      || body.lease.state !== "delivered"
      || body.resolution.targetDeviceId !== body.lease.targetDeviceId
      || body.resolution.secretRef !== body.lease.secretReference.ref
      || body.resolution.revision !== body.lease.secretReference.revision) {
      throw new Error("Credential delivery response is invalid");
    }
    return { lease: body.lease, resolution: body.resolution };
  }
}

function isResolution(value: unknown): value is RemoteDeviceCredentialResolutionV1 {
  return isRecord(value)
    && isText(value.secretRef, 512)
    && isText(value.targetDeviceId, 512)
    && isText(value.revision, 128)
    && isText(value.value, 64 * 1024);
}

function isBinding(value: unknown): value is RemoteDeviceCredentialDeliveryBindingV1 {
  return isRecord(value)
    && isText(value.actionId, 256)
    && (value.recipientOwnerKind === "daemon" || value.recipientOwnerKind === "mobile" || value.recipientOwnerKind === "edge")
    && isText(value.recipientOwnerId, 512)
    && isText(value.routeRevision, 128);
}

function isOrigin(value: unknown): value is string {
  if (!isText(value, 2048)) return false;
  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:") && url.pathname === "/"
      && !url.username && !url.password && !url.search && !url.hash;
  } catch {
    return false;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isText(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= max && value.trim() === value;
}
