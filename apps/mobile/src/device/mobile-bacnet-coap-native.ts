import LingDeviceUdpModule from "../../modules/ling-device-udp";
import { MobileBacnetCoapBridgeFactory } from "./mobile-bacnet-coap-bridge";
import { NativeMobileBacnetCoapAdapter } from "./mobile-bacnet-coap-native-adapter";

/** Creates the production Mobile BACnet/IP and CoAP bridge factory. */
export function createNativeMobileBacnetCoapBridgeFactory(options: {
  readonly targetDeviceId: string;
  readonly timeoutMs?: number;
  readonly now?: () => string;
}): MobileBacnetCoapBridgeFactory {
  return new MobileBacnetCoapBridgeFactory({
    targetDeviceId: options.targetDeviceId,
    now: options.now,
    adapterFactory: () => new NativeMobileBacnetCoapAdapter({
      api: LingDeviceUdpModule,
      timeoutMs: options.timeoutMs,
      now: options.now,
    }),
  });
}
