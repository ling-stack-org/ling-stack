import { randomBytes } from "node:crypto";
import dgram, { type Socket } from "node:dgram";

import {
  decodeCoapFrame,
  encodeCoapRequest,
  type JsonValue,
  type CoapDeviceEventMessageV1,
} from "@ling-stack/contracts";

import type { CoapDeviceEventSourceV1 } from "./device-event-source-runtime.js";

export interface CoapUdpDeviceEventSourceOptionsV1 {
  readonly url: string;
  readonly observeTimeoutMs?: number;
  readonly now?: () => string;
  /** Allows a payload to carry a trusted source timestamp. */
  readonly observedAt?: (payload: JsonValue, receivedAt: string) => string;
}

export type CoapUdpDeviceEventSourceErrorCodeV1 =
  | "invalid_url"
  | "invalid_resource"
  | "invalid_options"
  | "connection_failed"
  | "protocol_error"
  | "timeout"
  | "closed";

export class CoapUdpDeviceEventSourceError extends Error {
  constructor(readonly code: CoapUdpDeviceEventSourceErrorCodeV1, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "CoapUdpDeviceEventSourceError";
  }
}

interface PendingObservation {
  reject: (error: unknown) => void;
  cleanup?: () => void;
  settled: boolean;
}

const closedSockets = new WeakSet<Socket>();

/**
 * CoAP UDP Observe source for event streams. Each observation owns one
 * connected UDP socket, so removing a binding also stops notifications from
 * that endpoint without sharing a native socket or credential state.
 */
export class CoapUdpDeviceEventSource implements CoapDeviceEventSourceV1 {
  readonly #endpoint: { readonly host: string; readonly port: number };
  readonly #timeoutMs: number;
  readonly #now: () => string;
  readonly #observedAt?: (payload: JsonValue, receivedAt: string) => string;
  readonly #sockets = new Set<Socket>();
  readonly #pending = new Set<PendingObservation>();
  #nextMessageId = 1;
  #closed = false;

  constructor(options: CoapUdpDeviceEventSourceOptionsV1) {
    const url = parseCoapUrl(options.url);
    this.#endpoint = { host: url.hostname, port: url.port ? Number(url.port) : 5683 };
    this.#timeoutMs = options.observeTimeoutMs ?? 10_000;
    this.#now = options.now ?? (() => new Date().toISOString());
    this.#observedAt = options.observedAt;
    if (!Number.isSafeInteger(this.#timeoutMs) || this.#timeoutMs <= 0) {
      throw new CoapUdpDeviceEventSourceError("invalid_options", "CoAP Observe timeout is invalid");
    }
  }

  observe(resourcePath: string, onMessage: (message: CoapDeviceEventMessageV1) => void): Promise<() => void> {
    this.assertOpen();
    validateResourcePath(resourcePath);
    if (typeof onMessage !== "function") {
      return Promise.reject(new CoapUdpDeviceEventSourceError("invalid_options", "CoAP Observe message handler is required"));
    }
    const socket = dgram.createSocket("udp4");
    this.#sockets.add(socket);
    const pending: PendingObservation = { reject: () => undefined, settled: false };
    this.#pending.add(pending);
    let timer: NodeJS.Timeout | undefined;
    let active = true;
    let registered = false;
    let socketClosed = false;
    const messageId = this.nextMessageId();
    const token = randomBytes(4);
    const request = Buffer.from(encodeCoapRequest({
      messageId,
      token,
      method: "get",
      path: resourcePath,
      confirmable: true,
      observe: 0,
    }));

    const cleanup = (): void => {
      if (timer) clearTimeout(timer);
      timer = undefined;
      this.#pending.delete(pending);
      this.#sockets.delete(socket);
      if (!socketClosed) {
        socketClosed = true;
        closeSocket(socket);
      }
    };
    pending.cleanup = cleanup;
    const unsubscribe = (): void => {
      if (!active) return;
      active = false;
      if (!registered || socketClosed) {
        cleanup();
        return;
      }
      const cancel = Buffer.from(encodeCoapRequest({
        messageId: this.nextMessageId(),
        token,
        method: "get",
        path: resourcePath,
        confirmable: true,
      }));
      try {
        socket.send(cancel, () => cleanup());
      } catch {
        cleanup();
      }
    };
    const fail = (error: CoapUdpDeviceEventSourceError): void => {
      if (pending.settled) {
        cleanup();
        return;
      }
      pending.settled = true;
      cleanup();
      pending.reject(error);
    };

    return new Promise<() => void>((resolve, reject) => {
      pending.reject = reject;
      socket.on("error", (error) => {
        fail(new CoapUdpDeviceEventSourceError("connection_failed", "CoAP UDP socket failed", { cause: error }));
      });
      socket.on("message", (bytes: Buffer) => {
        if (!active || this.#closed || closedSockets.has(socket)) return;
        let decoded: ReturnType<typeof decodeCoapFrame>;
        try {
          decoded = decodeCoapFrame(new Uint8Array(bytes), "rx");
        } catch (error) {
          fail(new CoapUdpDeviceEventSourceError("protocol_error", "CoAP response could not be decoded", { cause: error }));
          return;
        }
        const fields = decoded.fields;
        if (!decoded.checksumValid || (decoded.messageType !== "coap_response" && decoded.messageType !== "coap_error_response")) {
          fail(new CoapUdpDeviceEventSourceError("protocol_error", "CoAP Observe response is invalid"));
          return;
        }
        if (fields.tokenHex !== bytesToHex(token) || fields.messageId === undefined) {
          return;
        }
        if (fields.type === "con") sendAck(socket, Number(fields.messageId));
        if (decoded.messageType === "coap_error_response" || typeof fields.observe !== "number") {
          fail(new CoapUdpDeviceEventSourceError("protocol_error", "CoAP Observe response has no usable Observe value"));
          return;
        }
        const receivedAt = this.#now();
        const payload = decodePayload(typeof fields.payloadBase64 === "string" ? fields.payloadBase64 : undefined);
        const observedAt = this.#observedAt?.(payload, receivedAt) ?? receivedAt;
        const observedAtMs = Date.parse(observedAt);
        const receivedAtMs = Date.parse(receivedAt);
        if (!Number.isFinite(observedAtMs) || !Number.isFinite(receivedAtMs) || observedAtMs > receivedAtMs) {
          fail(new CoapUdpDeviceEventSourceError("protocol_error", "CoAP observation timestamp is invalid"));
          return;
        }
        const message: CoapDeviceEventMessageV1 = {
          transport: "coap",
          resourcePath,
          payload,
          observedAt,
          receivedAt,
          observeSequence: fields.observe,
        };
        try {
          onMessage(message);
        } catch (error) {
          fail(new CoapUdpDeviceEventSourceError("protocol_error", "CoAP observation handler failed", { cause: error }));
          return;
        }
        if (!registered) {
          registered = true;
          pending.settled = true;
          this.#pending.delete(pending);
          if (timer) clearTimeout(timer);
          timer = undefined;
          resolve(unsubscribe);
        }
      });
      socket.connect(this.#endpoint.port, this.#endpoint.host, () => {
        if (!active) return;
        socket.send(request, (error) => {
          if (error) {
            fail(new CoapUdpDeviceEventSourceError("connection_failed", "CoAP Observe request could not be sent", { cause: error }));
            return;
          }
          if (!active || registered) return;
          timer = setTimeout(() => fail(new CoapUdpDeviceEventSourceError("timeout", "CoAP Observe registration timed out")), this.#timeoutMs);
        });
      });
    });
  }

  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    const error = new CoapUdpDeviceEventSourceError("closed", "CoAP event source is closed");
    for (const pending of this.#pending) {
      if (!pending.settled) {
        pending.settled = true;
        pending.reject(error);
      }
      pending.cleanup?.();
    }
    this.#pending.clear();
    for (const socket of this.#sockets) closeSocket(socket);
    this.#sockets.clear();
  }

  private nextMessageId(): number {
    const messageId = this.#nextMessageId;
    this.#nextMessageId = messageId >= 0xffff ? 1 : messageId + 1;
    return messageId;
  }

  private assertOpen(): void {
    if (this.#closed) throw new CoapUdpDeviceEventSourceError("closed", "CoAP event source is closed");
  }
}

function parseCoapUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new CoapUdpDeviceEventSourceError("invalid_url", "CoAP URL is invalid");
  }
  if (url.protocol !== "coap:" || !url.hostname || url.username || url.password || url.hash) {
    throw new CoapUdpDeviceEventSourceError("invalid_url", "CoAP URL must use coap UDP without credentials or fragments");
  }
  return url;
}

function validateResourcePath(resourcePath: string): void {
  if (typeof resourcePath !== "string" || !resourcePath.startsWith("/") || resourcePath.length > 1024 || /[\u0000-\u001f\u007f]/u.test(resourcePath)) {
    throw new CoapUdpDeviceEventSourceError("invalid_resource", "CoAP resource path is invalid");
  }
}

function decodePayload(payloadBase64: string | undefined): JsonValue {
  if (!payloadBase64) return null;
  const text = Buffer.from(payloadBase64, "base64").toString("utf8");
  try {
    return JSON.parse(text) as JsonValue;
  } catch {
    return text;
  }
}

function closeSocket(socket: Socket): void {
  if (closedSockets.has(socket)) return;
  closedSockets.add(socket);
  try {
    socket.close();
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ERR_SOCKET_DGRAM_NOT_RUNNING") return;
    throw error;
  }
}

function sendAck(socket: Socket, messageId: number): void {
  if (!Number.isSafeInteger(messageId) || messageId < 0 || messageId > 0xffff) return;
  try {
    socket.send(Buffer.from([0x60, 0x00, messageId >> 8, messageId & 0xff]));
  } catch {
    // The observation may have been closed between receiving a CON notification and ACK.
  }
}

function bytesToHex(bytes: Uint8Array): string {
  return [...bytes].map(value => value.toString(16).padStart(2, "0")).join("");
}
