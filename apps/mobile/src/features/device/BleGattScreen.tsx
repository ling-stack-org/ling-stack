import Ionicons from "@expo/vector-icons/Ionicons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { MobileBleGattScanResultV1, MobileBleGattServiceSnapshotV1 } from "@ling-stack/contracts";
import { isMobileBleGattScanResultV1 } from "@ling-stack/contracts";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useMemo, useRef, useState } from "react";
import { Alert, PermissionsAndroid, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { AsyncStorageMobileDeviceExecutionStorage } from "../../device/mobile-device-execution";
import { createNativeMobileBleGattBridgeFactory } from "../../device/mobile-ble-gatt-native";
import { NativeMobileBleGattAdapter } from "../../device/mobile-ble-gatt-native-adapter";
import LingDeviceBleModule from "../../../modules/ling-device-ble/src/LingDeviceBleModule";
import { nativeSecureEntropy } from "../../platform/secure-device-key/native-adapter";
import type { MobileStackParamList } from "../../navigation/types";
import { useMobileTheme } from "../../theme/mobile-theme-provider";
import {
  createBleGattScanner, readBleGatt, scanBleGatt, selectBleGattAttribute, selectBleGattPeripheral, writeBleGatt,
  type BleGattSelection, type BleGattWriteConfirmation,
} from "./ble-gatt";
import { createStyles } from "./device-read-styles";

type Props = NativeStackScreenProps<MobileStackParamList, "BleGatt">;

const storage = new AsyncStorageMobileDeviceExecutionStorage();
const ownerKey = "ling.mobile.device-owner.v1";
let owner: Promise<string> | undefined;

function deviceOwner(): Promise<string> {
  return owner ??= AsyncStorage.getItem(ownerKey).then(async stored => {
    if (stored) return stored;
    const id = await nativeSecureEntropy.randomId("mobile");
    await AsyncStorage.setItem(ownerKey, id);
    return id;
  }).catch(error => {
    owner = undefined;
    throw error;
  });
}

async function requestBlePermission(): Promise<boolean> {
  if (Platform.OS !== "android") return true;
  const permissions = Number(Platform.Version) >= 31
    ? [PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN, PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT]
    : [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION];
  const results = await PermissionsAndroid.requestMultiple(permissions);
  return permissions.every(permission => results[permission] === PermissionsAndroid.RESULTS.GRANTED);
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function BleGattScreen({ navigation }: Props) {
  const { theme } = useMobileTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const [serviceUuid, setServiceUuid] = useState("");
  const [scans, setScans] = useState<MobileBleGattScanResultV1[]>([]);
  const [selection, setSelection] = useState<BleGattSelection>();
  const { peripheralId, services = [], service, readCharacteristicUuid, writeCharacteristicUuid, writeWithResponse } = selection ?? {};
  const canRead = !!(peripheralId && service && readCharacteristicUuid);
  const canWrite = canRead && !!writeCharacteristicUuid && writeWithResponse !== undefined;
  const running = useRef(false);
  const [payloadBase64, setPayloadBase64] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [result, setResult] = useState<string>();

  function resetFeedback() {
    setError(undefined);
    setResult(undefined);
  }

  function select(service: MobileBleGattServiceSnapshotV1, choice?: Parameters<typeof selectBleGattAttribute>[2]) {
    if (running.current) return;
    resetFeedback();
    setSelection(current => current && selectBleGattAttribute(current, service, choice));
  }

  async function run(operation: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    resetFeedback();
    try {
      await operation();
    } catch (cause) {
      setError(describeError(cause));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  async function scan() {
    setScans([]);
    setSelection(undefined);
    const adapter = new NativeMobileBleGattAdapter({ api: LingDeviceBleModule });
    const scanner = createBleGattScanner(adapter);
    const rows = await scanBleGatt(scanner, async () => {
      const granted = await requestBlePermission();
      if (!granted) setError("未获得蓝牙权限，未执行扫描。");
      return granted && navigation.isFocused();
    }, serviceUuid.trim() || undefined);
    setScans(rows.filter(isMobileBleGattScanResultV1));
  }

  async function connectAndDiscover() {
    if (!peripheralId) return;
    setSelection(selectBleGattPeripheral(peripheralId));
    if (!(await requestBlePermission()) || !navigation.isFocused()) {
      setError("未获得蓝牙权限，无法连接设备。");
      return;
    }
    const adapter = new NativeMobileBleGattAdapter({ api: LingDeviceBleModule });
    const discovered = await adapter.discoverPeripheral(peripheralId);
    setSelection(current => current?.peripheralId === peripheralId ? selectBleGattPeripheral(peripheralId, discovered) : current);
    setResult(`已发现 ${discovered.length} 个服务，请选择特征值。`);
  }

  async function read() {
    if (!canRead) return;
    const taskId = await nativeSecureEntropy.randomId("ble_read");
    const target = { peripheralId, serviceUuid: service.uuid, characteristicUuid: readCharacteristicUuid, profileRevision: `${taskId}:profile` };
    const record = await readBleGatt(target, taskId, await deviceOwner(), storage,
      targetDeviceId => createNativeMobileBleGattBridgeFactory({ targetDeviceId }), requestBlePermission);
    setResult(record.osPermission === "denied" ? "未获得蓝牙权限，未执行读取。"
      : record.taskStatus === "succeeded" ? "两次读取的特征值一致，核验结果已保存在本机。"
      : record.taskStatus === "failed" ? "两次读取的特征值不一致。" : "读取结果待确认。");
  }

  function confirmWrite({ target, action }: BleGattWriteConfirmation): Promise<boolean> {
    if (!navigation.isFocused()) return Promise.resolve(false);
    return new Promise(resolve => {
      Alert.alert("确认写入 BLE 设备？", [
        `设备：${target.peripheralId}`,
        `服务：${target.serviceUuid}`,
        `写入特征值：${target.writeCharacteristicUuid}（${target.writeWithResponse ? "有响应" : "无响应"}）`,
        `回读特征值：${target.characteristicUuid}`,
        `数据：${payloadBase64.trim()}`,
        "写入会改变设备状态。请确认回读值应与写入数据一致，并确认恢复方式。",
        `动作：${action.actionId}`,
      ].join("\n"), [
        { text: "返回", style: "cancel", onPress: () => resolve(false) },
        { text: "确认写入", style: "destructive", onPress: () => resolve(navigation.isFocused()) },
      ]);
    });
  }

  async function write() {
    if (!canWrite) return;
    const taskId = await nativeSecureEntropy.randomId("ble_write");
    const target = {
      peripheralId, serviceUuid: service.uuid, characteristicUuid: readCharacteristicUuid,
      profileRevision: `${taskId}:profile`, writeCharacteristicUuid, writeWithResponse, maxWriteBytes: 512,
    };
    const record = await writeBleGatt(target, payloadBase64.trim(), taskId, await deviceOwner(), storage,
      targetDeviceId => createNativeMobileBleGattBridgeFactory({ targetDeviceId }), requestBlePermission, confirmWrite);
    setResult(record.osPermission === "denied" ? "未获得蓝牙权限，未执行写入。"
      : record.taskStatus === "created" ? "已取消写入。"
      : record.taskStatus === "succeeded" ? "写入后回读一致，核验结果已保存在本机。"
      : record.taskStatus === "failed" ? "回读值与写入数据不一致，请检查设备状态。" : "写入结果待确认，请检查设备状态。");
  }

  return (
    <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="返回" onPress={() => navigation.goBack()} style={styles.back}>
          <Ionicons name="chevron-back" size={24} color={theme.text.strong} />
        </Pressable>
        <Text accessibilityRole="header" style={styles.title}>BLE GATT 设备</Text>
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
        <View style={styles.card}>
          <Text style={styles.heading}>扫描本地 BLE 设备</Text>
          <Text style={styles.hint}>扫描结果只保存在本机。服务 UUID 可填 16 位、32 位或完整 UUID。</Text>
          <Text style={styles.label}>服务 UUID（可选过滤）</Text>
          <TextInput accessibilityLabel="BLE 服务 UUID" autoCapitalize="none" autoCorrect={false} editable={!busy}
            placeholder="例如 180d" placeholderTextColor={theme.text.muted} style={styles.input} value={serviceUuid} onChangeText={value => {
              if (running.current) return;
              setServiceUuid(value);
              setScans([]);
              setSelection(undefined);
              resetFeedback();
            }} />
          <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy} onPress={() => void run(scan)} style={styles.read}>
            <Text style={styles.readText}>{busy ? "处理中…" : "请求权限并扫描"}</Text>
          </Pressable>
          {scans.length === 0 && error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
            : scans.length === 0 ? <Text style={styles.hint}>暂无扫描结果</Text> : scans.map(item => (
            <Pressable key={item.peripheralId} accessibilityRole="button" disabled={busy} accessibilityState={{ selected: peripheralId === item.peripheralId, disabled: busy }}
              onPress={() => {
                if (running.current) return;
                resetFeedback();
                setSelection(selectBleGattPeripheral(item.peripheralId));
              }} style={[styles.result, peripheralId === item.peripheralId && { borderWidth: 1, borderColor: theme.action.accent }]}>
              <Text style={styles.target}>{item.name ?? "未命名 BLE 设备"}</Text>
              <Text selectable style={styles.hint}>{item.peripheralId}</Text>
              {item.rssi !== undefined ? <Text style={styles.hint}>RSSI {item.rssi}</Text> : null}
            </Pressable>
          ))}
          <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy || !peripheralId }} disabled={busy || !peripheralId} onPress={() => void run(connectAndDiscover)} style={styles.read}>
            <Text style={styles.readText}>连接并发现服务</Text>
          </Pressable>
        </View>

        <View style={styles.card}>
          <Text style={styles.heading}>服务和特征值</Text>
          {services.length === 0 ? <Text style={styles.hint}>连接设备后显示发现结果</Text> : (
            <Text style={styles.hint}>请在同一服务内选择读取和写入特征值。写入后会读取所选的读取特征值进行核验。</Text>
          )}
          {services.map(item => (
            <View key={item.uuid} style={styles.result}>
              <Pressable accessibilityRole="button" disabled={busy} accessibilityState={{ selected: service === item, disabled: busy }} onPress={() => select(item)}>
                <Text style={styles.target}>{item.uuid}</Text>
              </Pressable>
              {item.characteristics.map(characteristic => (
                <View key={characteristic.uuid}>
                  <Text selectable style={styles.hint}>{characteristic.uuid} · {characteristic.properties.join(", ")}</Text>
                  <View style={styles.shareButtons}>
                    {(["read", "write", "write_without_response"] as const).map(property => {
                      if (!characteristic.properties.includes(property)) return null;
                      const selected = service === item && (property === "read" ? readCharacteristicUuid === characteristic.uuid
                        : writeCharacteristicUuid === characteristic.uuid && writeWithResponse === (property === "write"));
                      return (
                        <Pressable key={property} accessibilityRole="button" accessibilityState={{ selected, disabled: busy }}
                          disabled={busy} onPress={() => select(item, { uuid: characteristic.uuid, property })} style={styles.share}>
                          <Text style={styles.shareText}>{selected ? "✓ " : ""}{property === "read" ? "读取" : property === "write" ? "写入" : "无响应写入"}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ))}
            </View>
          ))}
          <Text style={styles.hint}>服务：{service?.uuid ?? "未选择"}</Text>
          <Text style={styles.hint}>读取特征值：{readCharacteristicUuid ?? "未选择"}</Text>
          <Text style={styles.hint}>写入特征值：{writeCharacteristicUuid ?? "未选择"}{writeCharacteristicUuid ? ` · ${writeWithResponse ? "有响应" : "无响应"}` : ""}</Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.heading}>读取和写入</Text>
          <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy || !canRead }} disabled={busy || !canRead} onPress={() => void run(read)} style={[styles.read, !canRead && { opacity: 0.5 }]}>
            <Text style={styles.readText}>授权并读取特征值</Text>
          </Pressable>
          <Text style={styles.label}>写入 Base64 数据</Text>
          <TextInput accessibilityLabel="BLE 写入 Base64 数据" autoCapitalize="none" autoCorrect={false} editable={!busy} placeholder="例如 AQ==" placeholderTextColor={theme.text.muted} style={styles.input} value={payloadBase64} onChangeText={setPayloadBase64} />
          <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy || !canWrite }} disabled={busy || !canWrite} onPress={() => void run(write)} style={[styles.write, !canWrite && { opacity: 0.5 }]}>
            <Text style={styles.writeText}>查看写入确认</Text>
          </Pressable>
          {result ? <Text accessibilityLiveRegion="polite" style={styles.hint}>{result}</Text> : null}
          {error && scans.length > 0 ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
