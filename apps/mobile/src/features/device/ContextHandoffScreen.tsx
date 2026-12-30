import Ionicons from "@expo/vector-icons/Ionicons";
import type { DeviceContextRuntimeHandoffV1 } from "@ling-stack/contracts";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import type { MobileStackParamList } from "../../navigation/types";
import { useMobileRemote } from "../../remote/MobileRemoteProvider";
import { nativeSecureEntropy } from "../../platform/secure-device-key/native-adapter";
import { systemRemoteClock } from "@ling-stack/remote-client";
import { useMobileTheme } from "../../theme/mobile-theme-provider";

type Props = NativeStackScreenProps<MobileStackParamList, "ContextHandoff">;
const validityMs = 10 * 60 * 1000;

export function ContextHandoffScreen({ navigation }: Props) {
  const { binding, client, contextHandoff, remoteState } = useMobileRemote();
  const { theme } = useMobileTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const [planId, setPlanId] = useState("");
  const [downloaded, setDownloaded] = useState<DeviceContextRuntimeHandoffV1>();
  const [pending, setPending] = useState<DeviceContextRuntimeHandoffV1>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [result, setResult] = useState<string>();

  const refresh = useCallback(async () => {
    try {
      setPending(await contextHandoff.pending());
    } catch (cause) {
      setError(describeError(cause));
    }
  }, [contextHandoff]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function download() {
    if (!binding || !client || remoteState.connection !== "connected") {
      setError("需要连接已绑定的 PC 才能取得交接。");
      return;
    }
    const normalized = planId.trim();
    if (!normalized) {
      setError("请输入 PC 上已存在的计划 ID。");
      return;
    }
    setBusy(true); setError(undefined); setResult(undefined);
    try {
      const createdAt = systemRemoteClock.now();
      const handoff = await contextHandoff.export(normalized, {
        handoffId: await nativeSecureEntropy.randomId("context_handoff"),
        sourceRuntimeId: binding.gatewayId,
        targetRuntimeId: binding.deviceId,
        createdAt,
        expiresAt: new Date(Date.parse(createdAt) + validityMs).toISOString(),
      });
      setDownloaded(handoff);
      setResult("已取得脱敏交接。请确认后暂存，计划不会自动执行。");
    } catch (cause) {
      setError(describeError(cause));
    } finally {
      setBusy(false);
    }
  }

  function stage() {
    if (!downloaded) return;
    Alert.alert("暂存这份离线交接？", [
      "计划：" + downloaded.plan.planId,
      "目标：" + (downloaded.contextPack.targetDeviceIds.join("、") || "无"),
      "有效至：" + new Date(downloaded.expiresAt).toLocaleString(),
      "只会保存脱敏计划和证据引用，不会在手机上执行设备动作。",
    ].join("\n"), [
      { text: "返回", style: "cancel" },
      { text: "暂存到本机", onPress: () => {
        setBusy(true); setError(undefined);
        void contextHandoff.stage(downloaded).then(async () => {
          setDownloaded(undefined);
          setResult("已暂存。手机离线时可查看，重新连接后可手动回传 PC。");
          await refresh();
        }).catch(cause => setError(describeError(cause))).finally(() => setBusy(false));
      } },
    ]);
  }

  async function returnToPc() {
    if (!pending) return;
    if (remoteState.connection !== "connected") {
      setError("PC 当前离线，重新连接后才能回传。");
      return;
    }
    setBusy(true); setError(undefined); setResult(undefined);
    try {
      const plan = await contextHandoff.consume(undefined, pending.payloadDigest);
      setResult(plan ? "计划 " + plan.planId + " 已回传 PC，且本机交接已确认移除。" : "没有可回传的交接。");
      await refresh();
    } catch (cause) {
      setError(describeError(cause));
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  const shown = pending ?? downloaded;
  return (
    <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="返回" onPress={() => navigation.goBack()} style={styles.back}>
          <Ionicons color={theme.text.strong} name="chevron-back" size={24} />
        </Pressable>
        <Text accessibilityRole="header" style={styles.title}>离线计划交接</Text>
        <View style={styles.spacer} />
      </View>
      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.card}>
          <Text style={styles.heading}>从已绑定的 PC 取得计划</Text>
          <Text style={styles.hint}>输入 PC 上已持久化的计划 ID。取得内容经过脱敏和摘要校验，只读查看，不会自动执行。</Text>
          <TextInput accessibilityLabel="计划 ID" autoCapitalize="none" autoCorrect={false} editable={!busy} onChangeText={setPlanId} placeholder="例如 context-plan-001" placeholderTextColor={theme.text.muted} style={styles.input} value={planId} />
          <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy} onPress={() => void download()} style={styles.primary}>
            <Text style={styles.primaryText}>{busy ? "处理中…" : "取得脱敏交接"}</Text>
          </Pressable>
        </View>
        {shown ? <View style={styles.card}>
          <Text style={styles.heading}>当前交接</Text>
          <Text style={styles.detail}>计划：{shown.plan.planId}</Text>
          <Text style={styles.detail}>目标：{shown.contextPack.targetDeviceIds.join("、") || "无"}</Text>
          <Text style={styles.detail}>状态：{shown.plan.state} · 来源：{shown.sourceRuntimeId}</Text>
          <Text style={styles.detail}>有效至：{new Date(shown.expiresAt).toLocaleString()}</Text>
          <Text style={styles.detail}>摘要：{shown.payloadDigest}</Text>
          {pending ? <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy} onPress={() => void returnToPc()} style={styles.primary}><Text style={styles.primaryText}>回传 PC 并确认移除</Text></Pressable> : <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy} onPress={stage} style={styles.secondary}><Text style={styles.secondaryText}>确认并暂存到本机</Text></Pressable>}
        </View> : null}
        {result ? <Text accessibilityLiveRegion="polite" style={styles.success}>{result}</Text> : null}
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function describeError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/expired/u.test(message)) return "这份交接已过期，请从 PC 重新取得。";
  if (/changed|conflict|invalid_context_handoff/u.test(message)) return "交接摘要或绑定已变化，请从 PC 重新取得。";
  if (/unavailable|connected/u.test(message)) return "当前没有可用的已绑定 PC 连接。";
  return "离线计划交接失败，请稍后重试。";
}

function createStyles(theme: ReturnType<typeof useMobileTheme>["theme"]) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.background.app },
    header: { minHeight: 54, paddingHorizontal: 8, flexDirection: "row", alignItems: "center", borderBottomWidth: StyleSheet.hairlineWidth, borderColor: theme.border.hairline, backgroundColor: theme.background.panel },
    back: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
    title: { flex: 1, textAlign: "center", fontSize: 18, fontWeight: "600", color: theme.text.strong },
    spacer: { width: 44 },
    body: { padding: 16, paddingBottom: 40, gap: 12 },
    card: { padding: 18, borderRadius: 16, gap: 13, backgroundColor: theme.background.panel },
    heading: { fontSize: 19, fontWeight: "700", color: theme.text.strong },
    hint: { fontSize: 13, lineHeight: 19, color: theme.text.muted },
    input: { height: 44, borderRadius: 9, borderWidth: 1, borderColor: theme.border.default, color: theme.text.strong, paddingHorizontal: 12, fontSize: 16 },
    primary: { minHeight: 46, alignItems: "center", justifyContent: "center", borderRadius: 10, backgroundColor: theme.action.accent },
    primaryText: { fontSize: 16, fontWeight: "600", color: theme.action.foreground },
    secondary: { minHeight: 46, alignItems: "center", justifyContent: "center", borderRadius: 10, borderWidth: 1, borderColor: theme.border.default },
    secondaryText: { fontSize: 16, fontWeight: "600", color: theme.text.strong },
    detail: { fontSize: 13, lineHeight: 19, color: theme.text.default },
    success: { fontSize: 14, lineHeight: 20, color: theme.status.success },
    error: { fontSize: 14, lineHeight: 20, color: theme.status.danger },
  });
}
