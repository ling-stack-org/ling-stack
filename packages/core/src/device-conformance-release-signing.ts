import { sign, verify, type KeyObject } from "node:crypto";

import {
  isDeviceConformanceReleaseReportV1,
  isDeviceConformanceSignedReleaseArtifactV1,
  type DeviceConformanceReleaseReportV1,
  type DeviceConformanceSignedReleaseArtifactV1,
} from "@ling-stack/contracts";

export type DeviceConformanceReleasePublicKeyResolverV1 = (keyId: string) => KeyObject | undefined;

/** The exact redacted release projection covered by the Ed25519 signature. */
export function deviceConformanceReleaseSigningBytesV1(release: DeviceConformanceReleaseReportV1): Buffer {
  if (!isDeviceConformanceReleaseReportV1(release)) throw new Error("device conformance release report is invalid");
  return Buffer.from(stableStringify(release), "utf8");
}

/** Create a signed release-evidence wrapper without persisting private key material. */
export function signDeviceConformanceReleaseV1(
  release: DeviceConformanceReleaseReportV1,
  signerKeyId: string,
  privateKey: KeyObject,
): DeviceConformanceSignedReleaseArtifactV1 {
  if (typeof signerKeyId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(signerKeyId)) {
    throw new Error("device conformance release signer key id is invalid");
  }
  const signature = sign(null, deviceConformanceReleaseSigningBytesV1(release), privateKey).toString("base64");
  const artifact = { schemaVersion: "1.0" as const, signerKeyId, signature: `ed25519:${signature}`, release };
  if (!isDeviceConformanceSignedReleaseArtifactV1(artifact)) throw new Error("signed device conformance release artifact is invalid");
  return artifact;
}

/** Verify a signed release artifact against the public key selected by key id. */
export function verifyDeviceConformanceReleaseV1(
  artifact: DeviceConformanceSignedReleaseArtifactV1,
  resolvePublicKey: DeviceConformanceReleasePublicKeyResolverV1,
): boolean {
  if (!isDeviceConformanceSignedReleaseArtifactV1(artifact) || !artifact.signature.startsWith("ed25519:")) return false;
  const encoded = Buffer.from(artifact.signature.slice("ed25519:".length), "base64");
  if (encoded.length !== 64) return false;
  const key = resolvePublicKey(artifact.signerKeyId);
  if (!key) return false;
  try {
    return verify(null, deviceConformanceReleaseSigningBytesV1(artifact.release), key, encoded);
  } catch {
    return false;
  }
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map(key => `${JSON.stringify(key)}:${stableStringify(record[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}
