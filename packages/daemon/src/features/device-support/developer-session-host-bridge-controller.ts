import { randomUUID } from "node:crypto";
import {
  DEVELOPER_SESSION_HOST_PROTOCOL_V1,
  parseDeveloperSessionHostAvailabilityV1,
  parseDeveloperSessionHostResultV1,
  type DeveloperArtifactPinV1,
  type DeveloperSessionHostAvailabilityV1,
  type DeveloperSessionHostCommandV1,
  type DeveloperSessionHostProjectV1,
} from "@ling-stack/contracts";

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_AVAILABILITY_TTL_MS = 12_000;

interface Authority { readonly desktopInstanceId: string; readonly generation: number; }
interface Pending {
  readonly command: DeveloperSessionHostCommandV1;
  readonly authority: Authority;
  readonly resolve: (approved: boolean) => void;
  readonly reject: (error: Error) => void;
  readonly timer: ReturnType<typeof setTimeout>;
  readonly removeAbort?: () => void;
  claimed: boolean;
  begun: boolean;
}

export class DeveloperSessionHostBridgeController {
  private availabilityValue: DeveloperSessionHostAvailabilityV1 | undefined;
  private availabilityReceivedAt = 0;
  private readonly pending = new Map<string, Pending>();
  private readonly queued: string[] = [];
  private readonly waiters = new Set<() => void>();
  private closed = false;

  constructor(private readonly options: { readonly commandTimeoutMs?: number; readonly availabilityTtlMs?: number; readonly now?: () => number } = {}) {}

  publishAvailability(value: unknown): DeveloperSessionHostAvailabilityV1 {
    this.assertOpen();
    const availability = parseDeveloperSessionHostAvailabilityV1(value);
    const current = this.availabilityValue;
    if (current && current.desktopInstanceId === availability.desktopInstanceId && availability.generation < current.generation) {
      throw new Error("developer_session_host_stale_generation");
    }
    if (current && !sameAuthority(current, availability)) this.rejectAuthority(current, "developer_session_host_authority_replaced");
    this.availabilityValue = availability;
    this.availabilityReceivedAt = this.now();
    this.wake();
    return availability;
  }

  snapshot(): { readonly connected: boolean; readonly availability?: DeveloperSessionHostAvailabilityV1 } {
    const availability = this.availabilityValue;
    if (!availability || this.closed || this.now() - this.availabilityReceivedAt > this.availabilityTtlMs) {
      return { connected: false, ...(availability ? { availability } : {}) };
    }
    return { connected: true, availability };
  }

  async request(input: {
    readonly operation: DeveloperSessionHostCommandV1["operation"];
    readonly project: DeveloperSessionHostProjectV1;
    readonly artifact?: DeveloperArtifactPinV1;
    readonly signal?: AbortSignal;
  }): Promise<boolean> {
    this.assertOpen();
    input.signal?.throwIfAborted();
    const snapshot = this.snapshot();
    if (!snapshot.connected || !snapshot.availability) throw new Error("developer_session_host_desktop_required");
    const id = randomUUID();
    const command: DeveloperSessionHostCommandV1 = {
      protocol: DEVELOPER_SESSION_HOST_PROTOCOL_V1,
      id,
      operation: input.operation,
      project: structuredClone(input.project),
      ...(input.artifact ? { artifact: structuredClone(input.artifact) } : {}),
      deadlineAt: new Date(this.now() + this.commandTimeoutMs).toISOString(),
    };
    return await new Promise<boolean>((resolve, reject) => {
      const timer = setTimeout(() => this.rejectPending(id, "developer_session_host_timeout"), this.commandTimeoutMs);
      const abort = () => this.rejectPending(id, "developer_session_host_cancelled");
      input.signal?.addEventListener("abort", abort, { once: true });
      this.pending.set(id, { command, authority: authorityOf(snapshot.availability!), resolve, reject, timer,
        ...(input.signal ? { removeAbort: () => input.signal?.removeEventListener("abort", abort) } : {}), claimed: false, begun: false });
      this.queued.push(id);
      this.wake();
    });
  }

  async claim(authority: Authority, signal?: AbortSignal): Promise<DeveloperSessionHostCommandV1 | undefined> {
    this.assertAuthority(authority);
    const immediate = this.take(authority);
    if (immediate) return immediate;
    signal?.throwIfAborted();
    await new Promise<void>((resolve) => {
      let settled = false;
      const settle = () => { if (settled) return; settled = true; clearTimeout(timer); signal?.removeEventListener("abort", settle); this.waiters.delete(settle); resolve(); };
      const timer = setTimeout(settle, 20_000);
      this.waiters.add(settle);
      signal?.addEventListener("abort", settle, { once: true });
    });
    signal?.throwIfAborted();
    this.assertAuthority(authority);
    return this.take(authority);
  }

  begin(authority: Authority, commandId: string): void {
    this.assertAuthority(authority);
    const pending = this.pending.get(commandId);
    if (!pending || !pending.claimed || pending.begun || !sameAuthority(pending.authority, authority)) throw new Error("developer_session_host_command_not_found");
    if (Date.parse(pending.command.deadlineAt) <= this.now()) { this.rejectPending(commandId, "developer_session_host_timeout"); throw new Error("developer_session_host_timeout"); }
    pending.begun = true;
  }

  complete(authority: Authority, value: unknown): void {
    this.assertAuthority(authority);
    const result = parseDeveloperSessionHostResultV1(value);
    const pending = this.pending.get(result.id);
    if (!pending || !pending.begun || !sameAuthority(pending.authority, authority)) throw new Error("developer_session_host_command_not_found");
    this.finish(pending);
    if (result.ok) pending.resolve(result.approved);
    else pending.reject(Object.assign(new Error(result.error.code), { code: result.error.code }));
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const id of [...this.pending.keys()]) this.rejectPending(id, "developer_session_host_bridge_closed");
    this.queued.length = 0;
    this.wake();
  }

  private take(authority: Authority): DeveloperSessionHostCommandV1 | undefined {
    while (this.queued.length > 0) {
      const id = this.queued.shift();
      if (!id) continue;
      const pending = this.pending.get(id);
      if (!pending || pending.claimed) continue;
      if (!sameAuthority(pending.authority, authority)) { this.rejectPending(id, "developer_session_host_authority_replaced"); continue; }
      pending.claimed = true;
      return pending.command;
    }
    return undefined;
  }

  private rejectPending(id: string, code: string): void {
    const pending = this.pending.get(id);
    if (!pending) return;
    this.finish(pending);
    pending.reject(Object.assign(new Error(code), { code }));
  }
  private finish(pending: Pending): void { clearTimeout(pending.timer); pending.removeAbort?.(); this.pending.delete(pending.command.id); }
  private rejectAuthority(authority: Authority, code: string): void { for (const [id, pending] of this.pending) if (sameAuthority(pending.authority, authority)) this.rejectPending(id, code); }
  private assertAuthority(authority: Authority): void {
    this.assertOpen();
    const snapshot = this.snapshot();
    if (!snapshot.connected || !snapshot.availability || !sameAuthority(snapshot.availability, authority)) throw new Error("developer_session_host_authority_invalid");
  }
  private assertOpen(): void { if (this.closed) throw new Error("developer_session_host_bridge_closed"); }
  private wake(): void { for (const wake of [...this.waiters]) wake(); }
  private now(): number { return this.options.now?.() ?? Date.now(); }
  private get commandTimeoutMs(): number { return this.options.commandTimeoutMs ?? DEFAULT_TIMEOUT_MS; }
  private get availabilityTtlMs(): number { return this.options.availabilityTtlMs ?? DEFAULT_AVAILABILITY_TTL_MS; }
}

function authorityOf(value: DeveloperSessionHostAvailabilityV1): Authority { return { desktopInstanceId: value.desktopInstanceId, generation: value.generation }; }
function sameAuthority(left: Authority, right: Authority): boolean { return left.desktopInstanceId === right.desktopInstanceId && left.generation === right.generation; }
