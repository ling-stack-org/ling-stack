import Ionicons from "@expo/vector-icons/Ionicons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useMemo, useState } from "react";
import { Alert, Keyboard, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { AsyncStorageMobileDeviceExecutionStorage } from "../../device/mobile-device-execution";
import { createNativeMobileMqttCommandBridgeFactory } from "../../device/mobile-mqtt-command-native";
import { nativeSecureEntropy } from "../../platform/secure-device-key/native-adapter";
import type { MobileStackParamList } from "../../navigation/types";
import { useMobileTheme } from "../../theme/mobile-theme-provider";
import { createStyles } from "./device-read-styles";
import { executeMqttCommand, parseMqttJsonValue, type MqttCommandConfirmation, type MqttCommandTarget } from "./mqtt-command";

type Props = NativeStackScreenProps<MobileStackParamList, "MqttCommand">;
const ownerKey = "ling.mobile.device-owner.v1";
let owner: Promise<string> | undefined;
function deviceOwner(): Promise<string> {
  return owner ??= AsyncStorage.getItem(ownerKey).then(async stored => {
    if (stored) return stored;
    const id = await nativeSecureEntropy.randomId("mobile");
    await AsyncStorage.setItem(ownerKey, id);
    return id;
  }).catch(error => { owner = undefined; throw error; });
}
const storage = new AsyncStorageMobileDeviceExecutionStorage();
const describeError = (error: unknown) => error instanceof Error ? error.message : String(error);

export function MqttCommandScreen({ navigation }: Props) {
  const { theme } = useMobileTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const [transport, setTransport] = useState<MqttCommandTarget["transport"]>("lan");
  const [host, setHost] = useState("");
  const [port, setPort] = useState("1883");
  const [capabilityId, setCapabilityId] = useState("mqtt.setpoint.write");
  const [commandTopic, setCommandTopic] = useState("");
  const [stateTopic, setStateTopic] = useState("");
  const [commandPath, setCommandPath] = useState("value");
  const [statePath, setStatePath] = useState("value");
  const [tlsCertificateSha256, setTlsCertificateSha256] = useState("");
  const [value, setValue] = useState("23");
  const [freshnessTtlMs, setFreshnessTtlMs] = useState("10000");
  const [timeoutMs, setTimeoutMs] = useState("5000");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [result, setResult] = useState<string>();

  function target(): MqttCommandTarget {
    return {
      transport, host, port: Number(port), capabilityId, commandTopic, stateTopic,
      commandValuePath: commandPath, stateValuePath: statePath,
      freshnessTtlMs: Number(freshnessTtlMs), timeoutMs: Number(timeoutMs),
      ...(tlsCertificateSha256.trim() ? { tlsCertificateSha256: tlsCertificateSha256.trim() } : {}),
    };
  }

  function confirmWrite(input: MqttCommandConfirmation): Promise<boolean> {
    return new Promise(resolve => {
      Alert.alert("确认发布 MQTT 命令？", [
        `Broker：${input.target.host}:${input.target.port}`,
        `命令 topic：${input.target.commandTopic}`,
        `状态 topic：${input.target.stateTopic}`,
        `JSON 路径：${input.target.commandValuePath}`,
        `写入值：${JSON.stringify(input.value)}`,
        input.target.tlsCertificateSha256 ? `TLS 证书指纹：${input.target.tlsCertificateSha256}` : "当前连接未加密。",
        "本次匿名发布可能改变设备状态，请确认目标和写入值。",
        `动作：${input.action.actionId}`,
      ].join("\n"), [
        { text: "返回", style: "cancel", onPress: () => resolve(false) },
        { text: "确认发布", style: "destructive", onPress: () => resolve(true) },
      ]);
    });
  }

  async function publish() {
    if (busy) return;
    setBusy(true); setError(undefined); setResult(undefined); Keyboard.dismiss();
    try {
      const ownerId = await deviceOwner();
      const taskId = await nativeSecureEntropy.randomId("mqtt_command");
      const parsed = parseMqttJsonValue(value.trim());
      const record = await executeMqttCommand(target(), parsed, taskId, ownerId, storage,
        (targetDeviceId, currentOwnerId, now) => createNativeMobileMqttCommandBridgeFactory({ targetDeviceId, ownerId: currentOwnerId, clientId: `ling-mobile-${currentOwnerId}`, now }),
        confirmWrite);
      setResult(`MQTT 任务 ${record.taskStatus}，已保存在本机记录。`);
    } catch (cause) { setError(describeError(cause)); }
    finally { setBusy(false); }
  }

  function field(label: string, value: string, setValue: (value: string) => void, placeholder: string, keyboardType: "default" | "number-pad" = "default") {
    return <View style={styles.full}><Text style={styles.label}>{label}</Text><TextInput accessibilityLabel={label} autoCapitalize="none" autoCorrect={false} editable={!busy} keyboardType={keyboardType} placeholder={placeholder} placeholderTextColor={theme.text.muted} style={styles.input} value={value} onChangeText={setValue} /></View>;
  }

  return <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
    <View style={styles.header}><Pressable accessibilityRole="button" accessibilityLabel="返回" onPress={() => navigation.goBack()} style={styles.back}><Ionicons name="chevron-back" size={24} color={theme.text.strong} /></Pressable><Text accessibilityRole="header" style={styles.title}>MQTT 设备命令</Text></View>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
      <View style={styles.card}>
        <Text style={styles.heading}>目标和传输</Text>
        <Text style={styles.hint}>此页面仅支持允许匿名访问的 MQTT 服务器。填写服务器证书的 SHA-256 指纹可启用 TLS 并校验证书。留空将使用明文连接。</Text>
        <View style={styles.protocols} accessibilityRole="radiogroup">{([ ["lan", "局域网"], ["usb_ethernet", "USB Ethernet"] ] as const).map(([key, label]) => <Pressable key={key} accessibilityRole="radio" accessibilityState={{ selected: transport === key, disabled: busy }} disabled={busy} style={[styles.tab, transport === key && styles.selectedTab]} onPress={() => setTransport(key)}><Text style={[styles.label, { color: transport === key ? theme.text.strong : theme.text.muted }]}>{label}</Text></Pressable>)}</View>
        <View style={styles.inputs}>{field("Broker 主机", host, setHost, "IPv4 地址或主机名")}{field("端口", port, setPort, "1883", "number-pad")}{field("能力 ID", capabilityId, setCapabilityId, "mqtt.setpoint.write")}{field("TLS 证书 SHA-256（可选）", tlsCertificateSha256, setTlsCertificateSha256, "64 位小写十六进制")}</View>
      </View>
      <View style={styles.card}>
        <Text style={styles.heading}>命令和状态映射</Text>
        <View style={styles.inputs}>{field("命令 topic", commandTopic, setCommandTopic, "hvac/1/set")}{field("状态 topic", stateTopic, setStateTopic, "hvac/1/state")}{field("命令 JSON 路径", commandPath, setCommandPath, "setpoint")}{field("状态 JSON 路径", statePath, setStatePath, "setpoint")}{field("新鲜度毫秒", freshnessTtlMs, setFreshnessTtlMs, "10000", "number-pad")}{field("超时毫秒", timeoutMs, setTimeoutMs, "5000", "number-pad")}{field("写入 JSON 值", value, setValue, "23 或 true 或 {\"level\":1}")}</View>
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy} onPress={() => void publish()} style={styles.write}><Text style={styles.writeText}>{busy ? "处理中…" : "查看发布确认"}</Text></Pressable>
        {result ? <Text accessibilityLiveRegion="polite" style={styles.hint}>{result}</Text> : null}{error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      </View>
    </ScrollView>
  </SafeAreaView>;
}
