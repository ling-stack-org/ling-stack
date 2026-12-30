import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = async (path: string) => await readFile(new URL(path, import.meta.url), "utf8");

test("unpaired launch is gated by secure QR pairing and PC confirmation", async () => {
  const [app, gate, provider] = await Promise.all([
    source("../App.tsx"),
    source("../src/features/pairing/PairingGate.tsx"),
    source("../src/remote/MobileRemoteProvider.tsx"),
  ]);
  assert.match(app, /phase === "paired"/u);
  assert.match(gate, /扫描 PC 配对码/u);
  assert.match(gate, /awaiting_pc/u);
  assert.match(provider, /RemotePairingClient/u);
  assert.match(provider, /nativeSecureDeviceKeyAdapter/u);
  assert.match(provider, /-34018/u);
});

test("paired Mobile V1 exposes one index and one shared semantic detail for all three kinds", async () => {
  const [manifest, navigator, index, detail, domain, adapter, body] = await Promise.all([
    source("../package.json"),
    source("../src/navigation/MobileConversationNavigator.tsx"),
    source("../src/features/conversations/screens/ConversationIndexScreen.tsx"),
    source("../src/features/conversations/screens/ConversationDetailScreen.tsx"),
    source("../src/features/conversations/domain/conversation-view-model.ts"),
    source("../src/features/conversations/domain/MobileConversationAdapter.ts"),
    source("../src/features/conversations/components/NativeMessageBody.tsx"),
  ]);
  assert.match(navigator, /ConversationIndexScreen/u);
  assert.match(navigator, /ConversationDetailScreen/u);
  assert.match(index, /ConversationKindFilter/u);
  assert.match(detail, /PlainTextComposer/u);
  assert.match(detail, /adaptRemoteConversationMessages/u);
  assert.match(domain, /teammate_direct/u);
  assert.match(manifest, /@ling-stack\/conversation-ui-core/u);
  assert.match(adapter, /parseMessageBody/u);
  assert.match(body, /MessageBodyBlock/u);
  assert.doesNotMatch(`${adapter}\n${body}`, /apps\/web|conversation-ui-react|\.css/iu);
  assert.doesNotMatch(`${index}\n${detail}`, /attachment|workflow|approval|terminal|Computer Use/iu);
});

test("Mobile themes are typed app-local UI 2.0 tokens and never import Web CSS", async () => {
  const theme = await source("../src/theme/mobile-theme.ts");
  assert.match(theme, /#f6f7f8/u);
  assert.match(theme, /#111315/u);
  assert.match(theme, /Ling Light|lingLightMobileTheme/u);
  assert.doesNotMatch(theme, /apps\/web|\.css|conversation-ui-react/u);
});

test("profile surface remains narrow and unpair calls the ordered remote client cleanup", async () => {
  const [profile, provider, client, storage, cleanup] = await Promise.all([
    source("../src/features/profile/MyScreen.tsx"),
    source("../src/remote/MobileRemoteProvider.tsx"),
    source("../../../packages/remote-client/src/client.ts"),
    source("../src/platform/remote-storage.ts"),
    source("../src/platform/conversation-draft-cleanup.ts"),
  ]);
  assert.match(profile, />编辑</u);
  assert.match(profile, /跟随系统/u);
  assert.match(profile, /已绑定的 PC/u);
  assert.match(profile, /Ling Light/u);
  assert.match(profile, /取消绑定/u);
  assert.match(provider, /client\.unpair\(\)/u);
  assert.match(client, /security\.unpair/u);
  assert.match(client, /cacheStore\.remove/u);
  assert.match(client, /keys\.delete/u);
  assert.match(provider, /removeConversationDrafts\(workspaceBindingId\)/u);
  assert.match(provider, /nextState\.connection === "revoked"/u);
  assert.match(provider, /finishRemoteRevocation\(nextBinding\.gatewayIdentityFingerprint, observedWorkspaceBindingId\)/u);
  assert.match(provider, /setPhase\("welcome"\)/u);
  assert.match(storage, /removeConversationDraftsFromStorage\(AsyncStorage, workspaceBindingId\)/u);
  assert.match(cleanup, /storage\.getAllKeys\(\)/u);
  assert.match(cleanup, /key\.startsWith\(prefix\)/u);
  assert.match(cleanup, /storage\.multiRemove\(keys\)/u);
});

test("Mobile developer entry is visible only through the paired owner/workspace scope", async () => {
  const [navigator, profile, screen, scope] = await Promise.all([
    source("../src/navigation/MobileConversationNavigator.tsx"),
    source("../src/features/profile/MyScreen.tsx"),
    source("../src/features/developer/MobileDeveloperSessionScreen.tsx"),
    source("../src/features/developer/mobile-developer-session.ts"),
  ]);
  assert.match(navigator, /DeveloperSession/u);
  assert.match(profile, /开发设备会话/u);
  assert.match(screen, /resolveMobileDeveloperSessionScope/u);
  assert.match(screen, /安装、启动、测试与日志读取仍需 PC 端确认/u);
  assert.match(screen, /targetId\.trim\(\) !== scope\.targetDeviceId/u);
  assert.match(scope, /binding.status !== "active"/u);
  assert.match(scope, /binding.workspaceBindingId !== workspaceBindingId/u);
  assert.doesNotMatch(screen, /ownerId.*TextInput|workspaceId.*TextInput/u);
});

test("paired Mobile exposes the BLE GATT scan, discovery, read and confirmed write entry", async () => {
  const [navigator, profile, screen, nativeAdapter] = await Promise.all([
    source("../src/navigation/MobileConversationNavigator.tsx"),
    source("../src/features/profile/MyScreen.tsx"),
    source("../src/features/device/BleGattScreen.tsx"),
    source("../src/device/mobile-ble-gatt-native-adapter.ts"),
  ]);
  assert.match(navigator, /BleGattScreen/u);
  assert.match(profile, /BLE GATT 设备/u);
  assert.match(screen, /请求权限并扫描/u);
  assert.match(screen, /连接并发现服务/u);
  assert.match(screen, /授权并读取特征值/u);
  assert.match(screen, /查看写入确认/u);
  assert.match(screen, /writeWithResponse/u);
  assert.match(nativeAdapter, /discoverPeripheral/u);
  assert.match(nativeAdapter, /finally/u);
});


test("paired Mobile exposes the owner-scoped MQTT command entry", async () => {
  const [navigator, profile, screen, entry] = await Promise.all([
    source("../src/navigation/MobileConversationNavigator.tsx"),
    source("../src/features/profile/MyScreen.tsx"),
    source("../src/features/device/MqttCommandScreen.tsx"),
    source("../src/features/device/mqtt-command.ts"),
  ]);
  assert.match(navigator, /MqttCommandScreen/u);
  assert.match(profile, /MQTT 设备命令/u);
  assert.match(screen, /查看发布确认/u);
  assert.match(screen, /USB Ethernet/u);
  assert.match(screen, /仅支持允许匿名访问/u);
  assert.match(entry, /requiresTargetAuthorization: true/u);
  assert.match(entry, /networkScoped: true/u);
  assert.doesNotMatch(screen, /password|username|bearerCredential/u);
});

test("paired Mobile exposes an explicit offline context handoff entry", async () => {
  const [navigator, profile, screen] = await Promise.all([
    source("../src/navigation/MobileConversationNavigator.tsx"),
    source("../src/features/profile/MyScreen.tsx"),
    source("../src/features/device/ContextHandoffScreen.tsx"),
  ]);
  assert.match(navigator, /ContextHandoffScreen/u);
  assert.match(profile, /离线计划交接/u);
  assert.match(screen, /取得脱敏交接/u);
  assert.match(screen, /确认并暂存到本机/u);
  assert.match(screen, /回传 PC 并确认移除/u);
  assert.match(screen, /不会自动执行/u);
});
