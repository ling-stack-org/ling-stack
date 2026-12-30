import {
  isPcMobileReceiptV1, isPcMobileSignedTransportEnvelopeV1, isPcMobileTaskBindingV1, pcMobileSignedTransportSigningTextV1, samePcMobileTaskBindingV1,
  type MobileDeviceExecutionRecordV1, type PcMobileCollaborationMessageV1, type PcMobileCollaborationV1,
  type PcMobileSignedTransportEnvelopeV1, type PcMobileSignedTransportUnsignedV1, type PcMobileTaskBindingV1,
} from "@ling-stack/contracts";
import type { RemoteBindingV1 } from "@ling-stack/remote-client";
import { encodeUtf8, matchesOwnerReceiptSelectionV1 } from "@ling-stack/remote-protocol";

import { mobileDeviceDigest } from "./mobile-device-digest.ts";
import { MobileDeviceExecutionFacade, observeMobileTask, type MobileDeviceExecutionStorage } from "./mobile-device-execution.ts";
import { matchesMobileTaskAuthorization } from "./mobile-device-collaboration.ts";

export type OwnerReceiptShareStatus = "queued" | "awaiting_pc" | "delivered" | "denied" | "stale" | "cancelled" | "recorded";

export interface OwnerReceiptShare {
  readonly task: PcMobileTaskBindingV1;
  readonly status: OwnerReceiptShareStatus;
  readonly envelope?: PcMobileSignedTransportEnvelopeV1;
}

interface Storage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  getAllKeys(): Promise<readonly string[]>;
}

export interface ReceiptDeliverySession {
  readonly binding: RemoteBindingV1;
  isActive(): boolean;
  prepare(task: PcMobileTaskBindingV1): Promise<
    { readonly status: "pending" | "denied" } | {
      readonly status: "ready"; readonly collaboration: PcMobileCollaborationV1;
      readonly pcEpoch: number; readonly mobileEpoch: number;
      send(envelope: PcMobileSignedTransportEnvelopeV1, isAuthorized: () => boolean, signal: AbortSignal): Promise<void>;
    }
  >;
  sign(bytes: Uint8Array): Promise<string>;
}

export function receiptBindingScope(binding: RemoteBindingV1, workspace = binding.workspaceBindingId): string {
  return mobileDeviceDigest([binding.gatewayOrigin, binding.gatewayId, binding.gatewayIdentityFingerprint,
    binding.deviceId, binding.deviceKeyId, binding.deviceEpoch, binding.pairedAt, workspace ?? null]);
}

const prefix = (scope: string) => "ling.mobile.owner-receipt.v1." + scope + ".";
const keyFor = (scope: string, task: PcMobileTaskBindingV1) => prefix(scope) + mobileDeviceDigest(task);
const pending = (status: OwnerReceiptShareStatus) => status === "queued" || status === "awaiting_pc";

function taskBinding(record: MobileDeviceExecutionRecordV1): PcMobileTaskBindingV1 {
  return {
    taskId: record.taskId, mobileOwnerId: record.ownerId, targetDeviceId: record.targetDeviceId,
    targetConnectionRevision: record.binding.connectionRevision,
    ...(record.binding.targetAuthorizationRevision === undefined ? {} : { mobileAuthorizationRevision: record.binding.targetAuthorizationRevision }),
    mobileJournalRevision: record.journal.at(-1)?.sequence ?? 0,
  };
}

function parseShare(raw: string): OwnerReceiptShare {
  const row: OwnerReceiptShare = JSON.parse(raw);
  if (!row || !isPcMobileTaskBindingV1(row.task) || !["queued", "awaiting_pc", "delivered", "denied", "stale", "cancelled", "recorded"].includes(row.status)
    || (row.envelope !== undefined && !isPcMobileSignedTransportEnvelopeV1(row.envelope))) throw new Error("Invalid saved owner receipt");
  return row;
}

/** Stores consent and the exact signed receipt before sending. A lost ACK reuses the same envelope. */
export class MobileOwnerReceiptOutbox {
  private readonly listeners = new Set<() => void>();
  private readonly generations = new Map<string, number>();
  private readonly flights = new Map<string, Promise<void>>();
  private writer = Promise.resolve();

  private readonly storage: Storage;
  private readonly journal: MobileDeviceExecutionStorage;

  constructor(storage: Storage, journal: MobileDeviceExecutionStorage) {
    this.storage = storage;
    this.journal = journal;
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  async list(scope: string): Promise<readonly OwnerReceiptShare[]> {
    const keys = (await this.storage.getAllKeys()).filter(key => key.startsWith(prefix(scope)));
    const rows = await Promise.all(keys.map(key => this.storage.getItem(key)));
    return rows.flatMap(raw => raw === null ? [] : [parseShare(raw)]);
  }

  async select(scope: string, ownerId: string, taskId: string, revision: number): Promise<void> {
    const record = await this.journal.read(taskId);
    if (!record || record.ownerId !== ownerId || !["succeeded", "failed", "unknown"].includes(record.taskStatus) || !record.currentAttempt
      || record.journal.at(-1)?.sequence !== revision) throw new Error("手机任务记录已变化，请重新选择。");
    const task = taskBinding(record);
    if (!matchesMobileTaskAuthorization(record, task)) throw new Error("手机任务授权已变化。");
    const key = keyFor(scope, task);
    await this.change(key, row => {
      if (row && (pending(row.status) || row.status === "delivered" || row.status === "recorded")) return row;
      return { task, status: "queued" };
    });
  }

  async cancel(scope: string, task: PcMobileTaskBindingV1): Promise<void> {
    const key = keyFor(scope, task);
    await this.change(key, row => {
      if (!row || !pending(row.status)) return row;
      if (row.envelope) throw new Error("回执已开始发送，正在等待 PC 确认。");
      this.generations.set(key, (this.generations.get(key) ?? 0) + 1);
      return { task, status: "cancelled" };
    });
  }

  flush(session: ReceiptDeliverySession): Promise<void> {
    const scope = receiptBindingScope(session.binding);
    const prior = this.flights.get(scope);
    if (prior) return prior;
    const run = this.deliverPending(scope, session).finally(() => { this.flights.delete(scope); });
    this.flights.set(scope, run);
    return run;
  }

  private async deliverPending(scope: string, session: ReceiptDeliverySession) {
    const rows = await this.list(scope);
    const failures: unknown[] = [];
    for (const row of rows) {
      if (!session.isActive()) break;
      if (!pending(row.status)) continue;
      try {
        await this.deliver(scope, row, session);
      } catch (cause) {
        failures.push(cause);
      }
    }
    if (failures.length) throw new AggregateError(failures, "手机回执待重试");
  }

  private async deliver(scope: string, row: OwnerReceiptShare, session: ReceiptDeliverySession) {
    const key = keyFor(scope, row.task);
    const generation = this.generations.get(key);
    const selected = () => session.isActive() && generation === this.generations.get(key);
    const revoked = new AbortController();
    const matches = (record: MobileDeviceExecutionRecordV1) => matchesMobileTaskAuthorization(record, row.task)
      && (row.envelope !== undefined || record.journal.at(-1)?.sequence === row.task.mobileJournalRevision);
    const unsubscribe = observeMobileTask(this.journal, row.task.taskId, record => {
      if (!matches(record)) revoked.abort();
    });
    try {
      const current = await this.journal.read(row.task.taskId);
      if (!current || !matches(current)) { revoked.abort(); return; }
      await this.sendSelected(key, row, session, revoked.signal, () => selected() && !revoked.signal.aborted);
    } finally {
      unsubscribe();
      if (revoked.signal.aborted) await this.change(key, s => s && pending(s.status) && selected() ? { task: s.task, status: "stale" } : s);
    }
  }

  private async sendSelected(key: string, row: OwnerReceiptShare, session: ReceiptDeliverySession, signal: AbortSignal, authorized: () => boolean) {
    const set = (change: (current: OwnerReceiptShare) => OwnerReceiptShare) =>
      this.change(key, current => current && pending(current.status) && authorized() ? change(current) : current);
    if (!authorized()) return;
    const saved = await this.storage.getItem(key);
    if (!saved || !pending(parseShare(saved).status) || !authorized()) return;
    const delivery = await session.prepare(row.task);
    if (!authorized()) return;
    if (delivery.status !== "ready") {
      await set(s => delivery.status === "denied" ? { task: s.task, status: "denied" } : { ...s, status: "awaiting_pc" });
      return;
    }
    const collaboration = delivery.collaboration;
    if (collaboration.mobileId !== row.task.mobileOwnerId
      || !matchesOwnerReceiptSelectionV1(collaboration.task, { ...row.task, workspaceBindingId: session.binding.workspaceBindingId })) {
      await set(s => ({ task: s.task, status: "stale" }));
      return;
    }
    let envelope = row.envelope;
    if (!envelope && (collaboration.lastMobileSequence ?? 0) > 0
      && collaboration.lastReceipt?.mobileJournalRevision === row.task.mobileJournalRevision) {
      await set(s => ({ task: s.task, status: "recorded" }));
      return;
    }
    if (!envelope) {
      const facade = new MobileDeviceExecutionFacade({
        ownerId: row.task.mobileOwnerId, storage: this.journal,
        collaborationSink: {
          getCollaboration: record => authorized() && record.journal.at(-1)?.sequence === row.task.mobileJournalRevision ? collaboration : undefined,
          nextSequence: () => (collaboration.lastMobileSequence ?? 0) + 1,
          append: async message => {
            envelope = await this.signReceipt(key, message, delivery, session);
            if (authorized()) await set(s => ({ ...s, envelope }));
          },
        },
      });
      await facade.flushEvents(row.task.taskId);
    }
    if (!authorized() || !envelope) return;
    if (envelope.message.kind !== "receipt" || !isPcMobileReceiptV1(envelope.message.payload)
      || !samePcMobileTaskBindingV1(envelope.message.task, collaboration.task)
      || envelope.message.payload.mobileJournalRevision !== row.task.mobileJournalRevision || envelope.message.payload.taskId !== row.task.taskId
      || envelope.targetConnectionRevision !== row.task.targetConnectionRevision || envelope.targetDeviceId !== row.task.targetDeviceId
      || envelope.collaborationId !== collaboration.collaborationId || envelope.recipientId !== collaboration.pcId
      || envelope.senderId !== collaboration.mobileId || envelope.senderEpoch !== delivery.mobileEpoch || envelope.recipientEpoch !== delivery.pcEpoch) {
      await set(s => ({ task: s.task, status: "stale" }));
      return;
    }
    await delivery.send(envelope, authorized, signal);
    await set(s => ({ task: s.task, status: "delivered" }));
  }

  private async signReceipt(key: string, message: PcMobileCollaborationMessageV1, delivery: {
    readonly collaboration: PcMobileCollaborationV1; readonly pcEpoch: number; readonly mobileEpoch: number;
  }, session: ReceiptDeliverySession): Promise<PcMobileSignedTransportEnvelopeV1> {
    const id = mobileDeviceDigest([key, message.messageId]);
    const unsigned: PcMobileSignedTransportUnsignedV1 = {
      schemaVersion: "1.0", transportId: "receipt-" + id, nonce: id,
      collaborationId: message.collaborationId, senderId: message.senderId, senderKind: "mobile", senderEpoch: delivery.mobileEpoch,
      recipientId: delivery.collaboration.pcId, recipientKind: "pc", recipientEpoch: delivery.pcEpoch, sequence: message.sequence,
      targetDeviceId: message.task.targetDeviceId, targetConnectionRevision: message.task.targetConnectionRevision,
      createdAt: message.createdAt, message,
    };
    return { ...unsigned, signature: await session.sign(encodeUtf8(pcMobileSignedTransportSigningTextV1(unsigned))) };
  }

  private change(key: string, update: (row?: OwnerReceiptShare) => OwnerReceiptShare | undefined): Promise<void> {
    const save = this.writer.then(async () => {
      const raw = await this.storage.getItem(key);
      const current = raw === null ? undefined : parseShare(raw);
      const next = update(current);
      if (!next || next === current || JSON.stringify(next) === raw) return;
      await this.storage.setItem(key, JSON.stringify(next));
      this.listeners.forEach(listener => listener());
    });
    this.writer = save.catch(() => {});
    return save;
  }
}
