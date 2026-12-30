import { createHash, type KeyObject, verify } from "node:crypto";

import type { DeviceResourceManifestV1 } from "@ling-stack/contracts";

export type DeviceResourcePublicKeyResolverV1 = (keyId: string) => KeyObject | undefined;

/**
 * Returns the canonical manifest projection covered by the Ed25519 signature.
 * The signature field is excluded so a publisher can sign the manifest before
 * attaching its encoded signature value.
 */
export function deviceResourceManifestSigningBytesV1(manifest: DeviceResourceManifestV1): Buffer {
  const { signature: _signature, ...unsigned } = manifest;
  return Buffer.from(stableStringify(unsigned), "utf8");
}

/**
 * Verifies an Ed25519 manifest signature against the publisher key selected by
 * the manifest key id. Malformed signatures and unknown keys are rejected.
 */
export function verifyDeviceResourceManifestSignatureV1(
  manifest: DeviceResourceManifestV1,
  resolvePublicKey: DeviceResourcePublicKeyResolverV1,
): boolean {
  const encoded = manifest.signature.value;
  if (!encoded.startsWith("ed25519:")) return false;
  const value = Buffer.from(encoded.slice("ed25519:".length), "base64");
  if (value.length !== 64) return false;
  const key = resolvePublicKey(manifest.signature.keyId);
  if (!key) return false;
  try {
    return verify(null, deviceResourceManifestSigningBytesV1(manifest), key, value);
  } catch {
    return false;
  }
}

export function deviceResourceArtifactDigestV1(bytes: Uint8Array): string {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}
