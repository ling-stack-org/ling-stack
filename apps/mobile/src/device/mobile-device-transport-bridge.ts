import type {
  DeviceActionRequestV1,
  DeviceActionResultV1,
  DeviceVerificationResultV1,
  MobileConnectionStateV1,
  MobileTransportBindingV1,
} from "@ling-stack/contracts";

/**
 * Platform boundary for a phone-owned device connection. Native code owns
 * sockets, BLE sessions, USB handles, and OS prompts; task state and approval
 * remain in the mobile execution facade.
 */
export interface MobileDeviceTransportBridge {
  connect(binding: MobileTransportBindingV1): Promise<MobileConnectionStateV1>;
  execute(action: DeviceActionRequestV1, binding: MobileTransportBindingV1): Promise<DeviceActionResultV1>;
  verify(
    action: DeviceActionRequestV1,
    receipt: DeviceActionResultV1,
    binding: MobileTransportBindingV1,
  ): Promise<DeviceVerificationResultV1>;
  disconnect?(binding: MobileTransportBindingV1): Promise<void>;
}

/** Adapter selection for BLE, LAN, USB, or a local bridge. */
export interface MobileDeviceTransportBridgeFactory {
  supports(binding: MobileTransportBindingV1): boolean;
  create(binding: MobileTransportBindingV1): MobileDeviceTransportBridge;
}
