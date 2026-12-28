import { randomUUID, createHash } from "node:crypto";
import {
  COMPUTER_LIMITS as limits, parseComputerObservationSnapshot,
  type ComputerActionError, type ComputerActionRequest, type ComputerObservationSnapshot, type ComputerTreeDiff,
} from "@ling-stack/contracts";

export class ComputerActionFailure extends Error {
  constructor(readonly code: ComputerActionError["code"]) { super(code); }
}

export interface ComputerScope {
  readonly session: string;
  readonly generation: string;
}

interface Element {
  readonly index: number;
  readonly nativeIndex: number;
  readonly token?: string;
  readonly identity?: string;
  readonly fingerprint: string;
  readonly role: string;
}

export interface Observation {
  readonly scope: ComputerScope;
  readonly pid?: number;
  readonly window?: number | string;
  readonly session?: string;
  readonly snapshot: ComputerObservationSnapshot;
  readonly elements: ReadonlyMap<number, Element>;
  readonly expires: number;
  readonly allowReadback: boolean;
}

export function record(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

function numberId(v: unknown): v is number {
  return typeof v === "number" && Number.isSafeInteger(v) && v > 0 && v <= 0xffff_ffff;
}

function windowId(v: unknown): v is number | string {
  return numberId(v) || (typeof v === "string" && /^[1-9]\d{0,19}$/.test(v) && BigInt(v) <= 0xffff_ffff_ffff_ffffn);
}

function treeDiff(previous: Observation, elements: Map<number, Element>): ComputerTreeDiff {
  const added: number[] = [], removed: number[] = [], changed: number[] = [];
  let truncated = false;
  function push(list: number[], index: number) {
    if (added.length + removed.length + changed.length < limits.diff) list.push(index);
    else truncated = true;
  }
  for (const [i, row] of elements) {
    const old = previous.elements.get(i);
    if (!old) push(added, i);
    else if (old.fingerprint !== row.fingerprint) push(changed, i);
  }
  for (const i of previous.elements.keys()) if (!elements.has(i)) push(removed, i);
  return { added, removed, changed, truncated };
}

function runtimeIdentity(row: Record<string, unknown>): string | undefined {
  const value = row.runtime_id ?? row.runtimeId;
  if (typeof value === "string" && value.length && value.length <= limits.token) return value;
  if (Array.isArray(value) && value.length && value.length <= 32 && value.every(Number.isSafeInteger)) return JSON.stringify(value);
}

/** A pooled driver shares its element cache across runs. Only the last observed target can dispatch. */
export class ComputerSnapshotCache {
  private latest?: Observation;
  private revision = 0;
  private nextIndex = 0;

  constructor(private readonly now = Date.now) {}

  forget(): void { this.latest = undefined; }

  current(scope: ComputerScope): Observation | undefined {
    const entry = this.latest;
    if (entry && (entry.expires <= this.now() || entry.scope.generation !== scope.generation)) this.forget();
    if (this.latest?.scope.session === scope.session && this.latest.scope.generation === scope.generation) return this.latest;
  }

  remember(scope: ComputerScope, args: Record<string, unknown>, data: Record<string, unknown>,
    previous = this.current(scope), allowReadback = false): Observation {
    this.forget();
    const pid = data.pid ?? args.pid;
    const window = data.window_id ?? args.window_id;
    if ((pid !== undefined && !numberId(pid)) || (window !== undefined && (!windowId(window) || !pid))
      || (args.pid !== undefined && args.pid !== pid)
      || (args.window_id !== undefined && String(window) !== String(args.window_id))
      || (args.session !== undefined && (typeof args.session !== "string" || args.session.length > limits.id))) {
      throw new ComputerActionFailure("stale_observation");
    }
    const session = args.session;
    const same = previous && previous.scope.session === scope.session && previous.scope.generation === scope.generation
      && previous.pid === pid && previous.window === window && previous.session === session && previous.expires > this.now()
      ? previous : undefined;
    const rows = data.elements ?? [];
    if (!Array.isArray(rows) || (rows.length && !window)) throw new ComputerActionFailure("provider_error");
    const stable = new Map<string, number>();
    for (const e of same?.elements.values() ?? []) if (e.identity) stable.set(e.identity, e.index);
    const seen = new Set<number>();
    const tokens = new Set<string>();
    const identities = new Set<string>();
    const elements = new Map<number, Element>();
    const disabled: number[] = [];
    let focus: number | undefined;
    let tree = "";
    for (const row of rows.slice(0, limits.elements)) {
      if (!record(row) || !Number.isSafeInteger(row.element_index) || typeof row.element_index !== "number"
        || row.element_index < 0 || row.element_index > limits.index || seen.has(row.element_index)) {
        throw new ComputerActionFailure("provider_error");
      }
      seen.add(row.element_index);
      const identity = runtimeIdentity(row);
      if (identity && identities.has(identity)) throw new ComputerActionFailure("provider_error");
      if (identity) identities.add(identity);
      const token = row.element_token;
      if (token !== undefined && (typeof token !== "string" || !token.length || token.length > limits.token || tokens.has(token))) {
        throw new ComputerActionFailure("provider_error");
      }
      if (token) tokens.add(token);
      const index = (identity ? stable.get(identity) : undefined) ?? this.nextIndex++;
      const role = typeof row.role === "string" && /^[a-zA-Z_]{1,48}$/.test(row.role) ? row.role : "element";
      const sensitive = row.secure || row.sensitive || row.is_password || /secure|password/i.test(role);
      const label = !sensitive && typeof row.label === "string" && row.label !== row.value
        ? row.label.slice(0, 128).replace(/[\r\n]/g, " ") : "";
      const line = "[" + index + "] " + role + " " + label + "\n";
      if (tree.length + line.length > limits.tree) break;
      tree += line;
      if (row.enabled === false || row.disabled === true) disabled.push(index);
      if (row.focused === true) focus = index;
      const fingerprint = createHash("sha256").update(JSON.stringify([role, label, row.enabled, row.focused,
        sensitive ? undefined : row.value])).digest("hex");
      elements.set(index, { index, nativeIndex: row.element_index, token, identity, role, fingerprint });
    }
    const total = Number.isSafeInteger(data.element_count) ? Math.max(rows.length, Number(data.element_count)) : rows.length;
    const omittedElements = total - elements.size;
    const snapshot = parseComputerObservationSnapshot({
      snapshotId: randomUUID(), revision: ++this.revision,
      target: same?.snapshot.target ?? (window ? { windowId: randomUUID() } : { applicationId: randomUUID() }),
      tree, elementCount: elements.size, elementIndexes: [...elements.keys()],
      focusedElementIndex: focus, disabledElementIndexes: disabled,
      treeDiff: same ? treeDiff(same, elements) : undefined,
      truncation: omittedElements || data.truncated === true ? { omittedElements, treeTruncated: true } : undefined,
    });
    if (!snapshot) throw new ComputerActionFailure("provider_error");
    return this.latest = { scope, pid, window, session, snapshot, elements, allowReadback, expires: this.now() + 60_000 };
  }

  resolveElement(scope: ComputerScope, request: ComputerActionRequest, args: Record<string, unknown>) {
    const current = this.current(scope);
    if (!current || current.snapshot.snapshotId !== request.snapshotId || current.snapshot.revision !== request.snapshotRevision
      || current.snapshot.target.windowId !== request.target.windowId || current.snapshot.target.applicationId !== request.target.applicationId
      || current.snapshot.target.windowIndex !== request.target.windowIndex
      || (args.pid !== undefined && args.pid !== current.pid) || (args.window_id !== undefined && String(args.window_id) !== String(current.window))
      || args.session !== current.session) throw new ComputerActionFailure("stale_observation");
    const index = request.operation.elementIndex;
    if (index === undefined) return;
    const element = current.elements.get(index);
    if (!element || current.snapshot.disabledElementIndexes?.includes(index)) throw new ComputerActionFailure("element_not_found");
    return element;
  }
}
