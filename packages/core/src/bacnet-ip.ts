import { BACNET_IP_READ_PROPERTY_CODEC, decodeBacnetIpFrame, encodeBacnetIpReadProperty, matchBacnetIpReadProperty } from "@ling-stack/contracts";

import type { HardwareProtocolCodec } from "./device-protocol.js";

export const bacnetIpReadPropertyCodec: HardwareProtocolCodec = {
  manifest: {
    ...BACNET_IP_READ_PROPERTY_CODEC,
    transport: "udp",
    messageTypes: ["read_property_request", "read_property_ack", "error_response", "invalid_bvlc", "invalid_npdu", "invalid_apdu", "invalid_property_value"],
    license: "MIT",
  },
  decode(frame) {
    return { sequence: frame.sequence, ...decodeBacnetIpFrame(new Uint8Array(Buffer.from(frame.bytesBase64, "base64")), frame.direction) };
  },
};

export { decodeBacnetIpFrame, encodeBacnetIpReadProperty, matchBacnetIpReadProperty } from "@ling-stack/contracts";
