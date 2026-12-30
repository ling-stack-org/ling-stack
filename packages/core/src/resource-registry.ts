import {
  checkDeviceResourceCompatibilityV1,
  type DeviceResourceCompatibilityContextV1,
  type DeviceResourceHealthV1,
  type DeviceResourceManifestV1,
  type DeviceResourceRecordV1,
  isDeviceResourceManifestV1,
  isDeviceResourceRecordV1,
} from "@ling-stack/contracts";

export interface DeviceResourceRegistryStore {
  readCurrent(resourceId: string): DeviceResourceRecordV1 | undefined;
  readRevision(resourceId: string, revision: string): DeviceResourceRecordV1 | undefined;
  list(): readonly DeviceResourceRecordV1[];
  writeCurrent(record: DeviceResourceRecordV1): void;
  writeRevision(record: DeviceResourceRecordV1): void;
}

export class InMemoryDeviceResourceRegistryStore implements DeviceResourceRegistryStore {
  readonly #current = new Map<string, DeviceResourceRecordV1>();
  readonly #revisions = new Map<string, DeviceResourceRecordV1>();

  readCurrent(resourceId: string): DeviceResourceRecordV1 | undefined {
    return this.#current.get(resourceId);
  }

  readRevision(resourceId: string, revision: string): DeviceResourceRecordV1 | undefined {
    return this.#revisions.get(`${resourceId}@${revision}`);
  }

  list(): readonly DeviceResourceRecordV1[] {
    return [...this.#current.values()];
  }

  writeCurrent(record: DeviceResourceRecordV1): void {
    this.#current.set(record.manifest.resourceId, record);
  }

  writeRevision(record: DeviceResourceRecordV1): void {
    this.#revisions.set(`${record.manifest.resourceId}@${record.manifest.revision}`, record);
  }
}

export type DeviceResourceRegistryErrorCode =
  | "invalid_manifest"
  | "incompatible"
  | "signature_invalid"
  | "digest_mismatch"
  | "dependency_missing"
  | "not_found"
  | "invalid_transition";

export class DeviceResourceRegistryError extends Error {
  constructor(readonly code: DeviceResourceRegistryErrorCode, message: string) {
    super(message);
    this.name = "DeviceResourceRegistryError";
  }
}

export interface DeviceResourceRegistryOptions {
  readonly store?: DeviceResourceRegistryStore;
  readonly now?: () => string;
  readonly verifySignature?: (manifest: DeviceResourceManifestV1) => boolean;
  readonly verifyArtifactDigest?: (manifest: DeviceResourceManifestV1, artifactDigest: string) => boolean;
  /** Installation policy; request compatibility data cannot widen this allowlist. */
  readonly allowedLicenseSpdxIds?: readonly string[];
}

export interface DeviceResourceInstallInput {
  readonly manifest: DeviceResourceManifestV1;
  readonly compatibility: DeviceResourceCompatibilityContextV1;
  readonly artifactDigest: string;
}

const versionParts = (version: string): readonly [number, number, number] | undefined => {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : undefined;
};

const satisfiesVersion = (version: string, range: string): boolean => {
  if (range === "*" || range === "latest") return true;
  const actual = versionParts(version);
  if (!actual) return false;
  const exact = versionParts(range);
  if (exact && range === `${exact[0]}.${exact[1]}.${exact[2]}`) return actual.every((part, index) => part === exact[index]);
  const caret = /^\^(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(range);
  if (caret) {
    const major = Number(caret[1]);
    const minor = caret[2] === undefined ? 0 : Number(caret[2]);
    const patch = caret[3] === undefined ? 0 : Number(caret[3]);
    return actual[0] === major && (actual[1] > minor || (actual[1] === minor && actual[2] >= patch));
  }
  const minimum = /^>=([0-9]+)\.([0-9]+)\.([0-9]+)$/.exec(range);
  if (minimum) {
    const required = [Number(minimum[1]), Number(minimum[2]), Number(minimum[3])];
    const mismatch = actual.findIndex((part, index) => part !== required[index]);
    return mismatch === -1 || actual[mismatch]! > required[mismatch]!;
  }
  return false;
};

export class DeviceResourceRegistry {
  readonly store: DeviceResourceRegistryStore;
  readonly now: () => string;
  readonly verifySignature: (manifest: DeviceResourceManifestV1) => boolean;
  readonly verifyArtifactDigest: (manifest: DeviceResourceManifestV1, artifactDigest: string) => boolean;
  readonly allowedLicenseSpdxIds?: readonly string[];

  constructor(options: DeviceResourceRegistryOptions = {}) {
    this.store = options.store ?? new InMemoryDeviceResourceRegistryStore();
    this.now = options.now ?? (() => new Date().toISOString());
    this.verifySignature = options.verifySignature ?? (() => false);
    this.verifyArtifactDigest = options.verifyArtifactDigest ?? ((manifest, artifactDigest) => manifest.digest === artifactDigest);
    this.allowedLicenseSpdxIds = options.allowedLicenseSpdxIds;
  }

  install(input: DeviceResourceInstallInput): DeviceResourceRecordV1 {
    this.validateInstall(input);
    const { manifest } = input;
    const previous = this.store.readCurrent(manifest.resourceId);
    if (previous && previous.manifest.revision === manifest.revision) return previous;
    const now = this.now();
    const record: DeviceResourceRecordV1 = {
      schemaVersion: "1.0",
      manifest,
      state: "installed",
      installedAt: now,
      updatedAt: now,
      health: { status: "unknown", checkedAt: now },
      ...(previous ? { previousRevision: previous.manifest.revision } : {}),
    };
    if (previous) this.store.writeRevision(previous);
    this.store.writeRevision(record);
    this.store.writeCurrent(record);
    return record;
  }

  /** Publish a channel-verified candidate in a single current-record write. */
  installActive(input: DeviceResourceInstallInput): DeviceResourceRecordV1 {
    this.validateInstall(input);
    const current = this.read(input.manifest.resourceId);
    if (current?.manifest.revision === input.manifest.revision) {
      return this.activate(input.manifest.resourceId);
    }
    const now = this.now();
    return this.write({
      schemaVersion: "1.0", manifest: input.manifest, state: "active", installedAt: now, updatedAt: now,
      health: { status: "healthy", checkedAt: now }, ...(current ? { previousRevision: current.manifest.revision } : {}),
    });
  }

  /** Verify a delivery without mutating the installed-resource registry. */
  validateInstall(input: DeviceResourceInstallInput): void {
    const { manifest, compatibility, artifactDigest } = input;
    if (!isDeviceResourceManifestV1(manifest)) {
      throw new DeviceResourceRegistryError("invalid_manifest", "resource manifest is invalid");
    }
    const compatibilityResult = checkDeviceResourceCompatibilityV1(
      manifest,
      this.allowedLicenseSpdxIds === undefined
        ? { ...compatibility, allowedLicenseSpdxIds: undefined }
        : { ...compatibility, allowedLicenseSpdxIds: this.allowedLicenseSpdxIds },
    );
    if (!compatibilityResult.compatible) {
      throw new DeviceResourceRegistryError("incompatible", `resource is incompatible: ${compatibilityResult.reasons.join(",")}`);
    }
    if (!this.verifySignature(manifest)) {
      throw new DeviceResourceRegistryError("signature_invalid", "resource signature could not be verified");
    }
    if (!this.verifyArtifactDigest(manifest, artifactDigest)) {
      throw new DeviceResourceRegistryError("digest_mismatch", "resource artifact digest does not match the manifest");
    }
    const current = this.store.readCurrent(manifest.resourceId);
    const known = current?.manifest.revision === manifest.revision
      ? current : this.store.readRevision(manifest.resourceId, manifest.revision);
    if (known && known.manifest.digest !== artifactDigest) {
      throw new DeviceResourceRegistryError("digest_mismatch", "resource revision already identifies different artifact bytes");
    }
    for (const dependency of manifest.dependencies) {
      if (dependency.optional) continue;
      const installed = this.store.readCurrent(dependency.resourceId);
      if (!installed || !satisfiesVersion(installed.manifest.version, dependency.versionRange)
        || installed.state === "failed" || installed.state === "rolled_back") {
        throw new DeviceResourceRegistryError("dependency_missing", `required resource dependency is unavailable: ${dependency.resourceId}`);
      }
    }
  }

  activate(resourceId: string): DeviceResourceRecordV1 {
    const record = this.require(resourceId);
    if (record.state === "failed" || record.state === "rolled_back") {
      throw new DeviceResourceRegistryError("invalid_transition", "failed or rolled back resource cannot be activated");
    }
    return this.write({ ...record, state: "active", updatedAt: this.now() });
  }

  disable(resourceId: string): DeviceResourceRecordV1 {
    const record = this.require(resourceId);
    return this.write({ ...record, state: "disabled", updatedAt: this.now() });
  }

  updateHealth(resourceId: string, health: DeviceResourceHealthV1): DeviceResourceRecordV1 {
    const record = this.require(resourceId);
    if (!isDeviceResourceRecordV1({ ...record, health })) {
      throw new DeviceResourceRegistryError("invalid_transition", "resource health is invalid");
    }
    return this.write({ ...record, health, updatedAt: this.now() });
  }

  rollback(resourceId: string): DeviceResourceRecordV1 {
    const current = this.require(resourceId);
    if (!current.previousRevision) {
      throw new DeviceResourceRegistryError("invalid_transition", "resource has no verified previous revision");
    }
    const previous = this.store.readRevision(resourceId, current.previousRevision);
    if (!previous) {
      throw new DeviceResourceRegistryError("not_found", "previous resource revision is unavailable");
    }
    const now = this.now();
    this.store.writeRevision({ ...current, state: "rolled_back", updatedAt: now });
    const restored: DeviceResourceRecordV1 = {
      ...previous,
      state: "active",
      updatedAt: now,
      previousRevision: current.manifest.revision,
    };
    this.store.writeRevision(restored);
    this.store.writeCurrent(restored);
    return restored;
  }

  read(resourceId: string): DeviceResourceRecordV1 | undefined {
    return this.store.readCurrent(resourceId);
  }

  private write(record: DeviceResourceRecordV1): DeviceResourceRecordV1 {
    if (!isDeviceResourceRecordV1(record)) {
      throw new DeviceResourceRegistryError("invalid_transition", "resource registry record is invalid");
    }
    this.store.writeRevision(record);
    this.store.writeCurrent(record);
    return record;
  }

  private require(resourceId: string): DeviceResourceRecordV1 {
    const record = this.store.readCurrent(resourceId);
    if (!record) throw new DeviceResourceRegistryError("not_found", `resource is not installed: ${resourceId}`);
    return record;
  }
}
