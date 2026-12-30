import { COAP_REQUEST_CODEC, decodeCoapFrame, encodeCoapRequest, matchCoapResponse } from "@ling-stack/contracts";

import type { HardwareProtocolCodec } from "./device-protocol.js";

export const coapResourceCodec: HardwareProtocolCodec = {
  manifest: {
    ...COAP_REQUEST_CODEC,
    transport: "udp",
    messageTypes: ["coap_request", "coap_response", "coap_error_response", "invalid_header", "invalid_options", "invalid_length"],
    license: "MIT",
  },
  decode(frame) {
    return { sequence: frame.sequence, ...decodeCoapFrame(new Uint8Array(Buffer.from(frame.bytesBase64, "base64")), frame.direction) };
  },
};

export { decodeCoapFrame, encodeCoapRequest, matchCoapResponse } from "@ling-stack/contracts";
