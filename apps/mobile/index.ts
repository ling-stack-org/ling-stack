import { registerRootComponent } from "expo";

import App from "./App";
import { startMobileDeviceAppLifecycle } from "./src/device/mobile-device-native-app-state";

startMobileDeviceAppLifecycle();
registerRootComponent(App);
