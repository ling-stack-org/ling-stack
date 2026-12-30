import LingDeviceTcpModule from "../../modules/ling-device-tcp";
import type {
  RemoteBindingV1,
  RemoteDeviceCredentialDeliveryBindingV1,
} from "@ling-stack/remote-client";
import { resolveMobileDeviceCredentialDelivery } from "../remote/mobile-credential-delivery";
import { MobileMqttCommandBridgeFactory } from "./mobile-mqtt-command-bridge";
import {
  NativeMobileMqttCommandAdapter,
  type MobileMqttCredentialsV1,
  type MobileMqttCredentialResolverV1,
} from "./mobile-mqtt-command-native-adapter";

export interface NativeMobileMqttCredentialDeliveryOptionsV1 {
  readonly binding: RemoteBindingV1;
  readonly bearerCredential: string;
  readonly leaseId: string;
  readonly deliveryBinding: RemoteDeviceCredentialDeliveryBindingV1;
  readonly fetchImpl?: typeof globalThis.fetch;
  /** Converts the opaque secret-broker value into MQTT CONNECT fields. */
  readonly parseCredentials: (value: string) => MobileMqttCredentialsV1;
}

export function createNativeMobileMqttCommandBridgeFactory(options: {
  readonly targetDeviceId: string;
  readonly ownerId: string;
  readonly clientId: string;
  readonly credentials?: { readonly username?: string; readonly password?: string };
  readonly credentialDelivery?: NativeMobileMqttCredentialDeliveryOptionsV1;
  readonly timeoutMs?: number;
  readonly now?: () => string;
}): MobileMqttCommandBridgeFactory {
  if (options.credentialDelivery !== undefined
    && (options.credentialDelivery.deliveryBinding.recipientOwnerKind !== "mobile"
      || options.credentialDelivery.deliveryBinding.recipientOwnerId !== options.ownerId)) {
    throw new Error("mobile MQTT credential delivery must be bound to the current mobile owner");
  }
  const resolveCredentials = options.credentialDelivery === undefined
    ? undefined
    : createCredentialResolver(options.credentialDelivery);
  return new MobileMqttCommandBridgeFactory({
    targetDeviceId: options.targetDeviceId,
    ownerId: options.ownerId,
    now: options.now,
    adapterFactory: () => new NativeMobileMqttCommandAdapter({
      api: LingDeviceTcpModule,
      clientId: options.clientId,
      credentials: options.credentials,
      resolveCredentials,
      timeoutMs: options.timeoutMs,
      now: options.now,
    }),
  });
}

function createCredentialResolver(
  options: NativeMobileMqttCredentialDeliveryOptionsV1,
): MobileMqttCredentialResolverV1 {
  return async input => {
    const resolved = await resolveMobileDeviceCredentialDelivery({
      binding: options.binding,
      bearerCredential: options.bearerCredential,
      targetDeviceId: input.targetDeviceId,
      leaseId: options.leaseId,
      deliveryBinding: options.deliveryBinding,
      fetchImpl: options.fetchImpl,
    });
    return options.parseCredentials(resolved.resolution.value);
  };
}
