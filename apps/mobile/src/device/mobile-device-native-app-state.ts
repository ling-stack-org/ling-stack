import { AppState, PermissionsAndroid, Platform } from "react-native";
import { installMobileDeviceAppLifecycle, MobileDeviceAppLifecycle } from "./mobile-device-app-state.ts";
import { AsyncStorageMobileDeviceExecutionStorage, MobileDeviceExecutionFacade } from "./mobile-device-execution.ts";

export function startMobileDeviceAppLifecycle(): () => void {
  const storage = new AsyncStorageMobileDeviceExecutionStorage();
  const lifecycle: MobileDeviceAppLifecycle = new MobileDeviceAppLifecycle({
    storage,
    journalFacade: ownerId => new MobileDeviceExecutionFacade({ ownerId, storage, lifecycle }),
    async checkOsPermission(binding) {
      if (Platform.OS === "android" && Number(Platform.Version) >= 31 && binding.transport === "ble_gatt") {
        return await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT) ? "granted" : "denied";
      }
      return "required";
    },
  });
  return installMobileDeviceAppLifecycle(lifecycle, AppState, error => console.error("Mobile device lifecycle update failed", error));
}
