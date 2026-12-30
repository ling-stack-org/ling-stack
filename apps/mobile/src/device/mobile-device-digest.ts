import { canonicalJsonBytes, sha256 } from "@ling-stack/remote-protocol";

export function mobileDeviceDigest(value: unknown): string {
  const bytes = sha256(canonicalJsonBytes(JSON.parse(JSON.stringify(value))));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}
