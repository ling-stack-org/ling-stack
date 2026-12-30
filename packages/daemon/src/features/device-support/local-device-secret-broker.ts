import { isDeviceSecretReferenceV1, type DeviceSecretReferenceV1 } from "@ling-stack/contracts";
import {
  assertDeviceSecretReferenceBinding, DeviceSecretBrokerError, isSupportedSecretRef,
  type DeviceSecretBrokerV1, type DeviceSecretResolveInputV1, type SecretResolver,
} from "@ling-stack/core";
import { readPrivateDeviceFile } from "./private-device-file.js";

interface DeviceSecretBinding {
  readonly reference: DeviceSecretReferenceV1;
  readonly source: string;
}

function readBindings(path: string): DeviceSecretBinding[] {
  let value: unknown;
  try {
    value = JSON.parse(readPrivateDeviceFile(path, 65_536));
  } catch (cause) {
    throw new DeviceSecretBrokerError("unavailable", "Private device secret bindings are unavailable.", { cause });
  }
  if (!Array.isArray(value) || value.length > 128) throw new DeviceSecretBrokerError("invalid_reference", "Invalid device secret bindings.");
  const seen = new Set<string>();
  return value.map((entry: unknown) => {
    if (!entry || typeof entry !== "object" || Object.keys(entry).length !== 2
      || !("reference" in entry) || !isDeviceSecretReferenceV1(entry.reference) || !entry.reference.ref.startsWith("broker:")
      || !("source" in entry) || typeof entry.source !== "string" || !isSupportedSecretRef(entry.source)) {
      throw new DeviceSecretBrokerError("invalid_reference", "Invalid device secret binding.");
    }
    const key = JSON.stringify([entry.reference.targetDeviceId, entry.reference.ref]);
    if (seen.has(key)) throw new DeviceSecretBrokerError("invalid_reference", "Duplicate device secret binding.");
    seen.add(key);
    return { reference: entry.reference, source: entry.source };
  });
}

/** The private file controls which host secret a target can resolve; each request observes current bindings. */
export class LocalDeviceSecretBroker implements DeviceSecretBrokerV1 {
  constructor(private readonly path: string, private readonly resolver: SecretResolver) {
    readBindings(path);
  }

  resolve(input: DeviceSecretResolveInputV1) {
    const entry = readBindings(this.path).find(({ reference }) =>
      reference.targetDeviceId === input.targetDeviceId && reference.ref === input.reference.ref);
    if (!entry) throw new DeviceSecretBrokerError("not_found", "Target credential is unavailable.");
    assertDeviceSecretReferenceBinding(entry.reference, input);
    let resolved;
    try {
      resolved = this.resolver.resolve(entry.source);
    } catch (cause) {
      throw new DeviceSecretBrokerError("unavailable", "Target credential source is unavailable.", { cause });
    }
    if (!resolved.configured || !resolved.value || (resolved.ref !== undefined && resolved.ref !== entry.source)) {
      throw new DeviceSecretBrokerError("unavailable", "Target credential source is unavailable.");
    }
    return { secretRef: entry.reference.ref, targetDeviceId: entry.reference.targetDeviceId,
      revision: entry.reference.revision, value: resolved.value };
  }
}
