import { REMOTE_PROTOCOL_LIMITS } from "@ling-stack/contracts";
import type { openPairedWebRtcDataChannelV1 } from "@ling-stack/remote-protocol";
import type { RemoteWebSocketLike } from "./types.js";

type DirectRoute = Awaited<ReturnType<typeof openPairedWebRtcDataChannelV1>>;

export class WebRtcTransportError extends Error {}

export function webRtcSessionSocket(route: DirectRoute): RemoteWebSocketLike {
  return {
    get readyState() { return route.channel.readyState === "open" ? 1 : 3; },
    send: data => route.channel.send(data),
    close: () => route.close(),
    addEventListener: (type, listener) => {
      if (type === "close") route.channel.addEventListener(type, () => (listener as (event: { reason?: string }) => void)({}));
      else route.channel.addEventListener(type, listener as EventListener);
    },
  };
}

/** Only the idempotent hello can be retried. A proof is specific to one challenge. */
export async function exchangeWebRtcHandshake<T>(
  route: DirectRoute, signal: AbortSignal, request: string, phase: "challenge" | "ready",
  receiveFrame: (raw: string) => T | Promise<T>,
): Promise<T> {
  signal.throwIfAborted();
  const channel = route.channel;
  return await new Promise<T>((resolve, reject) => {
    const retry = phase === "challenge" ? setInterval(send, 250) : undefined;
    const timer = setTimeout(() => fail(new WebRtcTransportError(`WebRTC Gateway ${phase} timed out.`)), 10_000);
    function cleanup() {
      clearTimeout(timer);
      clearInterval(retry);
      signal.removeEventListener("abort", closed);
      channel.removeEventListener("message", receive);
      channel.removeEventListener("close", closed);
      channel.removeEventListener("error", closed);
    }
    function fail(error: unknown) { cleanup(); reject(error); }
    function closed() { fail(new WebRtcTransportError(`WebRTC route closed before Gateway ${phase}.`)); }
    function receive(event: MessageEvent) {
      if (typeof event.data !== "string" || event.data.length > REMOTE_PROTOCOL_LIMITS.maxFrameBytes) {
        fail(new Error("Invalid WebRTC Gateway handshake frame."));
        return;
      }
      cleanup();
      // Install session listeners before the next ordered DataChannel message.
      try { resolve(receiveFrame(event.data)); } catch (error) { reject(error); }
    }
    function send() {
      if (channel.readyState !== "open") return closed();
      try { channel.send(request); } catch (cause) { fail(new WebRtcTransportError("WebRTC send failed", { cause })); }
    }
    signal.addEventListener("abort", closed, { once: true });
    channel.addEventListener("message", receive);
    channel.addEventListener("close", closed);
    channel.addEventListener("error", closed);
    send();
  });
}
