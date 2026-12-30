import type { LingServerControlClientChannelV1, LingServerRelayEventV1 } from "./ling-server-control-client.js";

const maxFrameBytes = 256 * 1024;
type AcceptControlEvent = (value: unknown, request: unknown) => boolean | Error;

export class LingServerWebSocketChannel implements LingServerControlClientChannelV1 {
  readonly #socket: WebSocket;
  readonly #listeners = new Set<{ event(value: LingServerRelayEventV1): void; disconnected?(failure: Error): void }>();
  readonly #timeoutMs: number;
  #failure?: Error;
  #awaiting = false;
  #pendingRequest?: unknown;
  #buffer?: { value: unknown };
  #reader?: { resolve(value: unknown): void; reject(error: Error): void };
  #timer?: ReturnType<typeof setTimeout>;
  #removeAbortListener?: () => void;

  private constructor(socket: WebSocket, timeoutMs: number, acceptEvent: AcceptControlEvent) {
    this.#socket = socket;
    this.#timeoutMs = timeoutMs;
    socket.addEventListener("close", () => this.fail(new Error("Ling Server WebSocket closed")));
    socket.addEventListener("error", () => this.fail(new Error("Ling Server WebSocket failed")));
    socket.addEventListener("message", event => {
      if (this.#failure) return;
      if (typeof event.data !== "string"
        || event.data.length > maxFrameBytes || new TextEncoder().encode(event.data).byteLength > maxFrameBytes) {
        this.fail(new Error("Unexpected Ling Server WebSocket frame"));
        return;
      }
      let value: unknown;
      try {
        value = JSON.parse(event.data);
        const eventResult = acceptEvent(value, this.#pendingRequest);
        if (eventResult instanceof Error) return this.fail(eventResult);
        if (eventResult) return;
      } catch (cause) {
        this.fail(new Error("Invalid Ling Server WebSocket event", { cause }));
        return;
      }
      if (!this.#awaiting || this.#buffer) {
        this.fail(new Error("Unexpected Ling Server WebSocket response"));
        return;
      }
      this.#pendingRequest = undefined;
      clearTimeout(this.#timer);
      if (this.#reader) {
        const { resolve } = this.#reader;
        this.#reader = undefined;
        this.#awaiting = false;
        resolve(value);
      } else {
        this.#buffer = { value };
      }
    });
  }

  static async open(
    url: string,
    acceptEvent: AcceptControlEvent,
    createSocket = (address: string) => new WebSocket(address),
    timeoutMs = 10_000,
    signal?: AbortSignal,
  ): Promise<LingServerWebSocketChannel> {
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120_000) throw new Error("Invalid Ling Server WebSocket timeout");
    signal?.throwIfAborted();
    const socket = createSocket(url);
    const channel = new LingServerWebSocketChannel(socket, timeoutMs, acceptEvent);
    await new Promise<void>((resolve, reject) => {
      const settle = (error?: Error) => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", cancelled);
        socket.removeEventListener("open", opened);
        socket.removeEventListener("close", failed);
        socket.removeEventListener("error", failed);
        if (error) { channel.fail(error); reject(error); } else { resolve(); }
      };
      const opened = () => settle();
      const cancelled = () => settle(new Error("Ling Server connection cancelled"));
      const failed = () => settle(new Error("Ling Server TLS WebSocket connection failed"));
      const timer = setTimeout(() => settle(new Error("Ling Server TLS WebSocket connection timed out")), timeoutMs);
      socket.addEventListener("open", opened);
      socket.addEventListener("close", failed);
      socket.addEventListener("error", failed);
      signal?.addEventListener("abort", cancelled, { once: true });
      if (signal?.aborted) cancelled();
    });
    if (signal) {
      const cancel = () => channel.fail(new Error("Ling Server connection cancelled"));
      if (signal.aborted) cancel();
      channel.assertOpen();
      signal.addEventListener("abort", cancel, { once: true });
      channel.#removeAbortListener = () => signal.removeEventListener("abort", cancel);
    }
    return channel;
  }

  onRelayEvent(event: (value: LingServerRelayEventV1) => void, disconnected?: (failure: Error) => void): () => void {
    this.assertOpen();
    const listener = { event, disconnected };
    this.#listeners.add(listener);
    return () => { this.#listeners.delete(listener); };
  }

  publishRelayEvent(value: LingServerRelayEventV1): void {
    for (const listener of this.#listeners) listener.event(value);
  }

  assertOpen(): void {
    if (this.#failure) throw this.#failure;
  }

  async send(message: unknown): Promise<void> {
    this.assertOpen();
    if (this.#awaiting) throw new Error("Ling Server WebSocket already awaits a response");
    const encoded = JSON.stringify(message);
    if (new TextEncoder().encode(encoded).byteLength > maxFrameBytes) throw new Error("Ling Server control request exceeds the frame limit");
    this.#awaiting = true;
    this.#pendingRequest = message;
    this.#timer = setTimeout(() => this.fail(new Error("Ling Server WebSocket response timed out")), this.#timeoutMs);
    try { this.#socket.send(encoded); }
    catch (cause) { const error = new Error("Ling Server WebSocket send failed", { cause }); this.fail(error); throw error; }
  }

  async receive(): Promise<unknown> {
    if (this.#failure) throw this.#failure;
    if (!this.#awaiting || this.#reader) throw new Error("Ling Server WebSocket has no available response");
    if (this.#buffer) {
      const { value } = this.#buffer;
      this.#buffer = undefined;
      this.#awaiting = false;
      return value;
    }
    return new Promise((resolve, reject) => { this.#reader = { resolve, reject }; });
  }

  async close(): Promise<void> { this.fail(new Error("Ling Server WebSocket closed")); }

  private fail(error: Error): void {
    if (this.#failure) return;
    this.#failure = error;
    this.#removeAbortListener?.();
    this.#pendingRequest = undefined;
    clearTimeout(this.#timer);
    this.#reader?.reject(error);
    this.#reader = undefined;
    this.#buffer = undefined;
    if (this.#socket.readyState < 2) this.#socket.close();
    for (const listener of this.#listeners) listener.disconnected?.(error);
    this.#listeners.clear();
  }
}
