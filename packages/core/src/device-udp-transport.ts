import { createSocket, type RemoteInfo, type Socket } from "node:dgram";

import {
  isHardwareProtocolUdpConnectionProfileV1,
  type HardwareProtocolUdpConnectionProfileV1,
} from "@ling-stack/contracts";

export type HardwareProtocolUdpTransportErrorCodeV1 =
  | "invalid_profile"
  | "connect_timeout"
  | "connection_failed"
  | "connection_closed"
  | "not_connected"
  | "request_timeout"
  | "send_failed"
  | "protocol_error"
  | "response_mismatch"
  | "busy";

export class HardwareProtocolUdpTransportError extends Error {
  constructor(readonly code: HardwareProtocolUdpTransportErrorCodeV1, message: string) {
    super(message);
    this.name = "HardwareProtocolUdpTransportError";
  }
}

export interface HardwareProtocolUdpFrameEventV1 {
  readonly direction: "request" | "response";
  readonly bytes: Uint8Array;
  readonly capturedAt: string;
}

export interface HardwareProtocolUdpExchangeResultV1<T> {
  readonly bytes: Uint8Array;
  readonly decoded: T;
}

export interface HardwareProtocolUdpExchangeInputV1<T> {
  readonly request: Uint8Array;
  readonly decode: (bytes: Uint8Array) => T;
  readonly matches: (decoded: T) => boolean;
}

export interface HardwareProtocolUdpTransportOptionsV1 {
  readonly profile: HardwareProtocolUdpConnectionProfileV1;
  readonly connectTimeoutMs?: number;
  readonly requestTimeoutMs?: number;
  readonly now?: () => string;
  readonly onFrame?: (event: HardwareProtocolUdpFrameEventV1) => void;
}

/** Owns one connected UDP socket and one in-flight request at a time. */
export class HardwareProtocolUdpTransport {
  readonly #profile: HardwareProtocolUdpConnectionProfileV1;
  readonly #connectTimeoutMs: number;
  readonly #requestTimeoutMs: number;
  readonly #now: () => string;
  readonly #onFrame?: HardwareProtocolUdpTransportOptionsV1["onFrame"];
  #socket?: Socket;
  #busy = false;
  #pendingReject?: (error: HardwareProtocolUdpTransportError) => void;

  constructor(options: HardwareProtocolUdpTransportOptionsV1) {
    if (!isHardwareProtocolUdpConnectionProfileV1(options.profile)) {
      throw new HardwareProtocolUdpTransportError("invalid_profile", "UDP connection profile is invalid");
    }
    this.#profile = options.profile;
    this.#connectTimeoutMs = boundedTimeout(options.connectTimeoutMs ?? options.profile.requestTimeoutMs ?? 5_000, "connect timeout");
    this.#requestTimeoutMs = boundedTimeout(options.requestTimeoutMs ?? options.profile.requestTimeoutMs ?? 5_000, "request timeout");
    this.#now = options.now ?? (() => new Date().toISOString());
    this.#onFrame = options.onFrame;
  }

  get connected(): boolean {
    return this.#socket !== undefined;
  }

  async connect(): Promise<void> {
    if (this.connected) return;
    let socket: Socket;
    try {
      socket = createSocket(this.#profile.family ?? "udp4");
    } catch (error) {
      throw new HardwareProtocolUdpTransportError("connection_failed", messageWithCause("UDP socket creation failed", error));
    }
    this.#socket = socket;
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        this.#dropSocket(socket);
        reject(new HardwareProtocolUdpTransportError("connect_timeout", "UDP connection timed out"));
      }, this.#connectTimeoutMs);
      const cleanup = () => {
        clearTimeout(timer);
        socket.off("error", onError);
        socket.off("connect", onConnect);
      };
      const fail = (code: "connection_failed" | "connection_closed", error?: unknown) => {
        if (settled) return;
        settled = true;
        cleanup();
        this.#dropSocket(socket);
        reject(new HardwareProtocolUdpTransportError(code, messageWithCause("UDP connection failed", error)));
      };
      const onError = (error: unknown) => fail("connection_failed", error);
      const onConnect = () => {
        if (settled) return;
        settled = true;
        cleanup();
        socket.on("error", onSocketError);
        resolve();
      };
      const onSocketError = (error: unknown) => {
        const pending = this.#pendingReject;
        this.#pendingReject = undefined;
        this.#dropSocket(socket);
        pending?.(new HardwareProtocolUdpTransportError("connection_failed", messageWithCause("UDP socket failed", error)));
      };
      const onListening = () => {
        if (settled) return;
        socket.connect(this.#profile.port, this.#profile.host, onConnect);
      };
      socket.once("error", onError);
      socket.once("connect", onConnect);
      try {
        if (this.#profile.localPort !== undefined || this.#profile.localAddress !== undefined) {
          socket.bind({
            port: this.#profile.localPort ?? 0,
            ...(this.#profile.localAddress === undefined ? {} : { address: this.#profile.localAddress }),
          }, onListening);
        } else {
          socket.connect(this.#profile.port, this.#profile.host, onConnect);
        }
      } catch (error) {
        fail("connection_failed", error);
      }
    });
  }

  async exchange<T>(input: HardwareProtocolUdpExchangeInputV1<T>): Promise<HardwareProtocolUdpExchangeResultV1<T>> {
    const socket = this.#socket;
    if (!socket) throw new HardwareProtocolUdpTransportError("not_connected", "UDP socket is not connected");
    if (this.#busy) throw new HardwareProtocolUdpTransportError("busy", "UDP socket already has an active request");
    if (input.request.length === 0 || input.request.length > 65_507) {
      throw new HardwareProtocolUdpTransportError("protocol_error", "UDP request payload is invalid");
    }
    this.#busy = true;
    this.#onFrame?.({ direction: "request", bytes: input.request.slice(), capturedAt: this.#now() });
    try {
      return await new Promise<HardwareProtocolUdpExchangeResultV1<T>>((resolve, reject) => {
        let settled = false;
        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          cleanup();
          this.#pendingReject = undefined;
          this.#dropSocket(socket);
          reject(new HardwareProtocolUdpTransportError("request_timeout", "UDP response timed out"));
        }, this.#requestTimeoutMs);
        const cleanup = () => {
          clearTimeout(timer);
          socket.off("message", onMessage);
        };
        const fail = (error: HardwareProtocolUdpTransportError) => {
          if (settled) return;
          settled = true;
          cleanup();
          this.#pendingReject = undefined;
          reject(error);
        };
        const onMessage = (message: Buffer, _remote: RemoteInfo) => {
          if (settled) return;
          const bytes = new Uint8Array(message);
          this.#onFrame?.({ direction: "response", bytes: bytes.slice(), capturedAt: this.#now() });
          let decoded: T;
          try {
            decoded = input.decode(bytes);
          } catch (error) {
            fail(new HardwareProtocolUdpTransportError("protocol_error", messageWithCause("UDP response could not be decoded", error)));
            this.#dropSocket(socket);
            return;
          }
          let matches = false;
          try {
            matches = input.matches(decoded);
          } catch (error) {
            fail(new HardwareProtocolUdpTransportError("protocol_error", messageWithCause("UDP response matcher failed", error)));
            this.#dropSocket(socket);
            return;
          }
          if (!matches) {
            fail(new HardwareProtocolUdpTransportError("response_mismatch", "UDP response did not match the request"));
            this.#dropSocket(socket);
            return;
          }
          settled = true;
          cleanup();
          this.#pendingReject = undefined;
          resolve({ bytes, decoded });
        };
        this.#pendingReject = fail;
        socket.on("message", onMessage);
        socket.send(input.request, (error) => {
          if (!error || settled) return;
          fail(new HardwareProtocolUdpTransportError("send_failed", messageWithCause("UDP request failed", error)));
          this.#dropSocket(socket);
        });
      });
    } finally {
      this.#busy = false;
    }
  }

  close(): void {
    const socket = this.#socket;
    this.#socket = undefined;
    if (this.#pendingReject) {
      const reject = this.#pendingReject;
      this.#pendingReject = undefined;
      reject(new HardwareProtocolUdpTransportError("connection_closed", "UDP socket closed before response"));
    }
    socket?.close();
  }

  #dropSocket(socket: Socket): void {
    if (this.#socket !== socket) return;
    this.#socket = undefined;
    try {
      socket.close();
    } catch {
      // A socket that failed before bind has no active handle to close.
    }
  }
}

function boundedTimeout(value: number, label: string): number {
  if (!Number.isSafeInteger(value) || value < 1 || value > 120_000) {
    throw new HardwareProtocolUdpTransportError("invalid_profile", `${label} is invalid`);
  }
  return value;
}

function messageWithCause(prefix: string, error: unknown): string {
  const detail = error instanceof Error && error.message ? `: ${error.message}` : "";
  return `${prefix}${detail}`;
}
