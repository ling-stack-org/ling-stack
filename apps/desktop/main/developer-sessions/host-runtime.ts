import {
  DEVELOPER_SESSION_HOST_PROTOCOL_V1,
  type DeveloperSessionHostResultV1,
} from "@ling-stack/contracts";
import { DeveloperSessionHostDaemonClient, type DeveloperSessionHostDaemonTransport } from "./host-client.js";

const HEARTBEAT_MS = 4_000;
const MIN_CLAIM_BACKOFF_MS = 250;
const MAX_CLAIM_BACKOFF_MS = 4_000;
export class DeveloperSessionHostRuntime {
  private abortController: AbortController | undefined;
  private claimAbortController: AbortController | undefined;
  private runPromise: Promise<void> | undefined;
  private heartbeat: ReturnType<typeof setInterval> | undefined;
  private client: DeveloperSessionHostDaemonTransport | undefined;
  private generation = 0;
  constructor(private readonly options: {
    readonly daemonBaseUrl: string; readonly bridgeToken: string; readonly desktopInstanceId: string;
    readonly daemonAuthToken?: string;
    readonly authorizeProject: (command: import("@ling-stack/contracts").DeveloperSessionHostCommandV1) => Promise<boolean>;
    readonly approveArtifact: (command: import("@ling-stack/contracts").DeveloperSessionHostCommandV1) => Promise<boolean>;
    readonly daemonClientFactory?: (generation: number) => DeveloperSessionHostDaemonTransport;
    readonly onDiagnostic?: (event: string, details?: Readonly<Record<string, unknown>>) => void;
  }) {}
  async start(): Promise<void> {
    if (this.runPromise) return;
    this.generation = Math.max(this.generation + 1, Date.now());
    this.abortController = new AbortController();
    this.claimAbortController = new AbortController();
    this.client = this.options.daemonClientFactory?.(this.generation) ?? new DeveloperSessionHostDaemonClient({
      daemonBaseUrl: this.options.daemonBaseUrl,
      bridgeToken: this.options.bridgeToken,
      daemonAuthToken: this.options.daemonAuthToken ?? process.env.LING_STACK_AUTH_TOKEN,
      desktopInstanceId: this.options.desktopInstanceId,
      generation: this.generation,
    });
    const claimSignal = this.claimAbortController.signal;
    await this.publishAvailability(claimSignal);
    this.runPromise = this.loop(this.abortController.signal, claimSignal);
    this.heartbeat = setInterval(() => { void this.publishAvailability(this.abortController?.signal); }, HEARTBEAT_MS);
  }
  async stop(): Promise<void> {
    if (!this.runPromise && !this.abortController) return;
    this.heartbeat && clearInterval(this.heartbeat); this.heartbeat = undefined;
    this.claimAbortController?.abort(); this.abortController?.abort();
    await this.runPromise?.catch(() => undefined);
    this.runPromise = undefined; this.claimAbortController = undefined; this.abortController = undefined; this.client = undefined;
  }
  async restart(): Promise<void> {
    await this.stop();
    await this.start();
  }
  private async publishAvailability(signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) return;
    await this.client?.publishAvailability({ protocol: DEVELOPER_SESSION_HOST_PROTOCOL_V1, desktopInstanceId: this.options.desktopInstanceId, generation: this.generation, checkedAt: new Date().toISOString() }, signal).catch(error => this.options.onDiagnostic?.("developer_session_host.availability_failed", { error: error instanceof Error ? error.message : String(error) }));
  }
  private async loop(signal: AbortSignal, claimSignal: AbortSignal): Promise<void> {
    let failureStreak = 0;
    while (!signal.aborted) {
      try {
        const command = await this.client?.claim(claimSignal);
        if (!command || signal.aborted) {
          failureStreak = 0;
          await waitFor(signal, 100);
          continue;
        }
        await this.client?.begin(command.id, signal);
        let approved = false;
        try {
          approved = command.operation === "authorize_project" ? await this.options.authorizeProject(command) : await this.options.approveArtifact(command);
        } catch (error) {
          this.options.onDiagnostic?.("developer_session_host.decision_failed", { error: error instanceof Error ? error.message : String(error) });
        }
        const result: DeveloperSessionHostResultV1 = { protocol: DEVELOPER_SESSION_HOST_PROTOCOL_V1, id: command.id, ok: true, approved };
        await this.client?.complete(result, signal);
        failureStreak = 0;
      } catch (error) {
        if (signal.aborted) break;
        failureStreak = Math.min(failureStreak + 1, 6);
        const backoffMs = Math.min(MAX_CLAIM_BACKOFF_MS, MIN_CLAIM_BACKOFF_MS * (2 ** (failureStreak - 1)));
        this.options.onDiagnostic?.("developer_session_host.claim_failed", {
          error: error instanceof Error ? error.message : String(error),
          backoffMs,
        });
        await waitFor(signal, backoffMs);
      }
    }
  }
}

function waitFor(signal: AbortSignal, delayMs: number): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise(resolve => {
    const timer = setTimeout(done, delayMs);
    const abort = () => { clearTimeout(timer); done(); };
    signal.addEventListener("abort", abort, { once: true });
    function done(): void {
      signal.removeEventListener("abort", abort);
      clearTimeout(timer);
      resolve();
    }
  });
}
