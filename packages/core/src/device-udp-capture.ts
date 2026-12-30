import {
  matchBacnetIpReadProperty,
  matchCoapResponse,
  type HardwareProtocolCaptureV1,
  type HardwareProtocolUdpCaptureBindingV1,
  type HardwareProtocolUdpReplayV1,
} from "@ling-stack/contracts";
import { bacnetIpReadPropertyCodec } from "./bacnet-ip.js";
import { coapResourceCodec } from "./coap.js";
import {
  assertValidHardwareProtocolCapture,
  HardwareProtocolProfileRegistry,
  HardwareProtocolWorkbench,
  type HardwareProtocolProfileRegistry as HardwareProtocolProfileRegistryType,
} from "./device-protocol.js";

const codecs = { "bacnet-ip": bacnetIpReadPropertyCodec, coap: coapResourceCodec };
const workbench = new HardwareProtocolWorkbench();
for (const codec of Object.values(codecs)) workbench.registerCodec(codec);

/**
 * Builds the reviewed UDP protocol catalog used by the workbench and replay
 * paths. The catalog contains protocol identities and read capabilities only.
 * Endpoint ownership, authorization, and live transport selection remain
 * runtime inputs.
 */
export function createDefaultHardwareProtocolProfileRegistry(): HardwareProtocolProfileRegistryType {
  const registry = new HardwareProtocolProfileRegistry(workbench);
  registry.register({
    profileId: "bacnet-ip-read-property",
    version: BACNET_IP_PROFILE_VERSION,
    codecId: bacnetIpReadPropertyCodec.manifest.codecId,
    transport: "udp",
    supportedDeviceKinds: ["hardware", "home_assistant", "other"],
    capabilityIds: ["protocol.bacnet.read_property"],
    license: bacnetIpReadPropertyCodec.manifest.license,
  });
  registry.register({
    profileId: "coap-resource-get",
    version: COAP_PROFILE_VERSION,
    codecId: coapResourceCodec.manifest.codecId,
    transport: "udp",
    supportedDeviceKinds: ["hardware", "home_assistant", "other"],
    capabilityIds: ["protocol.coap.get"],
    license: coapResourceCodec.manifest.license,
  });
  return registry;
}

const BACNET_IP_PROFILE_VERSION = "1.0.0";
const COAP_PROFILE_VERSION = "1.0.0";

export function bindHardwareProtocolUdpCapture(
  protocol: HardwareProtocolUdpCaptureBindingV1["protocol"],
  profile: HardwareProtocolUdpCaptureBindingV1["profile"],
): HardwareProtocolUdpCaptureBindingV1 {
  const { codecId, version } = codecs[protocol].manifest;
  return { schemaVersion: "1.0", protocol, codecId, codecVersion: version, profile: { ...profile } };
}

/** Decodes the single datagram exchange using the codec revision recorded at capture time. */
export function analyzeHardwareProtocolUdpCapture(capture: HardwareProtocolCaptureV1): HardwareProtocolUdpReplayV1 {
  const binding = capture.udpBinding;
  if (!binding) {
    assertValidHardwareProtocolCapture(capture);
    return { status: "binding_unavailable" };
  }
  const codec = codecs[binding.protocol];
  if (!codec || binding.codecId !== codec.manifest.codecId || binding.codecVersion !== codec.manifest.version) {
    assertValidHardwareProtocolCapture(capture);
    return { status: "codec_unavailable" };
  }
  const frames = workbench.decode(capture, binding.codecId);
  if (frames.length > 2 || (frames.length === 2 && (capture.frames[0]!.direction !== "tx" || capture.frames[1]!.direction !== "rx"))) {
    return { status: "decoded", frames, match: { status: "invalid_exchange" } };
  }
  const request = frames.find(frame => capture.frames[frame.sequence]!.direction === "tx");
  const response = frames.find(frame => capture.frames[frame.sequence]!.direction === "rx");
  const match = binding.protocol === "bacnet-ip" ? matchBacnetIpReadProperty : matchCoapResponse;
  return { status: "decoded", frames, match: match(request, response, capture.loss !== undefined) };
}
