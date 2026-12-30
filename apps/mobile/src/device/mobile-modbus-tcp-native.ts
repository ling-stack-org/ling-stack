import LingDeviceTcpModule from "../../modules/ling-device-tcp";

import { MobileModbusTcpBridgeFactory } from "./mobile-modbus-tcp-bridge";
import { NativeMobileModbusTcpAdapter } from "./mobile-modbus-tcp-native-adapter";

/**
 * Creates the production Mobile Modbus TCP bridge. The caller still supplies
 * the target id so a bridge cannot be reused across approved device bindings.
 */
export function createNativeMobileModbusTcpBridgeFactory(options: {
  readonly targetDeviceId: string;
  readonly timeoutMs?: number;
  readonly now?: () => string;
}): MobileModbusTcpBridgeFactory {
  return new MobileModbusTcpBridgeFactory({
    targetDeviceId: options.targetDeviceId,
    now: options.now,
    adapterFactory: () => new NativeMobileModbusTcpAdapter({
      api: LingDeviceTcpModule,
      timeoutMs: options.timeoutMs,
      now: options.now,
    }),
  });
}
