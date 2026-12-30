import type { DeviceContextRuntimeHandoffV1 } from "@ling-stack/contracts";
import { isDeviceContextRuntimeHandoffV1 } from "@ling-stack/contracts";
import { canonicalJsonBytes, sha256 } from "@ling-stack/remote-protocol";

/** Durable storage required by a phone or another offline-capable runtime. */
export interface RemoteDeviceContextHandoffStore {
  list(): Promise<readonly DeviceContextRuntimeHandoffV1[]>;
  write(handoff: DeviceContextRuntimeHandoffV1): Promise<void>;
  remove(handoffId: string): Promise<void>;
}

export interface RemoteDeviceContextHandoffQueueOptions {
  readonly store: RemoteDeviceContextHandoffStore;
  readonly runtimeId: string;
  readonly now?: () => string;
}

export class RemoteDeviceContextHandoffError extends Error {
  constructor(readonly code: "invalid" | "expired" | "conflict" | "target_mismatch", message: string) {
    super(message);
    this.name = "RemoteDeviceContextHandoffError";
  }
}

/**
 * Queues redacted context handoffs while the owning runtime is offline.
 * A queued envelope is removed only after the caller has durably imported it.
 */
export class RemoteDeviceContextHandoffQueue {
  private readonly now: () => string;

  constructor(private readonly options: RemoteDeviceContextHandoffQueueOptions) {
    if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,511}$/u.test(options.runtimeId)) {
      throw new RemoteDeviceContextHandoffError("invalid", "runtime id is invalid");
    }
    this.now = options.now ?? (() => new Date().toISOString());
  }

  /** Stage a handoff received through QR, a file, or an authenticated peer. */
  async stage(handoff: DeviceContextRuntimeHandoffV1): Promise<void> {
    this.assertEnvelope(handoff);
    if (handoff.targetRuntimeId !== this.options.runtimeId) {
      throw new RemoteDeviceContextHandoffError("target_mismatch", "handoff targets another runtime");
    }
    this.assertNotExpired(handoff, this.now());
    const existing = (await this.options.store.list()).find(item => item.handoffId === handoff.handoffId);
    if (existing) {
      if (existing.payloadDigest !== handoff.payloadDigest) {
        throw new RemoteDeviceContextHandoffError("conflict", "handoff id already belongs to another payload");
      }
      return;
    }
    await this.options.store.write(handoff);
  }

  /** Return the oldest still-valid handoff, deleting expired entries. */
  async pending(): Promise<DeviceContextRuntimeHandoffV1 | undefined> {
    const now = this.now();
    if (!Number.isFinite(Date.parse(now))) {
      throw new RemoteDeviceContextHandoffError("expired", "context runtime handoff clock is invalid");
    }
    const entries = await this.options.store.list();
    const valid: DeviceContextRuntimeHandoffV1[] = [];
    for (const entry of entries) {
      this.assertEnvelope(entry);
      if (entry.targetRuntimeId !== this.options.runtimeId) {
        continue;
      }
      try {
        this.assertNotExpired(entry, now);
      } catch (error) {
        if (error instanceof RemoteDeviceContextHandoffError && error.code === "expired") {
          await this.options.store.remove(entry.handoffId);
          continue;
        }
        throw error;
      }
      valid.push(entry);
    }
    valid.sort((left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt) || left.handoffId.localeCompare(right.handoffId));
    return valid[0];
  }

  /** Import through the caller's durable SQLite owner and then acknowledge locally. */
  async consume<T>(importer: (handoff: DeviceContextRuntimeHandoffV1) => Promise<T>): Promise<T | undefined> {
    const handoff = await this.pending();
    if (!handoff) return undefined;
    const result = await importer(handoff);
    await this.options.store.remove(handoff.handoffId);
    return result;
  }

  async clear(): Promise<void> {
    for (const entry of await this.options.store.list()) {
      if (entry.targetRuntimeId === this.options.runtimeId) await this.options.store.remove(entry.handoffId);
    }
  }

  private assertEnvelope(handoff: DeviceContextRuntimeHandoffV1): void {
    if (!isDeviceContextRuntimeHandoffV1(handoff)) {
      throw new RemoteDeviceContextHandoffError("invalid", "context runtime handoff is invalid");
    }
    const { payloadDigest, ...unsigned } = handoff;
    if (payloadDigest !== runtimeHandoffPayloadDigest(unsigned)) {
      throw new RemoteDeviceContextHandoffError("invalid", "context runtime handoff digest does not match the payload");
    }
  }

  private assertNotExpired(handoff: DeviceContextRuntimeHandoffV1, now: string): void {
    const nowMs = Date.parse(now);
    if (!Number.isFinite(nowMs) || nowMs < Date.parse(handoff.createdAt) || nowMs >= Date.parse(handoff.expiresAt)) {
      throw new RemoteDeviceContextHandoffError("expired", "context runtime handoff has expired");
    }
  }
}

/** Matches the Core handoff digest without importing Node-only crypto helpers. */
export function runtimeHandoffPayloadDigest(value: Omit<DeviceContextRuntimeHandoffV1, "payloadDigest">): string {
  const digest = sha256(canonicalJsonBytes(value));
  return `sha256:${Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("")}`;
}
