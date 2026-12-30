import type { RemoteWebRtcProfileV1 } from "@ling-stack/contracts";
import { validateReceiptSharingConfiguration } from "./validation/owner-receipt.js";
import { assertStrictKeys, expectRecord } from "./validation/primitives.js";
import { domainSeparatedCanonicalBytes, encodeBase64Url } from "./canonical.js";
import { sha256 } from "./sha256.js";

export const GATEWAY_WEBRTC_PROTOCOL = "ling-gateway-v1";
export const GATEWAY_WEBRTC_LABEL = "ling-gateway";

function checkUrls(urls: readonly string[], kind: "stun" | "turn"): void {
  if (!Array.isArray(urls) || urls.length > 8 || new Set(urls).size !== urls.length) {
    throw new Error("An ICE route accepts at most eight distinct endpoints of each kind.");
  }
  for (const url of urls) {
    const parts = typeof url === "string" && /^(stun|turn|turns):([A-Za-z0-9.-]+|\[[A-Fa-f0-9:.]+\])(?::([0-9]{1,5}))?(?:\?transport=(udp|tcp))?$/.exec(url);
    if (!parts || parts[0] !== url || url.length > 320 || (parts[3] && (+parts[3] === 0 || +parts[3] > 65535))
      || (kind === "stun" ? parts[1] !== "stun" || parts[4] !== undefined : parts[1] === "stun")
      || (parts[1] === "turns" && parts[4] === "udp")) {
      throw new Error("Invalid ICE server endpoint for the selected transport.");
    }
    try { new URL("https://" + parts[2]); }
    catch (cause) { throw new Error("ICE endpoint has an invalid hostname.", { cause }); }
  }
}

export function directWebRtcRouteMetadataDigestV1(stunUrls: readonly string[] = []): string {
  checkUrls(stunUrls, "stun");
  return encodeBase64Url(sha256(domainSeparatedCanonicalBytes("ling-direct-webrtc-config-v1", {
    protocol: GATEWAY_WEBRTC_PROTOCOL, label: GATEWAY_WEBRTC_LABEL, ordered: true, stunUrls,
  })));
}

export function turnWebRtcRouteMetadataDigestV1(turnUrls: readonly string[]): string {
  checkUrls(turnUrls, "turn");
  if (!turnUrls.length) throw new Error("A TURN route requires an operator-configured relay.");
  return encodeBase64Url(sha256(domainSeparatedCanonicalBytes("ling-turn-webrtc-config-v1", {
    protocol: GATEWAY_WEBRTC_PROTOCOL, label: GATEWAY_WEBRTC_LABEL, ordered: true, turnUrls,
  })));
}


export function validatePairedWebRtcProfileV1(value: unknown): RemoteWebRtcProfileV1 {
  const path = "$webRtcProfile";
  const input = expectRecord(value, path);
  assertStrictKeys(input, ["server", "pcEnrollment", "mobileEnrollment", "stunUrls", "turnUrls"], [], path);
  if (!Array.isArray(input.stunUrls) || !Array.isArray(input.turnUrls)) throw new Error("Expected ICE endpoint lists.");
  checkUrls(input.stunUrls, "stun");
  checkUrls(input.turnUrls, "turn");
  const { server, pcEnrollment, mobileEnrollment } = input;
  return { ...validateReceiptSharingConfiguration({ server, pcEnrollment, mobileEnrollment }),
    stunUrls: [...input.stunUrls], turnUrls: [...input.turnUrls] };
}
