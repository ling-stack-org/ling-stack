import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import type { MobileStackParamList } from "../../navigation/types";
import { useMobileRemote } from "../../remote/MobileRemoteProvider";
import { useMobileTheme } from "../../theme/mobile-theme-provider";
import { resolveMobileDeveloperSessionScope } from "./mobile-developer-session";

type Props = NativeStackScreenProps<MobileStackParamList, "DeveloperSession">;

/** Product entry point for a scoped standard or developer session. Execution remains PC-authorized. */
export function MobileDeveloperSessionScreen({ navigation }: Props) {
  const { theme } = useMobileTheme();
  const { binding, remoteState } = useMobileRemote();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const scope = useMemo(() => {
    try {
      return resolveMobileDeveloperSessionScope(binding, remoteState);
    } catch {
      return undefined;
    }
  }, [binding, remoteState]);
  const [mode, setMode] = useState<"standard" | "developer">("developer");
  const [targetId, setTargetId] = useState(scope?.targetDeviceId ?? "");
  const [configured, setConfigured] = useState(false);
  const [error, setError] = useState<string>();

  const configure = (): void => {
    if (!scope) {
      setError("当前配对作用域不可用，请先重新连接 PC。 ");
      return;
    }
    if (!targetId.trim()) {
      setError("请输入已授权的开发目标 ID。 ");
      return;
    }
    if (targetId.trim() !== scope.targetDeviceId) {
      setError("开发目标 ID 与当前配对授权不一致，请重新连接 PC。 ");
      return;
    }
    setError(undefined);
    setConfigured(true);
  };

  return (
    <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
      <View style={styles.header}>
        <Pressable accessibilityLabel="返回我的" accessibilityRole="button" onPress={() => navigation.goBack()} style={styles.back}>
          <Text style={styles.backLabel}>‹</Text>
        </Pressable>
        <Text accessibilityRole="header" style={styles.headerTitle}>开发设备会话</Text>
        <View style={styles.headerSpacer} />
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>从手机进入开发会话</Text>
        <Text style={styles.description}>手机只提供已配对的作用域和目标选择。安装、启动、测试与日志读取仍需 PC 端确认。</Text>
        <View style={styles.scopeCard}>
          <Text style={styles.scopeTitle}>当前安全作用域</Text>
          <ScopeRow label="所有者设备" value={scope?.ownerDeviceId ?? "不可用"} />
          <ScopeRow label="工作区" value={scope?.workspaceId ?? "不可用"} />
          <ScopeRow label="配对绑定" value={scope?.workspaceBindingId ?? "不可用"} />
          <ScopeRow label="Gateway" value={scope?.gatewayId ?? "不可用"} />
        </View>
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>会话类型</Text>
          <View style={styles.modeRow}>
            {(["standard", "developer"] as const).map(option => (
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ selected: mode === option }}
                key={option}
                onPress={() => setMode(option)}
                style={[styles.modeButton, mode === option && styles.modeButtonSelected]}
              >
                <Text style={[styles.modeLabel, mode === option && styles.modeLabelSelected]}>{option === "developer" ? "开发者" : "标准"}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.hint}>{mode === "developer" ? "允许构建、安装、测试和受限诊断。每个目标动作仍需要 PC 授权。" : "只显示标准部署入口，不自动执行目标动作。"}</Text>
        </View>
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>已授权开发目标</Text>
          <TextInput accessibilityLabel="开发目标 ID" autoCapitalize="none" onChangeText={setTargetId} placeholder="例如 android-avd-01" placeholderTextColor={theme.text.soft} style={styles.input} value={targetId} />
          <Text style={styles.hint}>目标 ID 必须与 PC 端当前授权、连接修订和配置修订一致。</Text>
        </View>
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        {configured ? <Text style={styles.ready}>已校验手机作用域。请在 PC 端确认目标授权后继续。</Text> : null}
        <Pressable accessibilityRole="button" onPress={configure} style={styles.primaryButton}>
          <Text style={styles.primaryLabel}>{configured ? "重新校验作用域" : "校验开发入口"}</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );

  function ScopeRow({ label, value }: { readonly label: string; readonly value: string }) {
    return <View style={styles.scopeRow}><Text style={styles.scopeLabel}>{label}</Text><Text numberOfLines={1} style={styles.scopeValue}>{value}</Text></View>;
  }
}

function createStyles(theme: ReturnType<typeof useMobileTheme>["theme"]) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.background.app },
    header: { minHeight: 66, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 12, backgroundColor: theme.background.panel, borderBottomWidth: 1, borderBottomColor: theme.border.hairline },
    back: { width: 44, height: 44, justifyContent: "center" },
    backLabel: { color: theme.text.strong, fontSize: 32, lineHeight: 36 },
    headerTitle: { color: theme.text.strong, fontSize: 17, fontWeight: "600" },
    headerSpacer: { width: 44 },
    content: { padding: 16, paddingBottom: 36 },
    title: { color: theme.text.strong, fontSize: 24, lineHeight: 30, fontWeight: "700" },
    description: { marginTop: 8, color: theme.text.muted, fontSize: 14, lineHeight: 21 },
    scopeCard: { marginTop: 18, padding: 16, borderRadius: 16, backgroundColor: theme.background.panel },
    scopeTitle: { color: theme.text.strong, fontSize: 15, fontWeight: "700", marginBottom: 8 },
    scopeRow: { minHeight: 30, flexDirection: "row", alignItems: "center", gap: 10 },
    scopeLabel: { width: 78, color: theme.text.muted, fontSize: 12 },
    scopeValue: { flex: 1, color: theme.text.default, fontSize: 12 },
    section: { marginTop: 16, padding: 16, borderRadius: 16, backgroundColor: theme.background.panel },
    sectionTitle: { color: theme.text.strong, fontSize: 15, fontWeight: "700", marginBottom: 10 },
    modeRow: { flexDirection: "row", gap: 10 },
    modeButton: { flex: 1, minHeight: 42, alignItems: "center", justifyContent: "center", borderRadius: 10, borderWidth: 1, borderColor: theme.border.default },
    modeButtonSelected: { borderColor: theme.action.accent, backgroundColor: theme.action.accent },
    modeLabel: { color: theme.text.default, fontSize: 14, fontWeight: "600" },
    modeLabelSelected: { color: theme.action.foreground },
    hint: { marginTop: 9, color: theme.text.muted, fontSize: 12, lineHeight: 18 },
    input: { minHeight: 46, borderWidth: 1, borderColor: theme.border.default, borderRadius: 10, paddingHorizontal: 12, color: theme.text.strong, fontSize: 14 },
    error: { marginTop: 14, color: theme.status.danger, fontSize: 13 },
    ready: { marginTop: 14, color: theme.status.success, fontSize: 13, lineHeight: 19 },
    primaryButton: { minHeight: 50, marginTop: 20, alignItems: "center", justifyContent: "center", borderRadius: 12, backgroundColor: theme.action.accent },
    primaryLabel: { color: theme.action.foreground, fontSize: 15, fontWeight: "700" },
  });
}
