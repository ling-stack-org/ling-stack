import { isDeviceAccessGrantV1, isDeviceCredentialRevisionV1, isDeviceLifecycleDispatchableV1, isDeviceLifecycleHealthRecordV1, isDeviceLifecycleRecordV1, isDeviceRuntimeProfileV1, projectDeviceLifecycleCompatibilityV1, type DeviceAccessGrantV1, type DeviceCredentialRevisionV1, type DeviceLifecycleHealthRecordV1, type DeviceLifecycleRecordV1, type DeviceLifecycleFleetProjectionV1, type DeviceOwnershipRevisionV1, type DeviceRuntimeProfileV1 } from "@ling-stack/contracts";
import { projectDeviceLifecycleFleetV1 } from "./device-lifecycle-fleet.js";

export type DeviceLifecycleErrorCode = "invalid_record" | "not_found" | "retired" | "invalid_transition" | "incompatible";
export class DeviceLifecycleError extends Error { constructor(readonly code: DeviceLifecycleErrorCode, message: string) { super(message); this.name = "DeviceLifecycleError"; } }

export interface DeviceLifecycleStore {
  enroll(record: DeviceLifecycleRecordV1): DeviceLifecycleRecordV1;
  get(deviceId: string): DeviceLifecycleRecordV1 | undefined;
  list?(ownerScope?: string): readonly DeviceLifecycleRecordV1[];
  save(record: DeviceLifecycleRecordV1, expectedRevision: string): DeviceLifecycleRecordV1;
}

class InMemoryDeviceLifecycleStore implements DeviceLifecycleStore {
  readonly #records = new Map<string, DeviceLifecycleRecordV1>();

  enroll(record: DeviceLifecycleRecordV1): DeviceLifecycleRecordV1 {
    this.#records.set(record.deviceId, record);
    return record;
  }

  get(deviceId: string): DeviceLifecycleRecordV1 | undefined {
    return this.#records.get(deviceId);
  }

  list(ownerScope?: string): readonly DeviceLifecycleRecordV1[] {
    return [...this.#records.values()].filter(record => ownerScope === undefined || record.ownership.ownerScope === ownerScope);
  }

  save(record: DeviceLifecycleRecordV1, expectedRevision: string): DeviceLifecycleRecordV1 {
    const current = this.#records.get(record.deviceId);
    if (!current || current.lifecycleRevision !== expectedRevision) {
      throw new DeviceLifecycleError("invalid_transition", "device lifecycle revision is stale");
    }
    this.#records.set(record.deviceId, record);
    return record;
  }
}

export interface DeviceLifecycleManagerOptions {
  readonly now?: () => string;
  readonly store?: DeviceLifecycleStore;
}

// A late health observation may have changed the stored state after retirement.
function withRetirementState(record: DeviceLifecycleRecordV1): DeviceLifecycleRecordV1 {
  return record.retiredAt !== undefined && record.lifecycleState !== "retired"
    ? { ...record, lifecycleState: "retired" }
    : record;
}

export class DeviceLifecycleManager {
  readonly now: () => string;
  readonly store: DeviceLifecycleStore;

  constructor(nowOrOptions: (() => string) | DeviceLifecycleManagerOptions = {}) {
    if (typeof nowOrOptions === "function") {
      this.now = nowOrOptions;
      this.store = new InMemoryDeviceLifecycleStore();
    } else {
      this.now = nowOrOptions.now ?? (() => new Date().toISOString());
      this.store = nowOrOptions.store ?? new InMemoryDeviceLifecycleStore();
    }
  }

  enroll(recordValue: DeviceLifecycleRecordV1): DeviceLifecycleRecordV1 {
    if (!isDeviceLifecycleRecordV1(recordValue) || this.store.get(recordValue.deviceId)) {
      throw new DeviceLifecycleError("invalid_record", "device lifecycle record is invalid or already enrolled");
    }
    return this.store.enroll(withRetirementState(recordValue));
  }
  get(deviceId: string): DeviceLifecycleRecordV1 {
    const value = this.store.get(deviceId);
    if (!value) throw new DeviceLifecycleError("not_found", `device is not enrolled: ${deviceId}`);
    return withRetirementState(value);
  }
  list(ownerScope: string): readonly DeviceLifecycleRecordV1[] {
    return this.store.list?.(ownerScope).map(withRetirementState) ?? [];
  }
  projectFleet(ownerScope: string, generatedAt = this.now()): DeviceLifecycleFleetProjectionV1 {
    if (!this.store.list) throw new DeviceLifecycleError("invalid_record", "fleet projection requires lifecycle store enumeration");
    return projectDeviceLifecycleFleetV1(ownerScope, this.list(ownerScope), this.now(), generatedAt);
  }
  transferOwnership(deviceId: string, ownership: DeviceOwnershipRevisionV1): DeviceLifecycleRecordV1 { const current = this.get(deviceId); if (current.lifecycleState === "retired") throw new DeviceLifecycleError("retired", "retired device cannot transfer ownership"); if (!ownership || !isDeviceLifecycleRecordV1({ ...current, ownership })) throw new DeviceLifecycleError("invalid_record", "ownership revision is invalid"); return this.write({ ...current, ownership, lifecycleRevision: this.nextRevision(current.lifecycleRevision) }, current.lifecycleRevision); }
  grant(deviceId: string, grant: DeviceAccessGrantV1): DeviceLifecycleRecordV1 { const current = this.get(deviceId); if (current.lifecycleState === "retired") throw new DeviceLifecycleError("retired", "retired device cannot receive access"); if (!isDeviceAccessGrantV1(grant)) throw new DeviceLifecycleError("invalid_record", "access grant is invalid"); return this.write({ ...current, accessGrants: [...current.accessGrants.filter(item => item.principalId !== grant.principalId), grant], lifecycleRevision: this.nextRevision(current.lifecycleRevision) }, current.lifecycleRevision); }
  rotateCredential(deviceId: string, credential: DeviceCredentialRevisionV1): DeviceLifecycleRecordV1 { const current = this.get(deviceId); if (current.lifecycleState === "retired") throw new DeviceLifecycleError("retired", "retired device cannot rotate credentials"); if (!isDeviceCredentialRevisionV1(credential)) throw new DeviceLifecycleError("invalid_record", "credential is invalid"); return this.write({ ...current, credential, lifecycleRevision: this.nextRevision(current.lifecycleRevision) }, current.lifecycleRevision); }
  updateProfile(deviceId: string, profile: DeviceRuntimeProfileV1): DeviceLifecycleRecordV1 { const current = this.get(deviceId); if (current.lifecycleState === "retired") throw new DeviceLifecycleError("retired", "retired device cannot update profile"); if (!isDeviceRuntimeProfileV1(profile)) throw new DeviceLifecycleError("invalid_record", "runtime profile is invalid"); const history = [...current.profileHistory ?? [], current.profile].filter((item, index, items) => items.findIndex(candidate => candidate.revision === item.revision) === index).slice(-64); return this.write({ ...current, profile, profileHistory: history, lifecycleRevision: this.nextRevision(current.lifecycleRevision) }, current.lifecycleRevision); }
  commitRuntimeUpgrade(deviceId: string, expectedRevision: string, profile: DeviceRuntimeProfileV1, health: DeviceLifecycleHealthRecordV1): DeviceLifecycleRecordV1 {
    const current = this.get(deviceId);
    if (current.lifecycleRevision !== expectedRevision) throw new DeviceLifecycleError("invalid_transition", "runtime upgrade lifecycle revision is stale");
    if (current.lifecycleState === "retired") throw new DeviceLifecycleError("retired", "retired device cannot complete a runtime upgrade");
    if (!isDeviceRuntimeProfileV1(profile) || !isDeviceLifecycleHealthRecordV1(health)) throw new DeviceLifecycleError("invalid_record", "runtime upgrade profile or health is invalid");
    const history = [...current.profileHistory ?? [], current.profile]
      .filter((item, index, items) => items.findIndex(candidate => candidate.revision === item.revision) === index)
      .slice(-64);
    const next = {
      ...current,
      profile,
      profileHistory: history,
      health,
      lifecycleState: health.state === "offline" ? "degraded" : current.lifecycleState,
      lifecycleRevision: this.nextRevision(current.lifecycleRevision),
    };
    return this.write(next, current.lifecycleRevision);
  }
  upgradeProfile(deviceId: string, profile: DeviceRuntimeProfileV1): DeviceLifecycleRecordV1 { return this.updateProfile(deviceId, profile); }
  restoreProfile(deviceId: string, profile: DeviceRuntimeProfileV1): DeviceLifecycleRecordV1 { const current = this.get(deviceId); const known = (current.profileHistory ?? []).some(item => item.revision === profile.revision); if (!known) throw new DeviceLifecycleError("invalid_record", "profile revision is not available for restore"); return this.updateProfile(deviceId, { ...profile, restoredFromRevision: current.profile.revision }); }
  restoreProfileRevision(deviceId: string, revision: string): DeviceLifecycleRecordV1 { const current = this.get(deviceId); const profile = (current.profileHistory ?? []).find(item => item.revision === revision); if (!profile) throw new DeviceLifecycleError("invalid_record", `profile revision is not available: ${revision}`); return this.restoreProfile(deviceId, profile); }
  updateHealth(deviceId: string, health: DeviceLifecycleHealthRecordV1, expectedRevision?: string): DeviceLifecycleRecordV1 {
    const current = this.get(deviceId);
    if (current.lifecycleState === "retired") throw new DeviceLifecycleError("retired", "retired device cannot update health");
    if (expectedRevision !== undefined && current.lifecycleRevision !== expectedRevision) {
      throw new DeviceLifecycleError("invalid_transition", "health report lifecycle revision is stale");
    }
    if (!isDeviceLifecycleHealthRecordV1(health)) throw new DeviceLifecycleError("invalid_record", "health is invalid");
    return this.write({
      ...current,
      health,
      lifecycleState: health.state === "offline" ? "degraded" : current.lifecycleState,
      lifecycleRevision: this.nextRevision(current.lifecycleRevision),
    }, current.lifecycleRevision);
  }
  assertCompatible(deviceId: string, expected: { runtimeVersion: string; adapterId: string; adapterVersion: string; firmwareVersion?: string }): DeviceLifecycleRecordV1 { const current = this.get(deviceId); if (!projectDeviceLifecycleCompatibilityV1(current, expected).compatible) throw new DeviceLifecycleError("incompatible", "device runtime is incompatible"); return current; }
  assertDispatchable(deviceId: string): DeviceLifecycleRecordV1 {
    const current = this.get(deviceId);
    if (!isDeviceLifecycleDispatchableV1(current, this.now())) throw new DeviceLifecycleError("retired", "device is not dispatchable");
    return current;
  }
  retire(deviceId: string): DeviceLifecycleRecordV1 { const current = this.get(deviceId); if (current.lifecycleState === "retired") return current; return this.write({ ...current, lifecycleState: "retired", retiredAt: this.now(), lifecycleRevision: this.nextRevision(current.lifecycleRevision) }, current.lifecycleRevision); }
  private nextRevision(revision: string): string { const numeric = Number(revision); return Number.isSafeInteger(numeric) && numeric >= 0 ? String(numeric + 1) : `${revision}:next`; }
  private write(value: DeviceLifecycleRecordV1, expectedRevision: string): DeviceLifecycleRecordV1 { if (!isDeviceLifecycleRecordV1(value)) throw new DeviceLifecycleError("invalid_record", "device lifecycle record is invalid"); return this.store.save(value, expectedRevision); }
}
