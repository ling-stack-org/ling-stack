import { createConnection, type Socket } from "node:net";

import type { ModbusTcpConnectionProfileV1 } from "@ling-stack/contracts";
import {
  decodeModbusTcpStream,
  encodeModbusTcpRequest,
  matchModbusTcpResponse,
  parseModbusTcpFrame,
  type ModbusTcpFrameV1,
  type ModbusTcpRequestIdentityV1,
} from "./device-modbus-tcp.js";

export type ModbusTcpTransportErrorCodeV1 =
  | "invalid_profile"
  | "connect_timeout"
  | "connection_failed"
  | "connection_closed"
  | "not_connected"
  | "request_timeout"
  | "protocol_error"
  | "response_mismatch"
  | "busy";

export class ModbusTcpTransportError extends Error {
  constructor(readonly code: ModbusTcpTransportErrorCodeV1, message: string) {
    super(message);
    this.name = "ModbusTcpTransportError";
  }
}

export interface ModbusTcpTransportOptionsV1 {
  readonly profile: ModbusTcpConnectionProfileV1;
  readonly connectTimeoutMs?: number;
  readonly requestTimeoutMs?: number;
  readonly onFrame?: (input: {
    readonly direction: "request" | "response";
    readonly bytes: Uint8Array;
    readonly frame: ModbusTcpFrameV1;
  }) => void;
}

/**
 * Daemon-side Modbus TCP socket transport.  It owns only the TCP stream and
 * codec matching; capability, approval and verification decisions remain in
 * the device broker.
 */
export class ModbusTcpSocketTransport {
  readonly #profile: ModbusTcpConnectionProfileV1;
  readonly #connectTimeoutMs: number;
  readonly #requestTimeoutMs: number;
  readonly #onFrame?: ModbusTcpTransportOptionsV1["onFrame"];
  #socket?: Socket;
  #busy = false;

  constructor(options: ModbusTcpTransportOptionsV1) {
    if (!Number.isSafeInteger(options.profile.port) || options.profile.port < 1 || options.profile.port > 65_535
      || !options.profile.host.trim() || !Number.isSafeInteger(options.profile.unitId) || options.profile.unitId < 0 || options.profile.unitId > 255) {
      throw new ModbusTcpTransportError("invalid_profile", "Modbus TCP connection profile is invalid");
    }
    this.#profile = options.profile;
    this.#connectTimeoutMs = boundedTimeout(options.connectTimeoutMs ?? 5_000, "connect timeout");
    this.#requestTimeoutMs = boundedTimeout(options.requestTimeoutMs ?? 5_000, "request timeout");
    this.#onFrame = options.onFrame;
  }

  get connected(): boolean {
    return this.#socket !== undefined && !this.#socket.destroyed;
  }

  async connect(): Promise<void> {
    if (this.connected) return;
    let socket: Socket;
    try {
      socket = createConnection({ host: this.#profile.host, port: this.#profile.port });
    } catch (error) {
      const detail = error instanceof Error && error.message ? `: ${error.message}` : "";
      throw new ModbusTcpTransportError("connection_failed", `Modbus TCP connection failed${detail}`);
    }
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        socket.destroy();
        reject(new ModbusTcpTransportError("connect_timeout", "Modbus TCP connection timed out"));
      }, this.#connectTimeoutMs);
      const cleanup = () => {
        clearTimeout(timer);
        socket.off("connect", onConnect);
        socket.off("error", onError);
        socket.off("close", onClose);
      };
      const fail = (code: "connection_failed" | "connection_closed", error?: unknown) => {
        if (settled) return;
        settled = true;
        cleanup();
        socket.destroy();
        const detail = error instanceof Error && error.message ? `: ${error.message}` : "";
        reject(new ModbusTcpTransportError(code, `Modbus TCP connection failed${detail}`));
      };
      const onConnect = () => {
        if (settled) return;
        settled = true;
        cleanup();
        this.#socket = socket;
        socket.on("error", () => {
          if (this.#socket === socket) this.#socket = undefined;
        });
        socket.on("close", () => {
          if (this.#socket === socket) this.#socket = undefined;
        });
        resolve();
      };
      const onError = (error: unknown) => fail("connection_failed", error);
      const onClose = () => fail("connection_closed");
      socket.once("connect", onConnect);
      socket.once("error", onError);
      socket.once("close", onClose);
    });
  }

  async exchange(request: ModbusTcpRequestIdentityV1 & { readonly data?: Uint8Array }): Promise<ModbusTcpFrameV1> {
    const socket = this.#socket;
    if (!socket || socket.destroyed) throw new ModbusTcpTransportError("not_connected", "Modbus TCP socket is not connected");
    if (this.#busy) throw new ModbusTcpTransportError("busy", "Modbus TCP socket already has an active request");
    this.#busy = true;
    const requestBytes = encodeModbusTcpRequest({ ...request, unitId: request.unitId ?? this.#profile.unitId });
    const encodedRequest = parseModbusTcpFrame(requestBytes);
    if (encodedRequest.status !== "frame") throw new ModbusTcpTransportError("protocol_error", "Encoded Modbus TCP request is incomplete");
    try {
      return await new Promise<ModbusTcpFrameV1>((resolve, reject) => {
        let settled = false;
        let buffer = new Uint8Array();
        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          cleanup();
          socket.destroy();
          this.#socket = undefined;
          reject(new ModbusTcpTransportError("request_timeout", "Modbus TCP response timed out"));
        }, this.#requestTimeoutMs);
        const cleanup = () => {
          clearTimeout(timer);
          socket.off("data", onData);
          socket.off("error", onError);
          socket.off("close", onClose);
        };
        const fail = (error: ModbusTcpTransportError) => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(error);
        };
        const onData = (chunk: Buffer) => {
          if (settled) return;
          const next = new Uint8Array(buffer.length + chunk.length);
          next.set(buffer);
          next.set(chunk, buffer.length);
          buffer = next;
          const decoded = decodeModbusTcpStream(buffer);
          if (decoded.status === "error") {
            fail(new ModbusTcpTransportError("protocol_error", decoded.error?.message ?? "Modbus TCP response is invalid"));
            socket.destroy();
            this.#socket = undefined;
            return;
          }
          const responseBytes = buffer.slice(0, buffer.length - decoded.remainder.length);
          for (const frame of decoded.frames) {
            const match = matchModbusTcpResponse(request, frame);
            if (!match.matched) {
              fail(new ModbusTcpTransportError("response_mismatch", `Modbus TCP response did not match ${match.reason ?? "request"}`));
              socket.destroy();
              this.#socket = undefined;
              return;
            }
            if (settled) return;
            settled = true;
            cleanup();
            this.#onFrame?.({ direction: "response", bytes: responseBytes, frame });
            resolve(frame);
            return;
          }
        };
        const onError = (error: unknown) => {
          const detail = error instanceof Error && error.message ? `: ${error.message}` : "";
          fail(new ModbusTcpTransportError("connection_failed", `Modbus TCP socket failed${detail}`));
          socket.destroy();
          this.#socket = undefined;
        };
        const onClose = () => fail(new ModbusTcpTransportError("connection_closed", "Modbus TCP socket closed before response"));
        socket.on("data", onData);
        socket.once("error", onError);
        socket.once("close", onClose);
        this.#onFrame?.({ direction: "request", bytes: requestBytes, frame: encodedRequest.frame });
        socket.write(requestBytes);
      });
    } finally {
      this.#busy = false;
    }
  }

  close(): void {
    const socket = this.#socket;
    this.#socket = undefined;
    socket?.destroy();
  }
}

function boundedTimeout(value: number, label: string): number {
  if (!Number.isSafeInteger(value) || value < 1 || value > 120_000) {
    throw new ModbusTcpTransportError("invalid_profile", `${label} is invalid`);
  }
  return value;
}
