import Ionicons from "@expo/vector-icons/Ionicons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Keyboard, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { AsyncStorageMobileDeviceExecutionStorage } from "../../device/mobile-device-execution";
import { useMobileRemote } from "../../remote/MobileRemoteProvider";
import type { MobileDeviceEventSyncHandle } from "../../remote/mobile-device-event-sync";
import type { MobileStackParamList } from "../../navigation/types";
import { nativeSecureEntropy } from "../../platform/secure-device-key/native-adapter";
import { useMobileTheme } from "../../theme/mobile-theme-provider";
import { UdpReadPanel } from "./UdpReadPanel";
import { createStyles } from "./device-read-styles";
import { readHoldingRegister, registerReading, registerTarget, registerValue, writeSingleRegister, type MobileNetworkTransport, type RegisterForm } from "./modbus-register-read";

type Props = NativeStackScreenProps<MobileStackParamList, "ModbusRegister">;
type Reading = NonNullable<ReturnType<typeof registerReading>>;
const storage = new AsyncStorageMobileDeviceExecutionStorage();
const ownerKey = "ling.mobile.device-owner.v1";
let owner: Promise<string> | undefined;

function deviceOwner(): Promise<string> {
  return owner ??= AsyncStorage.getItem(ownerKey).then(async stored => {
    if (stored) return stored;
    const id = await nativeSecureEntropy.randomId("mobile");
    await AsyncStorage.setItem(ownerKey, id);
    return id;
  }).catch((error: unknown) => {
    owner = undefined;
    throw error;
  });
}

async function readHistory() {
  const records = await storage.list(await deviceOwner());
  return records.map(registerReading).filter((reading): reading is Reading => reading !== undefined)
    .sort((left, right) => right.at.localeCompare(left.at));
}

const protocols = [["modbus_tcp", "Modbus TCP"], ["bacnet_ip", "BACnet/IP"], ["coap", "CoAP"]] as const;
const fields = [
  ["host", "设备主机", "IPv4 地址或主机名"],
  ["port", "端口", "1–65535"],
  ["unitId", "Unit ID", "0–255"],
  ["address", "寄存器地址", "0–65535"],
] as const;

const describeError = (error: unknown) => error instanceof Error ? error.message : String(error);

export function ModbusRegisterScreen({ navigation }: Props) {
  const { theme } = useMobileTheme();
  const { binding, ownerReceipts, client, remoteState, startDeviceEventSync } = useMobileRemote();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const [protocol, setProtocol] = useState<typeof protocols[number][0]>("modbus_tcp");
  const [transport, setTransport] = useState<MobileNetworkTransport>("lan");
  const [form, setForm] = useState<RegisterForm>({ host: "", port: "502", unitId: "1", address: "0" });
  const [writeValue, setWriteValue] = useState("0");
  const [history, setHistory] = useState<Reading[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const running = useRef(false);
  const eventSyncs = useRef(new Map<string, MobileDeviceEventSyncHandle>());
  const historyRevision = useRef(0);
  const mounted = useRef(false);
  const [, setEventSyncRevision] = useState(0);

  useEffect(() => {
    mounted.current = true;
    const revision = ++historyRevision.current;
    void readHistory().then(rows => {
      if (mounted.current && revision === historyRevision.current) setHistory(rows);
    }).catch((cause: unknown) => {
      if (mounted.current && revision === historyRevision.current) setError(describeError(cause));
    });
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => () => {
    for (const handle of eventSyncs.current.values()) handle.stop();
    eventSyncs.current.clear();
  }, []);

  async function read() {
    if (running.current) return;
    running.current = true;
    historyRevision.current++;
    setBusy(true);
    setError(undefined);
    Keyboard.dismiss();
    try {
      const target = registerTarget(form);
      const { createNativeMobileModbusTcpBridgeFactory } = await import("../../device/mobile-modbus-tcp-native");
      const taskId = await nativeSecureEntropy.randomId("modbus_read");
      await readHoldingRegister(target, taskId, await deviceOwner(), storage, targetDeviceId =>
        createNativeMobileModbusTcpBridgeFactory({ targetDeviceId }), transport);
    } catch (cause) {
      if (mounted.current) setError(describeError(cause));
    } finally {
      try {
        const rows = await readHistory();
        if (mounted.current) setHistory(rows);
      } catch (cause) {
        if (mounted.current) setError(describeError(cause));
      } finally {
        running.current = false;
        if (mounted.current) setBusy(false);
      }
    }
  }

  function confirmWrite(target: ReturnType<typeof registerTarget>, value: number, action: import("@ling-stack/contracts").DeviceActionRequestV1): Promise<boolean> {
    return new Promise(resolve => {
      Alert.alert("确认写入设备？", [
        `目标：${target.host}:${target.port}`,
        `动作：Modbus FC06 · Unit ${target.unitId} · 地址 ${target.address}`,
        `写入值：${value}`,
        "影响：修改设备寄存器，可能改变设备运行状态。请先确认寄存器用途和恢复方法。",
        "核验：写入响应后使用 FC03 读取同一地址并比较值。",
        "恢复：结果不明确时保留为待核实，不自动重试。",
      ].join("\n"), [
        { text: "返回", style: "cancel", onPress: () => resolve(false) },
        { text: "确认写入", style: "destructive", onPress: () => resolve(true) },
      ]);
    });
  }

  async function write() {
    if (running.current) return;
    running.current = true;
    historyRevision.current++;
    setBusy(true);
    setError(undefined);
    Keyboard.dismiss();
    try {
      const target = registerTarget(form);
      const value = registerValue(writeValue);
      const { createNativeMobileModbusTcpBridgeFactory } = await import("../../device/mobile-modbus-tcp-native");
      const taskId = await nativeSecureEntropy.randomId("modbus_write");
      await writeSingleRegister(target, value, taskId, await deviceOwner(), storage, targetDeviceId =>
        createNativeMobileModbusTcpBridgeFactory({ targetDeviceId }), input => confirmWrite(target, value, input.action), transport);
    } catch (cause) {
      if (mounted.current) setError(describeError(cause));
    } finally {
      try {
        const rows = await readHistory();
        if (mounted.current) setHistory(rows);
      } catch (cause) {
        if (mounted.current) setError(describeError(cause));
      } finally {
        running.current = false;
        if (mounted.current) setBusy(false);
      }
    }
  }

  function shareReceipt(item: Reading) {
    const scope = ownerReceipts.scope;
    if (!scope || !binding) return;
    Alert.alert("分享本次设备回执", [
      `接收 PC：${binding.gatewayOrigin}`, `PC 指纹：${binding.gatewayIdentityFingerprint}`,
      `所选设备：${item.host}:${item.port} · Unit ${item.unitId}${item.reading ? ` · 寄存器 ${item.reading.address}` : ""}`,
      "分享任务状态、执行标识、日志版本及验证引用。PC 需批准这次协作。",
    ].join("\n"), [{ text: "取消", style: "cancel" }, { text: "确认分享", onPress: () => {
      void ownerReceipts.share(item.ownerId, item.taskId, item.journalRevision, scope).catch((cause: unknown) => setError(describeError(cause)));
    } }]);
  }

  function receiptActions(item: Reading) {
    if (!item.shareable || !binding || !ownerReceipts.scope) return null;
    const row = ownerReceipts.rows.find(candidate => candidate.task.taskId === item.taskId
      && candidate.task.mobileJournalRevision === item.journalRevision);
    const labels = { recorded: "PC 已记录此版本", queued: "回执待发送", awaiting_pc: "等待 PC 批准", delivered: "PC 已确认收到回执",
      denied: "PC 已拒绝分享", stale: "所选任务或协作身份已变化", cancelled: "已取消分享" } as const;
    if (!row && remoteState.connection === "connected" && !client?.supportsOwnerReceiptDelivery) {
      return <Text style={styles.hint}>已绑定 PC 尚未启用设备回执分享。</Text>;
    }
    return <>
      {row ? <Text accessibilityLiveRegion="polite" style={styles.hint}>{labels[row.status]}</Text> : null}
      {!row || row.status === "cancelled" || row.status === "denied" || row.status === "stale" ? <Pressable accessibilityRole="button" style={styles.share} onPress={() => shareReceipt(item)}>
        <Text style={styles.shareText}>分享回执给已绑定 PC</Text>
      </Pressable> : null}
      {row?.status === "queued" || row?.status === "awaiting_pc" ? <View style={styles.shareButtons}>
        <Pressable accessibilityRole="button" style={styles.share} onPress={ownerReceipts.retry}><Text style={styles.shareText}>重试发送</Text></Pressable>
        {!row.envelope ? <Pressable accessibilityRole="button" style={styles.share} onPress={() => {
          void ownerReceipts.cancel(row).catch((cause: unknown) => setError(describeError(cause)));
        }}><Text style={styles.shareText}>取消待发</Text></Pressable> : null}
      </View> : null}
    </>;
  }

  async function toggleEventSync(item: Reading) {
    const current = eventSyncs.current.get(item.taskId);
    if (current) {
      current.stop();
      eventSyncs.current.delete(item.taskId);
      setEventSyncRevision(value => value + 1);
      return;
    }
    if (!client?.supportsMobileDeviceEvents || remoteState.connection !== "connected") {
      setError("当前已绑定 PC 没有启用设备事件同步。");
      return;
    }
    try {
      const record = await storage.read(item.taskId);
      if (!record || record.ownerId !== item.ownerId || record.targetDeviceId.length === 0) {
        throw new Error("本机任务记录已变化，请刷新后重试。");
      }
      const handle = startDeviceEventSync({
        approved: true,
        ownerId: record.ownerId,
        taskId: record.taskId,
        targetDeviceId: record.targetDeviceId,
        connectionRevision: record.binding.connectionRevision,
        generation: record.eventGeneration ?? 1,
      });
      eventSyncs.current.set(item.taskId, handle);
      setEventSyncRevision(value => value + 1);
      void handle.done.then(undefined, cause => {
        if (mounted.current) setError(describeError(cause));
      }).finally(() => {
        if (eventSyncs.current.get(item.taskId) === handle) {
          eventSyncs.current.delete(item.taskId);
          if (mounted.current) setEventSyncRevision(value => value + 1);
        }
      });
    } catch (cause) {
      if (mounted.current) setError(describeError(cause));
    }
  }

  function eventSyncActions(item: Reading) {
    if (!client?.supportsMobileDeviceEvents || remoteState.connection !== "connected") return null;
    const handle = eventSyncs.current.get(item.taskId);
    return <View style={styles.eventSync}>
      <Pressable accessibilityRole="button" onPress={() => {
        if (handle) {
          void toggleEventSync(item);
          return;
        }
        Alert.alert("同步设备事件？", "只同步已脱敏的任务状态和连接事件。设备地址、协议配置和原始读数不会上传。", [
          { text: "取消", style: "cancel" },
          { text: "开始同步", onPress: () => void toggleEventSync(item) },
        ]);
      }} style={styles.share}>
        <Text style={styles.shareText}>{handle ? "停止事件同步" : "同步设备事件到已绑定 PC"}</Text>
      </Pressable>
    </View>;
  }

  return (
    <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="返回" onPress={() => navigation.goBack()} style={styles.back}>
          <Ionicons name="chevron-back" size={24} color={theme.text.strong} />
        </Pressable>
        <Text accessibilityRole="header" style={styles.title}>本机设备读取</Text>
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
        <View style={styles.protocols} accessibilityRole="tablist">
          {protocols.map(([key, name]) => (
            <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: key === protocol, disabled: busy }}
              disabled={busy} style={[styles.tab, key === protocol && styles.selectedTab]} onPress={() => setProtocol(key)}>
              <Text style={[styles.label, { color: key === protocol ? theme.text.strong : theme.text.muted }]}>{name}</Text>
            </Pressable>
          ))}
        </View>
        {protocol !== "modbus_tcp" ? (
          <UdpReadPanel key={protocol} protocol={protocol} storage={storage} deviceOwner={deviceOwner} busy={busy} setBusy={setBusy} />
        ) : <>
        <View style={styles.card}>
          <Text style={styles.heading}>Modbus TCP</Text>
          <Text style={styles.hint}>{transport === "lan" ? "通过局域网" : "通过 USB Ethernet"} 读取一个保持寄存器（FC03），再读一次确认当前值。地址从 0 开始。</Text>
          <View style={styles.protocols} accessibilityRole="radiogroup">
            {([["lan", "局域网"], ["usb_ethernet", "USB Ethernet"]] as const).map(([key, label]) => (
              <Pressable key={key} accessibilityRole="radio" accessibilityState={{ selected: transport === key, disabled: busy }}
                disabled={busy} style={[styles.tab, transport === key && styles.selectedTab]} onPress={() => setTransport(key)}>
                <Text style={[styles.label, { color: transport === key ? theme.text.strong : theme.text.muted }]}>{label}</Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.inputs}>
            {fields.map(([key, label, placeholder]) => (
              <View key={key} style={key === "unitId" || key === "port" ? styles.half : styles.full}>
                <Text style={styles.label}>{label}</Text>
                <TextInput accessibilityLabel={label} autoCapitalize="none" autoCorrect={false}
                  keyboardType={key === "host" ? "default" : "number-pad"} editable={!busy}
                  placeholder={placeholder} placeholderTextColor={theme.text.muted} returnKeyType="done"
                  style={styles.input} value={form[key]} onChangeText={value => setForm(current => ({ ...current, [key]: value }))} />
              </View>
            ))}
          </View>
          <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy}
            onPress={() => void read()} style={({ pressed }) => [styles.read, (pressed || busy) && { opacity: 0.75 }]}>
            <Text style={styles.readText}>{busy ? "读取中…" : "授权并读取"}</Text>
          </Pressable>
          {error || ownerReceipts.error ? <Text accessibilityRole="alert" style={styles.error}>{error ?? ownerReceipts.error}</Text> : null}
        </View>
        <View style={styles.card}>
          <Text style={styles.heading}>写入一个保持寄存器</Text>
          <Text style={styles.hint}>写入前会显示目标、影响、读回核验和恢复策略。只有确认后才会发送 FC06，并使用 FC03 读回验证。</Text>
          <View style={styles.inputs}>
            <View style={styles.full}>
              <Text style={styles.label}>写入值</Text>
              <TextInput accessibilityLabel="写入值" keyboardType="number-pad" editable={!busy}
                placeholder="0–65535" placeholderTextColor={theme.text.muted} style={styles.input}
                value={writeValue} onChangeText={setWriteValue} />
            </View>
          </View>
          <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy}
            onPress={() => void write()} style={({ pressed }) => [styles.write, (pressed || busy) && { opacity: 0.75 }] }>
            <Text style={styles.writeText}>{busy ? "处理中…" : "查看写入确认"}</Text>
          </Pressable>
        </View>
        <Text style={styles.heading}>本机读取记录</Text>
        {history.length === 0 ? <Text style={styles.hint}>暂无读取记录</Text> : history.map(item => (
          <View key={item.taskId} style={styles.result}>
            <View style={styles.resultHeader}>
              <Text style={styles.target}>{item.host}:{item.port} · Unit {item.unitId} · {item.operation === "write" ? "写入" : "读取"}</Text>
              <Text style={[styles.label, { color: item.reading || item.write ? theme.status.success : theme.status.warning }]}>{item.status}</Text>
            </View>
            {item.reading ? <View style={styles.resultHeader}>
              <Text style={styles.hint}>保持寄存器 {item.reading.address}</Text>
              <Text selectable style={styles.value}>{item.reading.value}</Text>
            </View> : null}
            {item.write ? <View style={styles.resultHeader}>
              <Text style={styles.hint}>写入寄存器 {item.write.address}</Text>
              <Text selectable style={styles.value}>{item.write.value}</Text>
            </View> : null}
            <Text style={styles.hint}>{new Date(item.at).toLocaleString()}</Text>
            {item.detail ? <Text style={styles.hint}>{item.detail}</Text> : null}
            {receiptActions(item)}
            {eventSyncActions(item)}
          </View>
        ))}
        </>}
      </ScrollView>
    </SafeAreaView>
  );
}
