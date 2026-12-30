import {
  isDeviceEventTransportBindingV1,
  type DeviceEventTransportBindingV1,
} from "@ling-stack/contracts";
import {
  CoapUdpDeviceEventSource,
  DeviceEventSourceRuntime,
  Mqtt311DeviceEventSource,
  SqliteDeviceEventStream,
} from "@ling-stack/core";
import { readPrivateDeviceFile } from "./private-device-file.js";

const MAX_CONFIG_BYTES = 64 * 1024;

export interface DaemonDeviceEventSourceBindingConfigurationV1 {
  readonly binding: DeviceEventTransportBindingV1;
  readonly source: {
    readonly url: string;
    readonly clientId?: string;
    readonly username?: string;
    readonly password?: string;
    readonly connectTimeoutMs?: number;
    readonly keepAliveSeconds?: number;
    readonly observeTimeoutMs?: number;
  };
}

interface ConfigFileV1 {
  readonly streamId: string;
  readonly bindings: readonly DaemonDeviceEventSourceBindingConfigurationV1[];
}

export interface DaemonDeviceEventSourceRuntimeV1 {
  readonly runtime: DeviceEventSourceRuntime;
  readonly stream: SqliteDeviceEventStream;
  start(): Promise<void>;
  close(): void;
}

/** Composes configured MQTT/CoAP observations into one durable daemon-owned stream. */
export function createDaemonDeviceEventSourceRuntime(
  configPath: string,
  databasePath: string,
): DaemonDeviceEventSourceRuntimeV1 {
  const config = readDeviceEventSourceConfiguration(configPath);
  const stream = new SqliteDeviceEventStream({ databasePath, streamId: config.streamId });
  const runtime = new DeviceEventSourceRuntime({ stream });
  const sources: Array<{ readonly close?: () => void }> = [];
  let closed = false;
  let started = false;
  let starting: Promise<void> | undefined;
  const start = async (): Promise<void> => {
    if (closed) throw new Error("device event source runtime is closed");
    if (started) return;
    if (starting) return starting;
    starting = (async () => {
      try {
        for (const entry of config.bindings) {
          runtime.addBinding(entry.binding);
          if (entry.binding.transport === "mqtt") {
            const source = new Mqtt311DeviceEventSource(entry.source);
            sources.push(source);
            await runtime.subscribeMqtt(entry.binding.bindingId, source);
          } else {
            const source = new CoapUdpDeviceEventSource({
              url: entry.source.url,
              ...(entry.source.observeTimeoutMs === undefined ? {} : { observeTimeoutMs: entry.source.observeTimeoutMs }),
            });
            sources.push(source);
            await runtime.subscribeCoap(entry.binding.bindingId, source);
          }
        }
        started = true;
      } catch (error) {
        closed = true;
        runtime.close();
        for (const source of sources) source.close?.();
        stream.close();
        throw error;
      } finally {
        starting = undefined;
      }
    })();
    return starting;
  };
  return {
    runtime,
    stream,
    start,
    close() {
      if (closed) return;
      closed = true;
      runtime.close();
      for (const source of sources) source.close?.();
      stream.close();
    },
  };
}

export function readDeviceEventSourceConfiguration(path: string): ConfigFileV1 {
  let value: unknown;
  try {
    value = JSON.parse(readPrivateDeviceFile(path, MAX_CONFIG_BYTES)) as unknown;
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    throw new Error("Invalid device event source configuration JSON.");
  }
  if (!isRecord(value)
    || Object.keys(value).some(key => !["streamId", "bindings"].includes(key))
    || !isText(value.streamId, 128)
    || !Array.isArray(value.bindings)
    || value.bindings.length < 1
    || value.bindings.length > 64) {
    throw new Error("Device event source configuration requires one to 64 bindings.");
  }
  const bindings = value.bindings.map((item, index) => parseBinding(item, `bindings[${index}]`, value.streamId as string));
  const ids = new Set<string>();
  for (const entry of bindings) {
    if (ids.has(entry.binding.bindingId)) throw new Error(`Duplicate device event source binding: ${entry.binding.bindingId}`);
    ids.add(entry.binding.bindingId);
  }
  return { streamId: value.streamId, bindings };
}

function parseBinding(value: unknown, path: string, streamId: string): DaemonDeviceEventSourceBindingConfigurationV1 {
  if (!isRecord(value)
    || Object.keys(value).some(key => !["binding", "source"].includes(key))
    || !isDeviceEventTransportBindingV1(value.binding)) {
    throw new Error(`${path}.binding is invalid`);
  }
  if (value.binding.streamId !== streamId) throw new Error(`${path}.binding.streamId does not match streamId`);
  const source = parseSource(value.source, `${path}.source`);
  if (value.binding.transport === "mqtt" && source.url.startsWith("coap:")) throw new Error(`${path}.source.url must use MQTT for an MQTT binding`);
  if (value.binding.transport === "coap" && !source.url.startsWith("coap:")) throw new Error(`${path}.source.url must use CoAP for a CoAP binding`);
  return { binding: structuredClone(value.binding), source };
}

function parseSource(value: unknown, path: string): DaemonDeviceEventSourceBindingConfigurationV1["source"] {
  if (!isRecord(value)) throw new Error(`${path} must be an object`);
  const allowed = new Set(["url", "clientId", "username", "password", "connectTimeoutMs", "keepAliveSeconds", "observeTimeoutMs"]);
  if (Object.keys(value).some(key => !allowed.has(key))) throw new Error(`${path} contains an unknown field`);
  const url = requiredText(value.url, `${path}.url`, 2048);
  let parsed: URL;
  try { parsed = new URL(url); } catch { throw new Error(`${path}.url is invalid`); }
  if (!["mqtt:", "mqtts:", "coap:"].includes(parsed.protocol)) throw new Error(`${path}.url protocol is invalid`);
  const result: Record<string, unknown> = { url };
  for (const key of ["clientId", "username", "password"] as const) {
    if (value[key] !== undefined) {
      if (!isText(value[key], key === "clientId" ? 128 : 2048)) throw new Error(`${path}.${key} is invalid`);
      result[key] = value[key];
    }
  }
  for (const key of ["connectTimeoutMs", "keepAliveSeconds", "observeTimeoutMs"] as const) {
    if (value[key] !== undefined) {
      if (typeof value[key] !== "number" || !Number.isSafeInteger(value[key]) || value[key] <= 0 || value[key] > 0xffff) throw new Error(`${path}.${key} is invalid`);
      result[key] = value[key];
    }
  }
  return result as DaemonDeviceEventSourceBindingConfigurationV1["source"];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isText(value: unknown, maximum: number): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= maximum && value.trim() === value;
}

function requiredText(value: unknown, path: string, maximum: number): string {
  if (!isText(value, maximum)) throw new Error(`${path} is invalid`);
  return value;
}
