import Ionicons from "@expo/vector-icons/Ionicons";
import type { DeviceTaskStatusV1, RemoteRegisterReadReviewV1 } from "@ling-stack/contracts";
import type { RemoteRegisterReadSummary } from "@ling-stack/remote-client";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import type { MobileStackParamList } from "../../navigation/types";
import { useMobileRemote } from "../../remote/MobileRemoteProvider";
import { useMobileTheme } from "../../theme/mobile-theme-provider";
import { registerReadView, type RegisterReadReviewSession } from "./register-read-view";

type Props = NativeStackScreenProps<MobileStackParamList, "RegisterReadReviews">;
const statuses: Record<DeviceTaskStatusV1, string> = {
  created: "已创建", target_resolved: "目标已确认", capabilities_loaded: "能力已加载", planning: "规划中",
  awaiting_approval: "等待审批", executing: "读取中", verifying: "核对读数", succeeded: "已完成",
  partial: "部分完成", failed: "失败", cancelled: "已撤销", unknown: "结果待核实",
};

function registerRange(row: RemoteRegisterReadSummary) {
  return row.quantity === 1 ? String(row.address) : `${row.address}–${row.address + row.quantity - 1}`;
}

function operation(row: RemoteRegisterReadSummary) {
  return row.functionCode === 3 ? "保持寄存器 FC03" : "输入寄存器 FC04";
}

function reviewDetails(row: RemoteRegisterReadReviewV1): string {
  return [
    `目标：${row.targetLabel}`,
    row.endpointLabel ? `端点：${row.endpointLabel}` : undefined,
    `动作：${operation(row)} · 地址 ${registerRange(row)}（${row.quantity} 个）· Unit ${row.unitId}`,
    `影响：${row.impact === "read_only" || row.impact === undefined ? "只读，不修改设备" : row.impact}`,
    `核验：${row.verification ?? "核对响应功能码、Unit 和寄存器数量"}`,
    `恢复：${row.recovery ?? "结果不明确时保留为待核实，不自动重试"}`,
    row.shareReading ? "读数将与此手机共享。" : "读数仅保存在 PC。",
  ].filter((item): item is string => item !== undefined).join("\n");
}

export function RegisterReadReviewsScreen({ navigation }: Props) {
  const { client, remoteState } = useMobileRemote();
  const { theme } = useMobileTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const [review, setReview] = useState<RegisterReadReviewSession>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const generation = useRef(0);
  const inFlight = useRef(false);
  const sessionId = client?.registerReadReviewSessionId;
  const ready = sessionId !== undefined;
  const { current, history } = registerReadView(remoteState, sessionId, review);

  const refresh = useCallback(async () => {
    if (!client || !sessionId || inFlight.current) return;
    const active = generation.current;
    inFlight.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const reads = await client.listRegisterReadReviews();
      if (generation.current === active) setReview({ sessionId, rows: reads });
    } catch {
      if (generation.current === active) {
        setReview(undefined);
        setError("读取审批列表失败，请刷新以查看 PC 上的任务。");
      }
    } finally {
      if (generation.current === active) { inFlight.current = false; setBusy(false); }
    }
  }, [client, sessionId]);

  useEffect(() => {
    generation.current++;
    inFlight.current = false;
    setBusy(false);
    setReview(undefined);
    setError(undefined);
    void refresh();
    return () => { generation.current++; };
  }, [refresh, remoteState.workspaceBindingId]);

  useEffect(() => {
    if (!review || review.sessionId !== sessionId) return;
    const nextExpiry = Math.min(...review.rows.filter(row => row.approval).map(row => Date.parse(row.expiresAt)));
    const delay = nextExpiry - Date.now();
    if (!Number.isFinite(delay) || delay <= 0) return;
    const timer = setTimeout(() => void refresh(), delay + 50);
    return () => clearTimeout(timer);
  }, [review, sessionId, refresh]);

  const change = async (row: RemoteRegisterReadReviewV1, approve: boolean, active: number) => {
    if (!client || !sessionId || generation.current !== active || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(undefined);
    try {
      if (approve) await client.approveRegisterRead(row);
      else await client.revokeRegisterRead(row);
      const reads = await client.listRegisterReadReviews();
      if (generation.current === active) setReview({ sessionId, rows: reads });
    } catch {
      if (generation.current === active) {
        setReview(undefined);
        setError("尚未确认 PC 上的处理结果，请刷新后核对。");
      }
    } finally {
      if (generation.current === active) { inFlight.current = false; setBusy(false); }
    }
  };

  const confirm = (row: RemoteRegisterReadReviewV1, approve: boolean) => {
    const active = generation.current;
    Alert.alert(approve ? "批准本次读取？" : "撤销本次读取？",
      reviewDetails(row),
      [{ text: "返回", style: "cancel" }, { text: approve ? "批准读取" : "撤销读取",
        style: approve ? "default" : "destructive", onPress: () => void change(row, approve, active) }]);
  };

  return (
    <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="返回" onPress={() => navigation.goBack()} style={styles.control}>
          <Ionicons color={theme.text.strong} name="chevron-back" size={24} />
        </Pressable>
        <Text accessibilityRole="header" style={styles.title}>PC 设备读取审批</Text>
        <Pressable accessibilityRole="button" disabled={!ready || busy} onPress={() => void refresh()} style={styles.control}>
          <Text style={!ready || busy ? styles.hint : styles.action}>刷新</Text>
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.body}>
        {!ready && !history ? <Text style={styles.hint}>{remoteState.connection === "connected" ? "当前 PC 或配对权限未启用设备读取审批。" : "连接已配对的 PC 后可查看读取请求。"}</Text> : null}
        {current?.length === 0 && !busy && !error ? <Text style={styles.hint}>PC 上没有需要此手机查看的读取任务。</Text> : null}
        {busy ? <Text accessibilityLiveRegion="polite" style={styles.hint}>正在与 PC 同步…</Text> : null}
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        {history ? <>
          <Text accessibilityLiveRegion="polite" style={styles.hint}>
            {ready ? "尚未取得最新状态" : "PC 已断开连接"}，以下为上次同步的记录。同步后可审批或撤销。
          </Text>
          <Text style={styles.hint}>上次同步　{new Date(history.syncedAt).toLocaleString()}</Text>
          {history.rows.map(row => (
            <View key={row.taskId} style={styles.card}>
              <Text style={styles.heading}>{row.targetLabel}</Text>
              <Text style={styles.hint}>上次状态　{statuses[row.status]}</Text>
              <Text style={styles.detail}>Unit {row.unitId} · {operation(row)}{ '\n' }地址 {registerRange(row)} · 数量 {row.quantity}</Text>
            </View>
          ))}
        </> : null}
        {current?.map(row => {
          const pending = row.status === "awaiting_approval";
          const expired = Date.parse(row.expiresAt) <= Date.now();
          const canRevoke = remoteState.policy?.capabilities.includes("device.revoke")
            && (pending || row.status === "executing" || row.status === "verifying");
          return (
            <View key={row.taskId} style={styles.card}>
              <Text style={styles.heading}>{row.targetLabel}</Text>
              <Text style={styles.hint}>{pending && !row.approval && !expired ? "等待 PC 更新" : statuses[row.status]}{pending && expired ? " · 审批已过期" : ""}</Text>
              {row.endpointLabel ? <Text style={styles.detail}>端点　{row.endpointLabel}</Text> : null}
              <Text style={styles.detail}>Unit {row.unitId} · {operation(row)}{ '\n' }地址 {registerRange(row)} · 数量 {row.quantity}</Text>
              <Text style={styles.hint}>影响　{row.impact === "read_only" || row.impact === undefined ? "只读，不修改设备" : row.impact}</Text>
              <Text style={styles.hint}>核验　{row.verification ?? "核对响应功能码、Unit 和寄存器数量"}</Text>
              <Text style={styles.hint}>恢复　{row.recovery ?? "结果不明确时保留为待核实，不自动重试"}</Text>
              <Text style={styles.hint}>{row.shareReading ? "允许手机查看读数" : "读数仅保存在 PC"}</Text>
              {pending ? <Text style={styles.hint}>审批有效至 {new Date(row.expiresAt).toLocaleTimeString()}</Text> : null}
              {row.shareReading && row.values ? <Text selectable style={styles.detail}>读数　{row.values.join("、")}</Text> : null}
              {row.approval || canRevoke ? <View style={styles.actions}>
                {row.approval && pending && !expired ? <Pressable accessibilityRole="button" disabled={busy} onPress={() => confirm(row, true)} style={styles.button}>
                  <Text style={styles.primary}>批准</Text>
                </Pressable> : null}
                {canRevoke ? <Pressable accessibilityRole="button" disabled={busy} onPress={() => confirm(row, false)} style={styles.control}>
                  <Text style={styles.action}>撤销</Text>
                </Pressable> : null}
              </View> : null}
            </View>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

function createStyles(theme: ReturnType<typeof useMobileTheme>["theme"]) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.background.app },
    header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 58,
      paddingHorizontal: 12, backgroundColor: theme.background.panel, borderBottomWidth: 1, borderColor: theme.border.hairline },
    title: { fontSize: 18, fontWeight: "600", color: theme.text.strong },
    body: { padding: 16, gap: 12 }, card: { borderRadius: 14, padding: 16, gap: 8, backgroundColor: theme.background.panel },
    heading: { color: theme.text.strong, fontWeight: "600", fontSize: 18 }, hint: { color: theme.text.muted, fontSize: 14 },
    detail: { color: theme.text.default, fontSize: 16, lineHeight: 24 }, error: { color: theme.status.danger },
    actions: { flexDirection: "row", gap: 12 }, control: { minHeight: 44, minWidth: 44, alignItems: "center", justifyContent: "center" },
    button: { paddingHorizontal: 20, minHeight: 44, borderRadius: 10, backgroundColor: theme.action.accent, justifyContent: "center" },
    action: { color: theme.action.accent, fontWeight: "600" }, primary: { color: theme.action.foreground, fontWeight: "600" },
  });
}
