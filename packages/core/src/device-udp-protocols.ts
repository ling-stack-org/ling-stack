import {
  decodeBacnetIpFrame,
  encodeBacnetIpReadProperty,
  matchBacnetIpReadProperty,
  decodeCoapFrame,
  encodeCoapRequest,
  matchCoapResponse,
  type BacnetIpReadPropertyV1,
  type BacnetIpFrameMatchV1,
  type CoapRequestV1,
  type CoapResponseMatchV1,
  type HardwareProtocolDecodedFrameV1,
  type HardwareProtocolUdpConnectionProfileV1,
} from "@ling-stack/contracts";

import {
  HardwareProtocolUdpTransport,
  type HardwareProtocolUdpFrameEventV1,
} from "./device-udp-transport.js";

export interface BacnetIpUdpReadPropertyResultV1 {
  readonly request: Omit<HardwareProtocolDecodedFrameV1, "sequence">;
  readonly response: Omit<HardwareProtocolDecodedFrameV1, "sequence">;
  readonly match: BacnetIpFrameMatchV1;
  readonly responseBytes: Uint8Array;
}

export interface BacnetIpUdpTransportOptionsV1 {
  readonly profile: HardwareProtocolUdpConnectionProfileV1;
  readonly now?: () => string;
  readonly onFrame?: (event: HardwareProtocolUdpFrameEventV1) => void;
}

export class BacnetIpUdpTransport {
  readonly #transport: HardwareProtocolUdpTransport;

  constructor(options: BacnetIpUdpTransportOptionsV1) {
    this.#transport = new HardwareProtocolUdpTransport(options);
  }

  get connected(): boolean { return this.#transport.connected; }

  connect(): Promise<void> { return this.#transport.connect(); }

  async readProperty(input: BacnetIpReadPropertyV1): Promise<BacnetIpUdpReadPropertyResultV1> {
    const requestBytes = encodeBacnetIpReadProperty(input);
    const request = decodeBacnetIpFrame(requestBytes, "tx");
    const result = await this.#transport.exchange({
      request: requestBytes,
      decode: (bytes) => decodeBacnetIpFrame(bytes, "rx"),
      matches: (response) => {
        const match = matchBacnetIpReadProperty(request, response, false);
        return match.status === "read_property" || match.status === "device_error";
      },
    });
    const response = result.decoded;
    return {
      request,
      response,
      match: matchBacnetIpReadProperty(request, response, false),
      responseBytes: result.bytes,
    };
  }

  close(): void { this.#transport.close(); }
}
export interface CoapUdpRequestResultV1 {
  readonly request: Omit<HardwareProtocolDecodedFrameV1, "sequence">;
  readonly response: Omit<HardwareProtocolDecodedFrameV1, "sequence">;
  readonly match: CoapResponseMatchV1;
  readonly responseBytes: Uint8Array;
}

export interface CoapUdpTransportOptionsV1 {
  readonly profile: HardwareProtocolUdpConnectionProfileV1;
  readonly now?: () => string;
  readonly onFrame?: (event: HardwareProtocolUdpFrameEventV1) => void;
}

export class CoapUdpTransport {
  readonly #transport: HardwareProtocolUdpTransport;

  constructor(options: CoapUdpTransportOptionsV1) {
    this.#transport = new HardwareProtocolUdpTransport(options);
  }

  get connected(): boolean { return this.#transport.connected; }

  connect(): Promise<void> { return this.#transport.connect(); }

  async request(input: CoapRequestV1): Promise<CoapUdpRequestResultV1> {
    const requestBytes = encodeCoapRequest(input);
    const request = decodeCoapFrame(requestBytes, "tx");
    const result = await this.#transport.exchange({
      request: requestBytes,
      decode: (bytes) => decodeCoapFrame(bytes, "rx"),
      matches: (response) => {
        const match = matchCoapResponse(request, response, false);
        return match.status === "response" || match.status === "error_response";
      },
    });
    const response = result.decoded;
    return {
      request,
      response,
      match: matchCoapResponse(request, response, false),
      responseBytes: result.bytes,
    };
  }

  close(): void { this.#transport.close(); }
}
