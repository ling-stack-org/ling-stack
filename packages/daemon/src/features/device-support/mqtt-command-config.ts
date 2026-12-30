import {
  isMqttDeviceCommandBindingV1,
  type MqttDeviceCommandBindingV1,
} from "@ling-stack/contracts";
import type { Mqtt311DeviceEventSourceOptionsV1 } from "@ling-stack/core";
import { createMqtt311DeviceCommandTarget, MqttDeviceCommandRuntime } from "./mqtt-command-runtime.js";
import { readPrivateDeviceFile } from "./private-device-file.js";

const MAX_CONFIG_BYTES = 64 * 1024;

export interface DaemonMqttCommandTargetConfigurationV1 {
  readonly ownerId: string;
  readonly binding: MqttDeviceCommandBindingV1;
  /** Broker credentials are read only from this owner-only daemon file. */
  readonly source: Mqtt311DeviceEventSourceOptionsV1;
}

interface ConfigFileV1 {
  readonly targets: readonly DaemonMqttCommandTargetConfigurationV1[];
}

/** Reads daemon-only MQTT command targets. Workspace and HTTP input never enter this path. */
export function readMqttCommandConfiguration(path: string): ConfigFileV1 {
  let value: unknown;
  try {
    value = JSON.parse(readPrivateDeviceFile(path, MAX_CONFIG_BYTES)) as unknown;
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    throw new Error("Invalid MQTT command configuration JSON.");
  }
  if (!isRecord(value) || !Array.isArray(value.targets) || value.targets.length < 1 || value.targets.length > 64) {
    throw new Error("MQTT command configuration requires one to 64 targets.");
  }
  const targets = value.targets.map((item, index) => parseTarget(item, `targets[${index}]`));
  const targetIds = new Set<string>();
  const bindingIds = new Set<string>();
  for (const target of targets) {
    if (targetIds.has(target.binding.targetDeviceId)) throw new Error(`Duplicate MQTT target: ${target.binding.targetDeviceId}`);
    if (bindingIds.has(target.binding.bindingId)) throw new Error(`Duplicate MQTT binding: ${target.binding.bindingId}`);
    targetIds.add(target.binding.targetDeviceId);
    bindingIds.add(target.binding.bindingId);
  }
  return { targets };
}

export function createDaemonMqttDeviceCommandRuntime(path: string): MqttDeviceCommandRuntime {
  const configuration = readMqttCommandConfiguration(path);
  return new MqttDeviceCommandRuntime({
    targets: configuration.targets.map(entry => createMqtt311DeviceCommandTarget({
      ownerId: entry.ownerId,
      binding: entry.binding,
      source: entry.source,
    })),
  });
}

function parseTarget(value: unknown, path: string): DaemonMqttCommandTargetConfigurationV1 {
  if (!isRecord(value)) throw new Error(`${path} must be an object`);
  if (Object.keys(value).some(key => !["ownerId", "binding", "source"].includes(key))) {
    throw new Error(`${path} contains an unknown field`);
  }
  const ownerId = requiredText(value.ownerId, `${path}.ownerId`, 512);
  if (!isMqttDeviceCommandBindingV1(value.binding)) throw new Error(`${path}.binding is invalid`);
  const source = parseSource(value.source, `${path}.source`);
  return { ownerId, binding: structuredClone(value.binding), source };
}

function parseSource(value: unknown, path: string): Mqtt311DeviceEventSourceOptionsV1 {
  if (!isRecord(value)) throw new Error(`${path} must be an object`);
  const allowed = new Set(["url", "clientId", "username", "password", "connectTimeoutMs", "keepAliveSeconds"]);
  if (Object.keys(value).some(key => !allowed.has(key))) throw new Error(`${path} contains an unknown field`);
  const url = requiredText(value.url, `${path}.url`, 2048);
  let parsed: URL;
  try { parsed = new URL(url); } catch { throw new Error(`${path}.url is invalid`); }
  if (parsed.protocol !== "mqtt:" && parsed.protocol !== "mqtts:") throw new Error(`${path}.url must use mqtt or mqtts`);
  const result: Record<string, unknown> = { url };
  for (const key of ["clientId", "username", "password"] as const) {
    const item = value[key];
    if (item !== undefined) {
      const maximum = key === "clientId" ? 128 : 2048;
      if (typeof item !== "string" || item.length === 0 || item.length > maximum || item.trim() !== item) throw new Error(`${path}.${key} is invalid`);
      (result as Record<string, unknown>)[key] = item;
    }
  }
  for (const key of ["connectTimeoutMs", "keepAliveSeconds"] as const) {
    const item = value[key];
    if (item !== undefined) {
      const minimum = key === "connectTimeoutMs" ? 1 : 0;
      if (typeof item !== "number" || !Number.isSafeInteger(item) || item < minimum || item > 0xffff) throw new Error(`${path}.${key} is invalid`);
      (result as Record<string, unknown>)[key] = item;
    }
  }
  return result as unknown as Mqtt311DeviceEventSourceOptionsV1;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requiredText(value: unknown, path: string, maximum: number): string {
  if (typeof value !== "string" || value.length === 0 || value.length > maximum || value.trim() !== value) throw new Error(`${path} is invalid`);
  return value;
}
