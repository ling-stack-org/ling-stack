import type { MobileAuthorizationStateV1, MobileDeviceExecutionRecordV1, MobileTransportBindingV1 } from "@ling-stack/contracts";
import type { MobileDeviceExecutionFacade, MobileDeviceExecutionStorage } from "./mobile-device-execution.ts";

export interface MobileAppStateSource {
  readonly currentState: string | null | undefined;
  addEventListener(type: "change", listener: (state: string) => void): { remove(): void };
}

interface MobileDeviceAppLifecycleOptions {
  storage: MobileDeviceExecutionStorage;
  journalFacade(ownerId: string): MobileDeviceExecutionFacade;
  checkOsPermission?(binding: MobileTransportBindingV1): Promise<MobileAuthorizationStateV1>;
}

let applicationLifecycle: MobileDeviceAppLifecycle | undefined;

export function getMobileDeviceAppLifecycle(): MobileDeviceAppLifecycle | undefined {
  return applicationLifecycle;
}

export class MobileDeviceAppLifecycle {
  readonly #holders = new Map<string, MobileDeviceExecutionFacade>();
  #active = false;
  #requestedActive?: boolean;
  #failed = false;
  #generation = 0;
  #settled: Promise<void> = Promise.resolve();

  readonly #options: MobileDeviceAppLifecycleOptions;

  constructor(options: MobileDeviceAppLifecycleOptions) {
    this.#options = options;
  }

  get active(): boolean { return this.#active; }
  get settled(): Promise<void> { return this.#settled; }

  checkOsPermission(binding: MobileTransportBindingV1): Promise<MobileAuthorizationStateV1> | undefined {
    return this.#options.checkOsPermission?.(binding);
  }

  hold(taskId: string, facade: MobileDeviceExecutionFacade): boolean {
    const current = this.#holders.get(taskId);
    if (current && current !== facade) return false;
    this.#holders.set(taskId, facade);
    return true;
  }

  holder(taskId: string): MobileDeviceExecutionFacade | undefined { return this.#holders.get(taskId); }

  release(taskId: string, facade: MobileDeviceExecutionFacade): void {
    if (this.#holders.get(taskId) === facade) this.#holders.delete(taskId);
  }

  transition(state: string | null): Promise<void> {
    const active = state === "active";
    if (this.#requestedActive === active && !this.#failed) return this.#settled;
    this.#active = false;
    this.#requestedActive = active;
    this.#failed = false;
    const generation = ++this.#generation;
    const synchronize = async () => {
      const records = await this.#options.storage.list();
      const results = await Promise.allSettled(records.map(record => this.update(record, active)));
      for (const result of results) if (result.status === "rejected") throw result.reason;
    };
    this.#settled = this.#settled.then(synchronize, synchronize).then(() => {
      if (this.#generation === generation) this.#active = active;
    }, (error: unknown) => {
      if (this.#generation === generation) this.#failed = true;
      throw error;
    });
    return this.#settled;
  }

  private async update(record: MobileDeviceExecutionRecordV1, active: boolean): Promise<void> {
    const holder = this.#holders.get(record.taskId);
    const facade = holder ?? this.#options.journalFacade(record.ownerId);
    const interrupted = record.connection.state === "connecting" || record.connection.state === "connected"
      || record.taskStatus === "executing" || record.taskStatus === "verifying";
    if (!holder && !interrupted && record.foreground === "active"
      && ["succeeded", "cancelled", "failed", "partial"].includes(record.taskStatus)) return;
    if (!active) { await facade.suspend(record.taskId); return; }
    if (interrupted || holder || (record.foreground === "active"
      && ((record.binding.requiresOsPermission && record.osPermission === "granted")
        || (record.binding.requiresTargetAuthorization && record.targetAuthorization === "granted")))) {
      await facade.suspend(record.taskId);
    }
    await facade.resume(record.taskId);
  }
}

export function installMobileDeviceAppLifecycle(
  lifecycle: MobileDeviceAppLifecycle,
  source: MobileAppStateSource,
  onError: (error: unknown) => void,
): () => void {
  applicationLifecycle = lifecycle;
  const change = (state: string | null) => { void lifecycle.transition(state).catch(onError); };
  const listener = source.addEventListener("change", change);
  change(source.currentState ?? null);
  return () => {
    listener.remove();
    if (applicationLifecycle === lifecycle) applicationLifecycle = undefined;
  };
}
