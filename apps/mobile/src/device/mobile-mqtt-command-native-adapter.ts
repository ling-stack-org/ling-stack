import {
  type DeviceActionRequestV1,
  type DeviceActionResultV1,
  type DeviceVerificationResultV1,
  type MqttDeviceCommandObservationV1,
  type MqttDeviceCommandPublishReceiptV1,
  type MobileMqttProfileV1,
  type MobileTransportBindingV1,
} from "@ling-stack/contracts";

import type {
  MobileMqttCommandAdapter,
  MobileMqttCommandConnectionV1,
  MobileMqttCommandObservationInputV1,
  MobileMqttCommandPublishInputV1,
} from "./mobile-mqtt-command-bridge";

/** Existing native TCP module used as the socket boundary for MQTT 3.1.1. */
export interface MobileMqttTcpSocketApi {
  open(host: string, port: number, timeoutMs: number): Promise<string>;
  /** Opens a socket bound to the phone's USB Ethernet interface. */
  openWired?(host: string, port: number, timeoutMs: number): Promise<string>;
  /** Opens a TLS socket and verifies the pinned DER peer-certificate digest. */
  openTls?(host: string, port: number, timeoutMs: number, certificateSha256: string): Promise<string>;
  /** Opens a pinned TLS socket bound to the phone's USB Ethernet interface. */
  openWiredTls?(host: string, port: number, timeoutMs: number, certificateSha256: string): Promise<string>;
  request(handle: string, payloadBase64: string, timeoutMs: number, framing?: "modbus_tcp" | "idle"): Promise<string>;
  close(handle: string): Promise<void>;
}

export interface MobileMqttCredentialsV1 {
  readonly username?: string;
  readonly password?: string;
}

/** Resolves one target-bound credential for a single CONNECT attempt. */
export type MobileMqttCredentialResolverV1 = (
  input: MobileMqttCommandConnectionV1,
) => Promise<MobileMqttCredentialsV1 | undefined>;

export class MobileMqttCommandNativeAdapterError extends Error {
  readonly code: "connection_failed" | "device_offline" | "timeout" | "protocol_error";

  constructor(code: MobileMqttCommandNativeAdapterError["code"], message: string, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
    this.name = "MobileMqttCommandNativeAdapterError";
  }
}

/**
 * Native Mobile MQTT bridge backed by the platform TCP module. Credentials are
 * constructor input from the secure broker, never part of a device profile or
 * an endpoint URI. TLS requires a profile-provided certificate digest and a
 * native socket implementation that enforces that digest during the handshake.
 */
export class NativeMobileMqttCommandAdapter implements MobileMqttCommandAdapter {
  readonly #api: MobileMqttTcpSocketApi;
  readonly #credentials: MobileMqttCredentialsV1;
  readonly #credentialResolver?: MobileMqttCredentialResolverV1;
  readonly #clientId: string;
  readonly #timeoutMs: number;
  readonly #now: () => string;
  #handle?: string;
  #packetId = 1;
  #connection?: MobileMqttCommandConnectionV1;
  #subscriptionTopic?: string;
  #pendingPublishes: PendingMqttPublish[] = [];
  #credentialDeliveryConsumed = false;

  constructor(options: {
    readonly api: MobileMqttTcpSocketApi;
    readonly clientId: string;
    readonly credentials?: MobileMqttCredentialsV1;
    readonly resolveCredentials?: MobileMqttCredentialResolverV1;
    readonly timeoutMs?: number;
    readonly now?: () => string;
  }) {
    if (!options.clientId.trim() || options.clientId.length > 128) {
      throw new MobileMqttCommandNativeAdapterError("protocol_error", "MQTT client id is invalid");
    }
    this.#api = options.api;
    this.#credentials = options.credentials ?? {};
    this.#credentialResolver = options.resolveCredentials;
    this.#clientId = options.clientId;
    this.#timeoutMs = options.timeoutMs ?? 10_000;
    this.#now = options.now ?? (() => new Date().toISOString());
  }

  async connect(input: MobileMqttCommandConnectionV1): Promise<{ readonly connectionRevision: string; readonly profileRevision: string }> {
    const endpoint = parseEndpoint(input.endpointRef);
    const certificateSha256 = input.profile.tlsCertificateSha256;
    if (endpoint.tls && !certificateSha256) {
      throw new MobileMqttCommandNativeAdapterError("connection_failed", "MQTT TLS requires a certificate SHA-256 pin");
    }
    if (!endpoint.tls && certificateSha256) {
      throw new MobileMqttCommandNativeAdapterError("protocol_error", "MQTT certificate pin requires an mqtts endpoint");
    }
    if (this.#handle) await this.disconnect(input);
    try {
      // Resolve before opening the broker socket so a denied, stale, or
      // expired lease cannot create a network connection.
      let credentials = this.#credentials;
      if (this.#credentialResolver) {
        if (this.#credentialDeliveryConsumed) {
          throw new MobileMqttCommandNativeAdapterError("connection_failed", "MQTT credential delivery lease has already been consumed");
        }
        // Mark before invoking the resolver. A successful remote resolve may
        // still fail while parsing or validating the opaque secret. The lease
        // must not be fetched again after any one-shot attempt.
        this.#credentialDeliveryConsumed = true;
        try {
          credentials = await this.#credentialResolver(input) ?? {};
        } catch (error) {
          throw new MobileMqttCommandNativeAdapterError("connection_failed", "MQTT credential delivery failed", { cause: error });
        }
      }
      const handle = await openSocket(this.#api, input.transport, endpoint.host, endpoint.port, this.#timeoutMs, certificateSha256);
      this.#handle = handle;
      this.#connection = input;
      this.#subscriptionTopic = undefined;
      this.#pendingPublishes = [];
      // The resolved material is deliberately local to this CONNECT attempt.
      // It is never copied into the task binding, journal, or adapter state.
      const response = await this.request(encodeConnect(this.#clientId, credentials), this.#timeoutMs);
      const packets = decodePackets(response);
      const connack = packets.find((packet) => packet.kind === "connack");
      if (!connack || connack.returnCode !== 0) {
        throw new MobileMqttCommandNativeAdapterError("connection_failed", `MQTT broker rejected CONNECT (${connack?.returnCode ?? "missing"})`);
      }
      return { connectionRevision: input.connectionRevision, profileRevision: input.profile.profileRevision };
    } catch (error) {
      const handle = this.#handle;
      this.#handle = undefined;
      this.#connection = undefined;
      if (handle) {
        try { await this.#api.close(handle); } catch { /* preserve the CONNECT failure */ }
      }
      if (error instanceof MobileMqttCommandNativeAdapterError) throw error;
      throw new MobileMqttCommandNativeAdapterError("connection_failed", errorMessage(error), { cause: error });
    }
  }

  async disconnect(_input: MobileMqttCommandConnectionV1): Promise<void> {
    const handle = this.#handle;
    this.#handle = undefined;
    this.#connection = undefined;
    this.#subscriptionTopic = undefined;
    this.#pendingPublishes = [];
    if (!handle) return;
    try { await this.#api.close(handle); }
    catch (error) { throw new MobileMqttCommandNativeAdapterError("connection_failed", errorMessage(error), { cause: error }); }
  }

  async publish(input: MobileMqttCommandPublishInputV1): Promise<MqttDeviceCommandPublishReceiptV1> {
    this.assertConnection(input);
    await this.ensureObservationSubscription(this.#connection!.profile.stateTopic, this.#timeoutMs);
    const packetId = this.nextPacketId();
    const response = await this.request(encodePublish(input.topic, JSON.stringify(input.payload), packetId), this.#timeoutMs);
    const packets = decodePackets(response);
    this.enqueuePublishes(packets);
    const ack = packets.find((packet) => packet.kind === "puback" && packet.packetId === packetId);
    if (!ack) throw new MobileMqttCommandNativeAdapterError("protocol_error", "MQTT broker did not acknowledge the command publish");
    return { status: "published", publishedAt: this.#now() };
  }

  async waitForObservation(input: MobileMqttCommandObservationInputV1): Promise<MqttDeviceCommandObservationV1 | undefined> {
    this.assertConnection(input);
    await this.ensureObservationSubscription(input.topic, this.remainingTimeout(input.deadlineAt));
    while (Date.parse(this.#now()) <= Date.parse(input.deadlineAt)) {
      const observation = this.consumeObservation(input);
      if (observation) return observation;
      const remaining = this.remainingTimeout(input.deadlineAt);
      if (remaining <= 0) break;
      const response = await this.request(encodePing(), remaining);
      this.enqueuePublishes(decodePackets(response));
    }
    return undefined;
  }

  private async ensureObservationSubscription(topic: string, timeoutMs: number): Promise<void> {
    if (this.#subscriptionTopic === topic) return;
    const subscriptionId = this.nextPacketId();
    const response = await this.request(encodeSubscribe(topic, subscriptionId), timeoutMs);
    const packets = decodePackets(response);
    this.enqueuePublishes(packets);
    const ack = packets.find((packet): packet is Extract<MqttPacket, { readonly kind: "suback" }> =>
      packet.kind === "suback" && packet.packetId === subscriptionId);
    if (!ack) throw new MobileMqttCommandNativeAdapterError("protocol_error", "MQTT broker did not acknowledge the state subscription");
    if (ack.returnCode === 0x80) throw new MobileMqttCommandNativeAdapterError("connection_failed", "MQTT broker rejected the state subscription");
    this.#subscriptionTopic = topic;
  }

  private enqueuePublishes(packets: readonly MqttPacket[]): void {
    const receivedAt = this.#now();
    for (const packet of packets) {
      if (packet.kind === "publish") this.#pendingPublishes.push({ packet, receivedAt });
    }
  }

  private consumeObservation(input: MobileMqttCommandObservationInputV1): MqttDeviceCommandObservationV1 | undefined {
    for (let index = 0; index < this.#pendingPublishes.length; index += 1) {
      const pending = this.#pendingPublishes[index]!;
      if (pending.packet.topic !== input.topic) continue;
      this.#pendingPublishes.splice(index, 1);
      index -= 1;
      if (pending.packet.retain || Date.parse(pending.receivedAt) <= Date.parse(input.afterObservedAt)) continue;
      const payload = parseJsonPayload(pending.packet.payload);
      if (payload === undefined) continue;
      return {
        eventId: `mobile-mqtt:${stableId(input.topic, pending.packet.payload, pending.receivedAt)}`,
        targetDeviceId: input.targetDeviceId,
        topic: input.topic,
        observedAt: pending.receivedAt,
        receivedAt: pending.receivedAt,
        payload,
      };
    }
    return undefined;
  }

  private assertConnection(input: MobileMqttCommandConnectionV1): void {
    if (!this.#handle || !this.#connection) throw new MobileMqttCommandNativeAdapterError("device_offline", "MQTT connection is not open");
    if (!sameConnection(this.#connection, input)) throw new MobileMqttCommandNativeAdapterError("protocol_error", "MQTT binding changed while the native connection was open");
  }

  private async request(payload: Uint8Array, timeoutMs: number): Promise<Uint8Array> {
    const handle = this.#handle;
    if (!handle) throw new MobileMqttCommandNativeAdapterError("device_offline", "MQTT connection is not open");
    try {
      const encoded = await this.#api.request(handle, encodeBase64(payload), timeoutMs, "idle");
      return decodeBase64(encoded);
    } catch (error) {
      throw new MobileMqttCommandNativeAdapterError(
        isWiredTransportFailure(errorMessage(error)) ? "connection_failed" : "timeout",
        errorMessage(error), { cause: error },
      );
    }
  }

  private nextPacketId(): number {
    this.#packetId = this.#packetId >= 65_535 ? 1 : this.#packetId + 1;
    return this.#packetId;
  }

  private remainingTimeout(deadlineAt: string): number {
    return Math.max(100, Math.min(this.#timeoutMs, Date.parse(deadlineAt) - Date.now()));
  }
}

function parseEndpoint(endpointRef: string): { readonly host: string; readonly port: number; readonly tls: boolean } {
  let parsed: URL;
  try { parsed = new URL(endpointRef); } catch (error) { throw new MobileMqttCommandNativeAdapterError("protocol_error", "MQTT endpoint is invalid", { cause: error }); }
  if (parsed.protocol !== "mqtt:" && parsed.protocol !== "mqtts:" || !parsed.hostname || parsed.username || parsed.password
    || parsed.pathname !== "" && parsed.pathname !== "/" || parsed.search || parsed.hash) {
    throw new MobileMqttCommandNativeAdapterError("protocol_error", "MQTT endpoint must omit credentials and paths");
  }
  const port = parsed.port ? Number(parsed.port) : parsed.protocol === "mqtts:" ? 8883 : 1883;
  if (!Number.isSafeInteger(port) || port < 1 || port > 65_535) throw new MobileMqttCommandNativeAdapterError("protocol_error", "MQTT endpoint port is invalid");
  return { host: parsed.hostname, port, tls: parsed.protocol === "mqtts:" };
}

function encodeConnect(clientId: string, credentials: MobileMqttCredentialsV1): Uint8Array {
  const username = credentials.username;
  const password = credentials.password;
  if (password !== undefined && username === undefined) throw new MobileMqttCommandNativeAdapterError("protocol_error", "MQTT password requires a username");
  const flags = 0x02 | (username === undefined ? 0 : 0x80) | (password === undefined ? 0 : 0x40);
  const body = concat([utf8("MQTT"), Uint8Array.of(4, flags, 0, 30), utf8(clientId), ...(username === undefined ? [] : [utf8(username)]), ...(password === undefined ? [] : [utf8(password)])]);
  return mqttPacket(0x10, body);
}

function encodePublish(topic: string, payload: string, packetId: number): Uint8Array {
  return mqttPacket(0x32, concat([utf8(topic), Uint8Array.of(packetId >> 8, packetId & 0xff), new TextEncoder().encode(payload)]));
}

function encodeSubscribe(topic: string, packetId: number): Uint8Array {
  return mqttPacket(0x82, concat([Uint8Array.of(packetId >> 8, packetId & 0xff), utf8(topic), Uint8Array.of(0)]));
}

function encodePing(): Uint8Array { return Uint8Array.of(0xc0, 0); }

type MqttPacket =
  | { readonly kind: "connack"; readonly returnCode: number }
  | { readonly kind: "puback"; readonly packetId: number }
  | { readonly kind: "suback"; readonly packetId: number; readonly returnCode: number }
  | { readonly kind: "publish"; readonly topic: string; readonly payload: string; readonly retain: boolean };

interface PendingMqttPublish {
  readonly packet: Extract<MqttPacket, { readonly kind: "publish" }>;
  readonly receivedAt: string;
}

function decodePackets(bytes: Uint8Array): readonly MqttPacket[] {
  const packets: MqttPacket[] = [];
  let offset = 0;
  while (offset < bytes.length) {
    if (offset + 2 > bytes.length) throw new MobileMqttCommandNativeAdapterError("protocol_error", "MQTT packet header is incomplete");
    const header = bytes[offset++]!;
    const decoded = decodeRemainingLength(bytes, offset);
    offset = decoded.offset;
    if (offset + decoded.length > bytes.length) throw new MobileMqttCommandNativeAdapterError("protocol_error", "MQTT packet body is incomplete");
    const body = bytes.slice(offset, offset + decoded.length);
    offset += decoded.length;
    const type = header >> 4;
    if (type === 2 && body.length >= 2) packets.push({ kind: "connack", returnCode: body[1]! });
    else if (type === 4 && body.length >= 2) packets.push({ kind: "puback", packetId: (body[0]! << 8) | body[1]! });
    else if (type === 9 && body.length >= 3) packets.push({ kind: "suback", packetId: (body[0]! << 8) | body[1]!, returnCode: body[2]! });
    else if (type === 3) packets.push(decodePublishPacket(header, body));
  }
  return packets;
}

function decodePublishPacket(header: number, body: Uint8Array): MqttPacket {
  const qos = (header >> 1) & 3;
  const topicLength = (body[0]! << 8) | body[1]!;
  if (topicLength < 1 || body.length < topicLength + 2) throw new MobileMqttCommandNativeAdapterError("protocol_error", "MQTT PUBLISH topic is incomplete");
  const topic = new TextDecoder().decode(body.slice(2, topicLength + 2));
  const packetOffset = qos === 0 ? topicLength + 2 : topicLength + 4;
  if (qos > 0 && body.length < packetOffset) throw new MobileMqttCommandNativeAdapterError("protocol_error", "MQTT PUBLISH packet id is incomplete");
  return { kind: "publish", topic, payload: new TextDecoder().decode(body.slice(packetOffset)), retain: (header & 0x01) !== 0 };
}

function mqttPacket(header: number, body: Uint8Array): Uint8Array {
  const length: number[] = [];
  let value = body.length;
  do { let digit = value % 128; value = Math.floor(value / 128); if (value > 0) digit |= 128; length.push(digit); } while (value > 0);
  return concat([Uint8Array.of(header), Uint8Array.from(length), body]);
}

function decodeRemainingLength(bytes: Uint8Array, offset: number): { readonly offset: number; readonly length: number } {
  let multiplier = 1;
  let value = 0;
  for (let index = 0; index < 4; index += 1) {
    if (offset >= bytes.length) throw new MobileMqttCommandNativeAdapterError("protocol_error", "MQTT remaining length is incomplete");
    const digit = bytes[offset++]!;
    value += (digit & 127) * multiplier;
    if ((digit & 128) === 0) return { offset, length: value };
    multiplier *= 128;
  }
  throw new MobileMqttCommandNativeAdapterError("protocol_error", "MQTT remaining length is invalid");
}

function utf8(value: string): Uint8Array {
  const bytes = new TextEncoder().encode(value);
  if (bytes.length > 65_535 || value.includes("\u0000")) throw new MobileMqttCommandNativeAdapterError("protocol_error", "MQTT UTF-8 field is invalid");
  return concat([Uint8Array.of(bytes.length >> 8, bytes.length & 0xff), bytes]);
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const output = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) { output.set(part, offset); offset += part.length; }
  return output;
}

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function encodeBase64(bytes: Uint8Array): string {
  let output = "";
  for (let offset = 0; offset < bytes.length; offset += 3) {
    const a = bytes[offset]!; const b = bytes[offset + 1]; const c = bytes[offset + 2];
    output += BASE64[a >> 2]; output += BASE64[((a & 3) << 4) | ((b ?? 0) >> 4)];
    output += b === undefined ? "=" : BASE64[((b & 15) << 2) | ((c ?? 0) >> 6)]; output += c === undefined ? "=" : BASE64[c & 63];
  }
  return output;
}

function decodeBase64(value: string): Uint8Array {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(value) || value.length % 4 !== 0) throw new MobileMqttCommandNativeAdapterError("protocol_error", "native MQTT response is not canonical Base64");
  const bytes: number[] = [];
  for (let offset = 0; offset < value.length; offset += 4) {
    const a = BASE64.indexOf(value[offset]!); const b = BASE64.indexOf(value[offset + 1]!); const c = value[offset + 2] === "=" ? 0 : BASE64.indexOf(value[offset + 2]!); const d = value[offset + 3] === "=" ? 0 : BASE64.indexOf(value[offset + 3]!);
    if (a < 0 || b < 0 || c < 0 || d < 0) throw new MobileMqttCommandNativeAdapterError("protocol_error", "native MQTT response has invalid Base64");
    bytes.push((a << 2) | (b >> 4)); if (value[offset + 2] !== "=") bytes.push(((b & 15) << 4) | (c >> 2)); if (value[offset + 3] !== "=") bytes.push(((c & 3) << 6) | d);
  }
  const decoded = Uint8Array.from(bytes);
  if (encodeBase64(decoded) !== value) throw new MobileMqttCommandNativeAdapterError("protocol_error", "native MQTT response is not canonical Base64");
  return decoded;
}

function parseJsonPayload(value: string): import("@ling-stack/contracts").JsonValue | undefined {
  try {
    const parsed: unknown = JSON.parse(value);
    return isJsonValue(parsed) ? parsed : undefined;
  } catch { return undefined; }
}

function isJsonValue(value: unknown): value is import("@ling-stack/contracts").JsonValue {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJsonValue);
  return typeof value === "object" && value !== null && Object.values(value).every(isJsonValue);
}

function stableId(topic: string, payload: string, receivedAt: string): string {
  let hash = 2_166_136_261;
  for (const byte of new TextEncoder().encode(`${topic}:${payload}:${receivedAt}`)) hash = Math.imul(hash ^ byte, 16_777_619) >>> 0;
  return hash.toString(16).padStart(8, "0");
}

function sameConnection(left: MobileMqttCommandConnectionV1, right: MobileMqttCommandConnectionV1): boolean {
  const a: MobileMqttProfileV1 = left.profile;
  const b: MobileMqttProfileV1 = right.profile;
  return left.transport === right.transport && left.targetDeviceId === right.targetDeviceId && left.ownerId === right.ownerId && left.endpointRef === right.endpointRef
    && left.connectionRevision === right.connectionRevision && a.capabilityId === b.capabilityId && a.commandTopic === b.commandTopic
    && a.stateTopic === b.stateTopic && a.commandValuePath === b.commandValuePath && a.stateValuePath === b.stateValuePath
    && a.profileRevision === b.profileRevision && a.freshnessTtlMs === b.freshnessTtlMs && a.timeoutMs === b.timeoutMs
    && a.tlsCertificateSha256 === b.tlsCertificateSha256;
}

function errorMessage(error: unknown): string { return error instanceof Error ? error.message : String(error); }

async function openSocket(
  api: MobileMqttTcpSocketApi,
  transport: MobileMqttCommandConnectionV1["transport"],
  host: string,
  port: number,
  timeoutMs: number,
  certificateSha256?: string,
): Promise<string> {
  if (certificateSha256) {
    if (transport === "lan") {
      if (!api.openTls) throw new Error("Pinned TLS native TCP transport is unavailable");
      return api.openTls(host, port, timeoutMs, certificateSha256);
    }
    if (!api.openWiredTls) throw new Error("USB Ethernet pinned TLS native TCP transport is unavailable");
    return api.openWiredTls(host, port, timeoutMs, certificateSha256);
  }
  if (transport === "lan") return api.open(host, port, timeoutMs);
  if (!api.openWired) throw new Error("USB Ethernet native TCP transport is unavailable");
  return api.openWired(host, port, timeoutMs);
}

function isWiredTransportFailure(message: string): boolean {
  return message.includes("wired_network_lost") || message.includes("wired_interface_");
}
