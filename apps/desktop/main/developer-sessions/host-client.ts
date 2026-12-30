import {
  parseDeveloperSessionHostCommandV1,
  type DeveloperSessionHostAvailabilityV1,
  type DeveloperSessionHostCommandV1,
  type DeveloperSessionHostResultV1,
} from "@ling-stack/contracts";

const ROOT = "/desktop/developer-session-host";
export interface DeveloperSessionHostDaemonTransport {
  publishAvailability(value: DeveloperSessionHostAvailabilityV1, signal?: AbortSignal): Promise<void>;
  claim(signal?: AbortSignal): Promise<DeveloperSessionHostCommandV1 | undefined>;
  begin(commandId: string, signal?: AbortSignal): Promise<void>;
  complete(result: DeveloperSessionHostResultV1, signal?: AbortSignal): Promise<void>;
}

export class DeveloperSessionHostDaemonClient implements DeveloperSessionHostDaemonTransport {
  private readonly fetchImpl: typeof globalThis.fetch;
  constructor(private readonly options: {
    readonly daemonBaseUrl: string;
    readonly bridgeToken: string;
    readonly daemonAuthToken?: string;
    readonly desktopInstanceId: string;
    readonly generation: number;
    readonly fetch?: typeof globalThis.fetch;
  }) {
    this.fetchImpl = options.fetch ?? globalThis.fetch;
  }
  async publishAvailability(value: DeveloperSessionHostAvailabilityV1, signal?: AbortSignal): Promise<void> { await this.request(`${ROOT}/availability`, value, signal, false); }
  async claim(signal?: AbortSignal): Promise<DeveloperSessionHostCommandV1 | undefined> {
    const value = await this.request(`${ROOT}/commands/claim`, {}, signal, true) as { readonly command?: unknown };
    if (value.command === undefined) return undefined;
    return parseDeveloperSessionHostCommandV1(value.command);
  }
  async begin(commandId: string, signal?: AbortSignal): Promise<void> { await this.request(`${ROOT}/commands/${encodeURIComponent(commandId)}/begin`, {}, signal, true); }
  async complete(result: DeveloperSessionHostResultV1, signal?: AbortSignal): Promise<void> { await this.request(`${ROOT}/commands/${encodeURIComponent(result.id)}/result`, result, signal, true); }
  private async request(path: string, body: unknown, signal: AbortSignal | undefined, withAuthority: boolean): Promise<unknown> {
    const response = await this.fetchImpl(new URL(path, this.options.daemonBaseUrl), {
      method: "POST", headers: {
        "content-type": "application/json",
        "x-ling-desktop-bridge-token": this.options.bridgeToken,
        ...(this.options.daemonAuthToken ? { authorization: `Bearer ${this.options.daemonAuthToken}` } : {}),
        ...(withAuthority ? { "x-ling-host-desktop-instance": this.options.desktopInstanceId, "x-ling-host-generation": String(this.options.generation) } : {}) },
      body: JSON.stringify(body), signal,
    });
    const value = await response.json().catch(() => undefined) as unknown;
    if (!response.ok) throw new Error(`developer_session_host_http_${response.status}`);
    return value;
  }
}
