import {
  RemoteDeviceCredentialDeliveryClient,
  type RemoteDeviceCredentialDeliveryBindingV1,
  type RemoteDeviceCredentialDeliveryResolutionV1,
} from "@ling-stack/remote-client";
import type { RemoteBindingV1 } from "@ling-stack/remote-client";

/**
 * Resolves one Daemon-issued credential lease for the currently enrolled
 * Mobile runtime. The bearer is supplied by the native executor for this
 * attempt and is deliberately not persisted by this adapter.
 */
export async function resolveMobileDeviceCredentialDelivery(
  options: {
    readonly binding: RemoteBindingV1;
    readonly bearerCredential: string;
    readonly targetDeviceId: string;
    readonly leaseId: string;
    readonly deliveryBinding: RemoteDeviceCredentialDeliveryBindingV1;
    readonly signal?: AbortSignal;
    readonly fetchImpl?: typeof globalThis.fetch;
  },
): Promise<RemoteDeviceCredentialDeliveryResolutionV1> {
  if (options.binding.status !== "active") {
    throw new Error("mobile_credential_delivery_unavailable");
  }
  const client = new RemoteDeviceCredentialDeliveryClient({
    origin: options.binding.gatewayOrigin,
    bearerCredential: options.bearerCredential,
    fetchImpl: options.fetchImpl,
  });
  return await client.resolve({
    deviceId: options.targetDeviceId,
    leaseId: options.leaseId,
    binding: options.deliveryBinding,
    signal: options.signal,
  });
}
