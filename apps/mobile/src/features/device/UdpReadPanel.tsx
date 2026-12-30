import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Keyboard, Pressable, Text, TextInput, View } from "react-native";
import type { MobileUdpProtocolV1 } from "../../device/mobile-bacnet-coap-bridge";
import type { MobileDeviceExecutionStorage } from "../../device/mobile-device-execution";
import { nativeSecureEntropy } from "../../platform/secure-device-key/native-adapter";
import { useMobileTheme } from "../../theme/mobile-theme-provider";
import { createStyles } from "./device-read-styles";
import type { MobileNetworkTransport } from "./modbus-register-read";
import { readUdpResource, udpReading } from "./udp-read";

interface Props {
  protocol: MobileUdpProtocolV1;
  storage: MobileDeviceExecutionStorage;
  deviceOwner(): Promise<string>;
  busy: boolean;
  setBusy(value: boolean): void;
}

type Reading = NonNullable<ReturnType<typeof udpReading>>;

function confirmRead(endpoint: string, resource: string): Promise<boolean> {
  return new Promise(resolve => {
    Alert.alert("授权本机读取", [
      endpoint, resource, "将向此设备发送两次只读请求，用第二次响应核验。读数仅保存在本机。中断后不会自动重试。",
    ].join("\n"), [
      { text: "取消", style: "cancel", onPress: () => resolve(false) },
      { text: "确认读取", onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) });
  });
}

export function UdpReadPanel({ protocol, storage, deviceOwner, busy, setBusy }: Props) {
  const { theme } = useMobileTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const bacnet = protocol === "bacnet_ip";
  const [form, setForm] = useState({
    host: "", port: bacnet ? "47808" : "5683", objectType: "2", objectInstance: "1", propertyId: "85", path: "",
  });
  const [rows, setRows] = useState<Reading[]>([]);
  const [error, setError] = useState<string>();
  const [revision, setRevision] = useState(0);
  const [transport, setTransport] = useState<MobileNetworkTransport>("lan");
  const running = useRef(false);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    let current = true;
    void deviceOwner().then(owner => storage.list(owner)).then(records => {
      if (!current) return;
      setRows(records.map(record => udpReading(record, protocol)).filter((row): row is Reading => !!row)
        .sort((left, right) => right.at.localeCompare(left.at)));
    }).catch(() => { if (current) setError("无法加载本机读取记录。"); });
    return () => { current = false; };
  }, [protocol, storage, deviceOwner, revision]);

  async function read() {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(undefined);
    Keyboard.dismiss();
    try {
      const { createNativeMobileBacnetCoapBridgeFactory } = await import("../../device/mobile-bacnet-coap-native");
      const taskId = await nativeSecureEntropy.randomId("udp_read");
      await readUdpResource({ ...form, protocol }, taskId, await deviceOwner(), storage,
        targetDeviceId => createNativeMobileBacnetCoapBridgeFactory({ targetDeviceId }),
        async (endpoint, resource) => mounted.current && await confirmRead(endpoint, resource) && mounted.current,
        transport);
    } catch (cause) {
      if (mounted.current) setError(cause instanceof Error ? cause.message : "读取失败，请检查设备连接。");
    } finally {
      running.current = false;
      if (mounted.current) {
        setBusy(false);
        setRevision(value => value + 1);
      }
    }
  }

  function field(key: keyof typeof form, label: string, placeholder: string, half = false) {
    return <View style={half ? styles.half : styles.full}>
      <Text style={styles.label}>{label}</Text>
      <TextInput accessibilityLabel={label} value={form[key]} onChangeText={value => setForm(old => ({ ...old, [key]: value }))}
        editable={!busy} autoCapitalize="none" autoCorrect={false} returnKeyType="done" style={styles.input}
        keyboardType={key === "host" || key === "path" ? "default" : "number-pad"}
        placeholder={placeholder} placeholderTextColor={theme.text.muted} />
    </View>;
  }

  return <>
    <View style={styles.card}>
      <Text style={styles.heading}>{bacnet ? "读取对象属性" : "读取资源"}</Text>
      <Text style={styles.hint}>{bacnet
        ? `${transport === "lan" ? "通过局域网" : "通过 USB Ethernet"} 读取指定对象的单个属性。属性 85 表示当前值。`
        : `${transport === "lan" ? "通过局域网" : "通过 USB Ethernet"} 向指定路径发送 GET 请求。请使用无需凭据的公开资源。`}</Text>
      <View style={styles.protocols} accessibilityRole="radiogroup">
        {([["lan", "局域网"], ["usb_ethernet", "USB Ethernet"]] as const).map(([key, label]) => (
          <Pressable key={key} accessibilityRole="radio" accessibilityState={{ selected: transport === key, disabled: busy }}
            disabled={busy} style={[styles.tab, transport === key && styles.selectedTab]} onPress={() => setTransport(key)}>
            <Text style={[styles.label, { color: transport === key ? theme.text.strong : theme.text.muted }]}>{label}</Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.inputs}>
        {field("host", "设备主机", "IPv4 地址或主机名")}
        {field("port", "端口", "1–65535", bacnet)}
        {bacnet ? <>
          {field("objectType", "对象类型", "0–1023", true)}
          {field("objectInstance", "对象实例", "0–4194303", true)}
          {field("propertyId", "属性编号", "例如 85", true)}
        </> : field("path", "资源路径", "/sensors/temp")}
      </View>
      <Pressable accessibilityRole="button" disabled={busy} accessibilityState={{ disabled: busy }}
        onPress={() => void read()} style={({ pressed }) => [styles.read, (pressed || busy) && { opacity: 0.75 }]}>
        <Text style={styles.readText}>{busy ? "读取中…" : "授权并读取"}</Text>
      </Pressable>
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    </View>
    <Text style={styles.heading}>本机读取记录</Text>
    {rows.length === 0 ? <Text style={styles.hint}>暂无读取记录</Text> : rows.map(row => (
      <View key={row.taskId} style={styles.result} accessibilityLiveRegion="polite">
        <View style={styles.resultHeader}>
          <Text style={styles.target}>{row.endpoint}</Text>
          <Text style={[styles.label, { color: row.value !== undefined ? theme.status.success : theme.status.warning }]}>{row.status}</Text>
        </View>
        <Text style={styles.hint}>{row.resource}</Text>
        {row.value !== undefined ? <Text selectable style={row.value.length > 24 ? styles.label : styles.value}>{row.value}</Text> : null}
        {row.detail ? <Text style={styles.hint}>{row.detail}</Text> : null}
        <Text style={styles.hint}>{new Date(row.at).toLocaleString()}</Text>
      </View>
    ))}
  </>;
}
