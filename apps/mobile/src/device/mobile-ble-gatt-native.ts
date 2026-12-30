import LingDeviceBleModule from "../../modules/ling-device-ble";

import { MobileBleGattBridgeFactory } from "./mobile-ble-gatt-bridge";
import { NativeMobileBleGattAdapter } from "./mobile-ble-gatt-native-adapter";

export function createNativeMobileBleGattBridgeFactory(options: {
  readonly targetDeviceId: string;
  readonly timeoutMs?: number;
}): MobileBleGattBridgeFactory {
  return new MobileBleGattBridgeFactory({
    targetDeviceId: options.targetDeviceId,
    adapterFactory: () => new NativeMobileBleGattAdapter({ api: LingDeviceBleModule, timeoutMs: options.timeoutMs }),
  });
}
