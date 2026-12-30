import type { MobileDeviceExecutionRecordV1 } from "@ling-stack/contracts";
import {
  MobileDeviceEventProjectionError, mobileDeviceJournalView,
  type MobileDeviceEventSource, type MobileDeviceEventSubscription,
} from "./mobile-device-event-projection.ts";

type Listener = (record: MobileDeviceExecutionRecordV1) => void;
const subscribers = new WeakMap<object, Map<string, Set<Listener>>>();

/** Commit notifications only wake readers. No native payload or second journal is retained here. */
export function mobileDeviceJournalCommitted(backend: object, record: MobileDeviceExecutionRecordV1): void {
  subscribers.get(backend)?.get(record.taskId)?.forEach(notify => notify(record));
}

export function observeMobileJournalCommits(backend: object, taskId: string, notify: Listener): () => void {
  const streams = subscribers.get(backend) ?? new Map<string, Set<Listener>>();
  const listeners = streams.get(taskId) ?? new Set<Listener>();
  subscribers.set(backend, streams);
  streams.set(taskId, listeners);
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
    if (!listeners.size) streams.delete(taskId);
  };
}

/** Replays one event at a time and coalesces writes while a consumer is busy. */
export async function subscribeMobileDeviceJournal(
  backend: object,
  source: MobileDeviceEventSource,
  taskId: string,
  read: () => Promise<MobileDeviceExecutionRecordV1>,
  subscription: MobileDeviceEventSubscription,
  assertForeground: () => void,
): Promise<void> {
  const { signal, targetDeviceId, connectionRevision, sink } = subscription;
  if (signal.aborted) return;
  let wake: (() => void) | undefined;
  let dirty = true;
  const active = new AbortController();
  const notify = (revoked: boolean) => {
    if (revoked) active.abort();
    dirty = true;
    wake?.();
  };
  const stop = () => notify(true);
  const unsubscribe = observeMobileJournalCommits(backend, taskId, record =>
    notify(record.foreground !== "active" || record.targetAuthorization !== "granted" || record.osPermission !== "granted"));
  signal.addEventListener("abort", stop);
  try {
    let cursor = subscription.after;
    while (!active.signal.aborted) {
      if (!dirty) await new Promise<void>(resolve => { wake = resolve; });
      wake = undefined;
      if (active.signal.aborted || !subscription.isAuthorized()) break;
      dirty = false;
      const record = await cancellable(read(), active.signal);
      if (!record || active.signal.aborted || !subscription.isAuthorized()) break;
      if (record.taskId !== taskId || record.targetDeviceId !== targetDeviceId || record.binding.connectionRevision !== connectionRevision) {
        throw new MobileDeviceEventProjectionError("target_mismatch", "mobile event listener target changed");
      }
      const view = mobileDeviceJournalView(source, record);
      let sequence = cursor ? view.resume(cursor) : 0;
      while (!dirty && !active.signal.aborted && sequence < view.lastSequence) {
        assertForeground();
        if (!subscription.isAuthorized()) return;
        if (view.generation !== source.eventGeneration(record) || view.streamId !== source.eventStreamId(record)) {
          throw new MobileDeviceEventProjectionError("generation_mismatch", "mobile event stream changed during delivery");
        }
        const event = view.eventAt(sequence + 1);
        const disposition = await cancellable(sink.append(event, active.signal), active.signal);
        if (active.signal.aborted) break;
        if (disposition !== "appended" && disposition !== "duplicate") {
          throw new MobileDeviceEventProjectionError("invalid_event", "mobile event sink did not acknowledge the event");
        }
        cursor = event;
        sequence += 1;
      }
    }
  } finally {
    signal.removeEventListener("abort", stop);
    active.abort();
    unsubscribe();
  }
}

async function cancellable<T>(work: T | Promise<T>, signal: AbortSignal): Promise<T | undefined> {
  let stop!: () => void;
  const cancelled = new Promise<undefined>(resolve => { stop = () => resolve(undefined); });
  signal.addEventListener("abort", stop);
  if (signal.aborted) stop();
  try { return await Promise.race([work, cancelled]); }
  finally { signal.removeEventListener("abort", stop); }
}
