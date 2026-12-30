import { randomUUID } from "node:crypto";
import { createConnection, type Socket } from "node:net";
import { connect as createTlsConnection, type TLSSocket } from "node:tls";

import type {
  JsonValue,
  MqttDeviceCommandPublishReceiptV1,
  MqttDeviceEventMessageV1,
} from "@ling-stack/contracts";

import type { MqttDeviceEventSourceV1 } from "./device-event-source-runtime.js";

type MqttSocket = Socket | TLSSocket;
type MessageHandler = (message: MqttDeviceEventMessageV1) => void;

export interface Mqtt311DeviceEventSourceOptionsV1 {
  readonly url: string;
  readonly clientId?: string;
  readonly username?: string;
  readonly password?: string;
  readonly connectTimeoutMs?: number;
  readonly keepAliveSeconds?: number;
  /** Keeps a command source reusable after its one-shot observation unsubscribes. */
  readonly keepAliveAfterUnsubscribe?: boolean;
  /** Allows a device payload to carry a trusted source timestamp. */
  readonly observedAt?: (payload: JsonValue, receivedAt: string) => string;
}

export type Mqtt311DeviceEventSourceErrorCodeV1 =
  | "invalid_url"
  | "invalid_topic"
  | "invalid_options"
  | "connection_failed"
  | "protocol_error"
  | "subscription_failed"
  | "closed";

export class Mqtt311DeviceEventSourceError extends Error {
  constructor(readonly code: Mqtt311DeviceEventSourceErrorCodeV1, message: string) {
    super(message);
    this.name = "Mqtt311DeviceEventSourceError";
  }
}

interface PendingSubscription {
  readonly resolve: () => void;
  readonly reject: (error: unknown) => void;
  readonly timer?: NodeJS.Timeout;
}

/**
 * Minimal MQTT 3.1.1 QoS 0 source for event streams.
 *
 * Credentials are accepted only for the live handshake. The client does not
 * persist or include them in errors. Reconnects are lazy and re-subscribe the
 * callbacks that are still registered by the caller.
 */
export class Mqtt311DeviceEventSource implements MqttDeviceEventSourceV1 {
  readonly #options: Required<Pick<Mqtt311DeviceEventSourceOptionsV1, "connectTimeoutMs" | "keepAliveSeconds">> & Mqtt311DeviceEventSourceOptionsV1;
  readonly #subscriptions = new Map<string, Set<MessageHandler>>();
  readonly #subscribedTopics = new Set<string>();
  readonly #pendingSubscriptions = new Map<number, PendingSubscription>();
  readonly #packetBuffer: Buffer[] = [];
  #packetBufferLength = 0;
  #socket?: MqttSocket;
  #connectPromise?: Promise<void>;
  #pendingConnect?: PendingSubscription;
  #nextPacketIdentifier = 1;
  #keepAliveTimer?: NodeJS.Timeout;
  #closed = false;

  constructor(options: Mqtt311DeviceEventSourceOptionsV1) {
    this.#options = {
      ...options,
      connectTimeoutMs: options.connectTimeoutMs ?? 10_000,
      keepAliveSeconds: options.keepAliveSeconds ?? 30,
    };
    validateOptions(this.#options);
  }

  async subscribe(topic: string, onMessage: MessageHandler): Promise<() => void> {
    this.assertOpen();
    validateTopic(topic);
    if (typeof onMessage !== "function") throw new Mqtt311DeviceEventSourceError("invalid_options", "MQTT message handler is required");
    const handlers = this.#subscriptions.get(topic) ?? new Set<MessageHandler>();
    handlers.add(onMessage);
    this.#subscriptions.set(topic, handlers);
    try {
      await this.connect();
      if (!this.#subscribedTopics.has(topic)) await this.sendSubscribe(topic);
    } catch (error) {
      handlers.delete(onMessage);
      if (handlers.size === 0) this.#subscriptions.delete(topic);
      throw error;
    }
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      const current = this.#subscriptions.get(topic);
      current?.delete(onMessage);
      if (!current || current.size === 0) {
        this.#subscriptions.delete(topic);
        this.#subscribedTopics.delete(topic);
        if (this.#socket && this.#socket.writable) {
          const packetId = this.nextPacketIdentifier();
          this.#socket.write(encodeUnsubscribe(packetId, topic));
        }
      }
      if (this.#subscriptions.size === 0 && !this.#options.keepAliveAfterUnsubscribe) this.close();
    };
  }

  /** Publish a JSON command at QoS 0. The receipt only confirms broker write. */
  async publish(topic: string, payload: JsonValue): Promise<MqttDeviceCommandPublishReceiptV1> {
    this.assertOpen();
    validatePublishTopic(topic);
    const encoded = JSON.stringify(payload);
    if (encoded === undefined || Buffer.byteLength(encoded, "utf8") > 256 * 1024) {
      throw new Mqtt311DeviceEventSourceError("invalid_options", "MQTT command payload is invalid or too large");
    }
    await this.connect();
    const socket = this.#socket;
    if (!socket || socket.destroyed || !socket.writable) {
      throw new Mqtt311DeviceEventSourceError("connection_failed", "MQTT socket is not writable");
    }
    socket.write(encodePublishPacket(topic, encoded));
    return { status: "published", publishedAt: new Date().toISOString() };
  }

  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    const error = new Mqtt311DeviceEventSourceError("closed", "MQTT event source is closed");
    this.#pendingConnect?.reject(error);
    this.#pendingConnect = undefined;
    for (const pending of this.#pendingSubscriptions.values()) {
      if (pending.timer) clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.#pendingSubscriptions.clear();
    this.#subscriptions.clear();
    this.#subscribedTopics.clear();
    if (this.#keepAliveTimer) clearInterval(this.#keepAliveTimer);
    this.#keepAliveTimer = undefined;
    this.#socket?.end();
    this.#socket?.destroy();
    this.#socket = undefined;
  }

  private async connect(): Promise<void> {
    this.assertOpen();
    if (this.#connectPromise) return this.#connectPromise;
    if (this.#socket && !this.#socket.destroyed) return;
    this.#connectPromise = new Promise<void>((resolve, reject) => {
      const endpoint = parseMqttUrl(this.#options.url);
      const socket = endpoint.protocol === "mqtts:"
        ? createTlsConnection({ host: endpoint.hostname, port: mqttPort(endpoint), servername: endpoint.hostname })
        : createConnection({ host: endpoint.hostname, port: mqttPort(endpoint) });
      this.#socket = socket;
      this.#pendingConnect = { resolve, reject };
      socket.setTimeout(this.#options.connectTimeoutMs, () => {
        socket.destroy(new Mqtt311DeviceEventSourceError("connection_failed", "MQTT connection timed out"));
      });
      const sendConnect = () => {
        socket.write(encodeConnect(this.#options));
      };
      if (endpoint.protocol === "mqtts:") socket.on("secureConnect", sendConnect);
      else socket.on("connect", sendConnect);
      socket.on("data", (chunk: Buffer) => this.receive(chunk));
      socket.on("error", error => this.socketFailed(error));
      socket.on("close", () => this.socketClosed());
    }).finally(() => {
      this.#connectPromise = undefined;
    });
    return this.#connectPromise;
  }

  private receive(chunk: Buffer): void {
    this.#packetBuffer.push(chunk);
    this.#packetBufferLength += chunk.length;
    try {
      while (this.#packetBufferLength > 0) {
        const packet = this.takePacket();
        if (!packet) return;
        this.handlePacket(packet.header, packet.payload);
      }
    } catch (error) {
      const failure = error instanceof Mqtt311DeviceEventSourceError
        ? error
        : new Mqtt311DeviceEventSourceError("protocol_error", "MQTT packet could not be decoded");
      this.socketFailed(failure);
      this.#socket?.destroy();
    }
  }

  private takePacket(): { readonly header: number; readonly payload: Buffer } | undefined {
    if (this.#packetBufferLength < 2) return undefined;
    const bytes = Buffer.concat(this.#packetBuffer, this.#packetBufferLength);
    const decoded = decodeRemainingLength(bytes, 1);
    if (!decoded) return undefined;
    const totalLength = 1 + decoded.bytes + decoded.value;
    if (bytes.length < totalLength) return undefined;
    const payloadStart = 1 + decoded.bytes;
    const result = { header: bytes[0]!, payload: bytes.subarray(payloadStart, totalLength) };
    const remainder = bytes.subarray(totalLength);
    this.#packetBuffer.length = remainder.length === 0 ? 0 : 1;
    if (remainder.length > 0) this.#packetBuffer[0] = remainder;
    this.#packetBufferLength = remainder.length;
    return result;
  }

  private handlePacket(header: number, payload: Buffer): void {
    const packetType = header >> 4;
    if (packetType === 2) {
      const returnCode = payload[1];
      if (payload.length < 2 || returnCode !== 0) {
        this.pendingConnectFailure(new Mqtt311DeviceEventSourceError("connection_failed", `MQTT broker rejected the connection (${returnCode ?? "missing return code"})`));
        return;
      }
      const pending = this.#pendingConnect;
      this.#pendingConnect = undefined;
      this.#socket?.setTimeout(0);
      this.startKeepAlive();
      void this.resubscribeTopics().then(() => pending?.resolve(), error => pending?.reject(error));
      return;
    }
    if (packetType === 9) {
      if (payload.length < 3) throw new Mqtt311DeviceEventSourceError("protocol_error", "MQTT SUBACK packet is truncated");
      const packetId = payload.readUInt16BE(0);
      const pending = this.#pendingSubscriptions.get(packetId);
      if (!pending) return;
      this.#pendingSubscriptions.delete(packetId);
      if (pending.timer) clearTimeout(pending.timer);
      if (payload[2] === 0x80) pending.reject(new Mqtt311DeviceEventSourceError("subscription_failed", "MQTT broker rejected the subscription"));
      else {
        this.#subscribedTopics.add(this.topicForPacket(packetId));
        pending.resolve();
      }
      return;
    }
    if (packetType === 3) {
      this.handlePublish(header, payload);
    }
  }

  readonly #subscriptionTopics = new Map<number, string>();

  private async sendSubscribe(topic: string): Promise<void> {
    const socket = this.#socket;
    if (!socket || socket.destroyed || !socket.writable) throw new Mqtt311DeviceEventSourceError("connection_failed", "MQTT socket is not writable");
    const packetId = this.nextPacketIdentifier();
    this.#subscriptionTopics.set(packetId, topic);
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pendingSubscriptions.delete(packetId);
        this.#subscriptionTopics.delete(packetId);
        const failure = new Mqtt311DeviceEventSourceError("subscription_failed", "MQTT subscription timed out");
        reject(failure);
        socket.destroy(failure);
      }, this.#options.connectTimeoutMs);
      this.#pendingSubscriptions.set(packetId, { resolve, reject, timer });
      socket.write(encodeSubscribe(packetId, topic));
    }).catch(error => {
      this.#subscriptionTopics.delete(packetId);
      throw error;
    });
  }

  private topicForPacket(packetId: number): string {
    const topic = this.#subscriptionTopics.get(packetId);
    this.#subscriptionTopics.delete(packetId);
    if (!topic) throw new Mqtt311DeviceEventSourceError("protocol_error", "MQTT SUBACK has an unknown packet identifier");
    return topic;
  }

  private async resubscribeTopics(): Promise<void> {
    for (const topic of this.#subscriptions.keys()) {
      if (!this.#subscribedTopics.has(topic)) await this.sendSubscribe(topic);
    }
  }

  private handlePublish(header: number, payload: Buffer): void {
    if (payload.length < 2) throw new Mqtt311DeviceEventSourceError("protocol_error", "MQTT PUBLISH packet is truncated");
    const topicLength = payload.readUInt16BE(0);
    if (payload.length < 2 + topicLength) throw new Mqtt311DeviceEventSourceError("protocol_error", "MQTT PUBLISH topic is truncated");
    const topic = payload.subarray(2, 2 + topicLength).toString("utf8");
    const qos = (header >> 1) & 0x03;
    if (qos !== 0) throw new Mqtt311DeviceEventSourceError("protocol_error", "MQTT event source only accepts QoS 0 publishes");
    const receivedAt = new Date().toISOString();
    const payloadValue = parseJsonPayload(payload.subarray(2 + topicLength));
    const message: MqttDeviceEventMessageV1 = {
      transport: "mqtt",
      topic,
      payload: payloadValue,
      observedAt: this.#options.observedAt?.(payloadValue, receivedAt) ?? receivedAt,
      receivedAt,
      retained: (header & 0x01) === 1,
    };
    for (const [subscriptionTopic, handlers] of this.#subscriptions) {
      if (!topicMatches(subscriptionTopic, topic)) continue;
      for (const handler of handlers) handler(message);
    }
  }

  private socketFailed(error: Error): void {
    const failure = error instanceof Mqtt311DeviceEventSourceError
      ? error
      : new Mqtt311DeviceEventSourceError("connection_failed", "MQTT socket failed");
    this.pendingConnectFailure(failure);
    for (const pending of this.#pendingSubscriptions.values()) {
      if (pending.timer) clearTimeout(pending.timer);
      pending.reject(failure);
    }
    this.#pendingSubscriptions.clear();
  }

  private socketClosed(): void {
    this.#socket = undefined;
    this.#subscribedTopics.clear();
    this.#subscriptionTopics.clear();
    this.#packetBuffer.length = 0;
    this.#packetBufferLength = 0;
    if (this.#keepAliveTimer) clearInterval(this.#keepAliveTimer);
    this.#keepAliveTimer = undefined;
    if (this.#closed) return;
    const failure = new Mqtt311DeviceEventSourceError("connection_failed", "MQTT connection closed");
    this.pendingConnectFailure(failure);
    for (const pending of this.#pendingSubscriptions.values()) {
      if (pending.timer) clearTimeout(pending.timer);
      pending.reject(failure);
    }
    this.#pendingSubscriptions.clear();
  }

  private startKeepAlive(): void {
    if (this.#options.keepAliveSeconds <= 0) return;
    if (this.#keepAliveTimer) clearInterval(this.#keepAliveTimer);
    const intervalMs = Math.max(1_000, Math.floor(this.#options.keepAliveSeconds * 500));
    this.#keepAliveTimer = setInterval(() => {
      if (this.#socket?.writable && !this.#socket.destroyed) this.#socket.write(Buffer.from([0xc0, 0x00]));
    }, intervalMs);
  }

  private pendingConnectFailure(error: Mqtt311DeviceEventSourceError): void {
    const pending = this.#pendingConnect;
    this.#pendingConnect = undefined;
    pending?.reject(error);
  }

  private nextPacketIdentifier(): number {
    const packetId = this.#nextPacketIdentifier;
    this.#nextPacketIdentifier = packetId >= 0xffff ? 1 : packetId + 1;
    return packetId;
  }

  private assertOpen(): void {
    if (this.#closed) throw new Mqtt311DeviceEventSourceError("closed", "MQTT event source is closed");
  }
}

function validateOptions(options: Mqtt311DeviceEventSourceOptionsV1 & Required<Pick<Mqtt311DeviceEventSourceOptionsV1, "connectTimeoutMs" | "keepAliveSeconds">>): void {
  parseMqttUrl(options.url);
  if (!Number.isSafeInteger(options.connectTimeoutMs) || options.connectTimeoutMs <= 0) throw new Mqtt311DeviceEventSourceError("invalid_options", "MQTT connection timeout is invalid");
  if (!Number.isSafeInteger(options.keepAliveSeconds) || options.keepAliveSeconds < 0 || options.keepAliveSeconds > 0xffff) throw new Mqtt311DeviceEventSourceError("invalid_options", "MQTT keep alive is invalid");
  if (options.keepAliveAfterUnsubscribe !== undefined && typeof options.keepAliveAfterUnsubscribe !== "boolean") throw new Mqtt311DeviceEventSourceError("invalid_options", "MQTT unsubscribe keep-alive option is invalid");
  if (options.clientId !== undefined && (options.clientId.length === 0 || options.clientId.length > 128)) throw new Mqtt311DeviceEventSourceError("invalid_options", "MQTT client id is invalid");
}

function validateTopic(topic: string): void {
  if (typeof topic !== "string" || topic.length === 0 || topic.length > 65_535 || /[\u0000]/u.test(topic)) throw new Mqtt311DeviceEventSourceError("invalid_topic", "MQTT topic is invalid");
}

function validatePublishTopic(topic: string): void {
  validateTopic(topic);
  if (topic.includes("+") || topic.includes("#")) throw new Mqtt311DeviceEventSourceError("invalid_topic", "MQTT publish topic cannot contain wildcards");
}

function parseMqttUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Mqtt311DeviceEventSourceError("invalid_url", "MQTT URL is invalid");
  }
  if (url.protocol !== "mqtt:" && url.protocol !== "mqtts:") throw new Mqtt311DeviceEventSourceError("invalid_url", "MQTT URL must use mqtt or mqtts");
  if (!url.hostname) throw new Mqtt311DeviceEventSourceError("invalid_url", "MQTT URL host is required");
  return url;
}

function mqttPort(url: URL): number {
  if (url.port) return Number(url.port);
  return url.protocol === "mqtts:" ? 8883 : 1883;
}

function encodeConnect(options: Mqtt311DeviceEventSourceOptionsV1): Buffer {
  const url = parseMqttUrl(options.url);
  const clientId = options.clientId ?? `ling-${randomUUID()}`;
  const username = options.username ?? (url.username ? decodeURIComponent(url.username) : undefined);
  const password = options.password ?? (url.password ? decodeURIComponent(url.password) : undefined);
  let flags = 0x02;
  if (username !== undefined) flags |= 0x80;
  if (password !== undefined) flags |= 0x40;
  const variable = Buffer.concat([
    encodeUtf8("MQTT"),
    Buffer.from([0x04, flags]),
    uint16(options.keepAliveSeconds ?? 30),
  ]);
  const payload = Buffer.concat([
    encodeUtf8(clientId),
    ...(username === undefined ? [] : [encodeUtf8(username)]),
    ...(password === undefined ? [] : [encodeUtf8(password)]),
  ]);
  return encodePacket(0x10, Buffer.concat([variable, payload]));
}

function encodePublishPacket(topic: string, payload: string): Buffer {
  const topicBytes = Buffer.from(topic, "utf8");
  const payloadBytes = Buffer.from(payload, "utf8");
  const body = Buffer.concat([uint16(topicBytes.length), topicBytes, payloadBytes]);
  return Buffer.concat([Buffer.from([0x30]), encodeRemainingLength(body.length), body]);
}

function encodeSubscribe(packetId: number, topic: string): Buffer {
  return encodePacket(0x82, Buffer.concat([uint16(packetId), encodeUtf8(topic), Buffer.from([0x00])]));
}

function encodeUnsubscribe(packetId: number, topic: string): Buffer {
  return encodePacket(0xa2, Buffer.concat([uint16(packetId), encodeUtf8(topic)]));
}

function encodePacket(header: number, payload: Buffer): Buffer {
  return Buffer.concat([Buffer.from([header]), encodeRemainingLength(payload.length), payload]);
}

function encodeUtf8(value: string): Buffer {
  const payload = Buffer.from(value, "utf8");
  if (payload.length > 0xffff) throw new Mqtt311DeviceEventSourceError("invalid_options", "MQTT UTF-8 field is too long");
  return Buffer.concat([uint16(payload.length), payload]);
}

function uint16(value: number): Buffer {
  const result = Buffer.allocUnsafe(2);
  result.writeUInt16BE(value, 0);
  return result;
}

function encodeRemainingLength(value: number): Buffer {
  const bytes: number[] = [];
  let remaining = value;
  do {
    let encoded = remaining % 128;
    remaining = Math.floor(remaining / 128);
    if (remaining > 0) encoded |= 0x80;
    bytes.push(encoded);
  } while (remaining > 0);
  return Buffer.from(bytes);
}

function decodeRemainingLength(buffer: Buffer, offset: number): { readonly value: number; readonly bytes: number } | undefined {
  let multiplier = 1;
  let value = 0;
  for (let index = 0; index < 4; index += 1) {
    const byte = buffer[offset + index];
    if (byte === undefined) return undefined;
    value += (byte & 0x7f) * multiplier;
    if ((byte & 0x80) === 0) return { value, bytes: index + 1 };
    multiplier *= 128;
  }
  throw new Mqtt311DeviceEventSourceError("protocol_error", "MQTT remaining length is invalid");
}

function parseJsonPayload(buffer: Buffer): JsonValue {
  const text = buffer.toString("utf8");
  try {
    return JSON.parse(text) as JsonValue;
  } catch {
    return text;
  }
}

function topicMatches(filter: string, topic: string): boolean {
  const filterLevels = filter.split("/");
  const topicLevels = topic.split("/");
  for (let index = 0; index < filterLevels.length; index += 1) {
    const level = filterLevels[index]!;
    if (level === "#") return index === filterLevels.length - 1;
    if (level !== "+" && level !== topicLevels[index]) return false;
  }
  return filterLevels.length === topicLevels.length;
}
