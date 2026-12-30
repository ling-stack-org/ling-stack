import { NavigationContainer, DarkTheme, DefaultTheme } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";

import { ConversationDetailScreen } from "../features/conversations/screens/ConversationDetailScreen";
import { ConversationIndexScreen } from "../features/conversations/screens/ConversationIndexScreen";
import { RegisterReadReviewsScreen } from "../features/device/RegisterReadReviewsScreen";
import { ModbusRegisterScreen } from "../features/device/ModbusRegisterScreen";
import { BleGattScreen } from "../features/device/BleGattScreen";
import { MqttCommandScreen } from "../features/device/MqttCommandScreen";
import { PairingGate } from "../features/pairing/PairingGate";
import { MyScreen } from "../features/profile/MyScreen";
import { MobileDeveloperSessionScreen } from "../features/developer/MobileDeveloperSessionScreen";
import { ContextHandoffScreen } from "../features/device/ContextHandoffScreen";
import { useMobileTheme } from "../theme/mobile-theme-provider";
import type { MobileStackParamList } from "./types";

const Stack = createNativeStackNavigator<MobileStackParamList>();

export function MobileConversationNavigator({ paired }: { readonly paired: boolean }) {
  const { theme } = useMobileTheme();
  const navigationTheme = {
    ...(theme.mode === "dark" ? DarkTheme : DefaultTheme),
    colors: {
      ...(theme.mode === "dark" ? DarkTheme.colors : DefaultTheme.colors),
      background: theme.background.app,
      card: theme.background.panel,
      text: theme.text.default,
      border: theme.border.default,
      primary: theme.action.accent,
      notification: theme.status.info,
    },
  };
  return (
    <NavigationContainer theme={navigationTheme}>
      <Stack.Navigator screenOptions={{ headerShown: false, animation: "slide_from_right" }}>
        {paired ? (
          <Stack.Group>
            <Stack.Screen component={ConversationIndexScreen} name="Conversations" />
            <Stack.Screen component={ConversationDetailScreen} name="ConversationDetail" />
            <Stack.Screen component={MyScreen} name="My" />
            <Stack.Screen component={MobileDeveloperSessionScreen} name="DeveloperSession" />
            <Stack.Screen component={RegisterReadReviewsScreen} name="RegisterReadReviews" />
            <Stack.Screen component={ContextHandoffScreen} name="ContextHandoff" />
          </Stack.Group>
        ) : <Stack.Screen component={PairingGate} name="Pairing" />}
        <Stack.Group navigationKey={paired ? "paired" : "standalone"}>
          <Stack.Screen component={ModbusRegisterScreen} name="ModbusRegister" />
          <Stack.Screen component={BleGattScreen} name="BleGatt" />
          <Stack.Screen component={MqttCommandScreen} name="MqttCommand" />
        </Stack.Group>
      </Stack.Navigator>
    </NavigationContainer>
  );
}
