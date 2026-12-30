import type { HardwareProtocolDecodedFrameV1, HardwareProtocolFrameV1 } from "./device-protocol.js";

export const BACNET_IP_READ_PROPERTY_CODEC = { codecId: "bacnet-ip-read-property", version: "1.0.0" } as const;

export interface BacnetIpReadPropertyV1 {
  readonly invokeId: number;
  readonly objectType: number;
  readonly objectInstance: number;
  readonly propertyId: number;
}

export interface BacnetIpFrameMatchV1 {
  readonly status: "read_property" | "device_error" | "mismatched_response" | "incomplete_capture" | "invalid_frame";
  readonly invokeId?: number;
  readonly objectType?: number;
  readonly objectInstance?: number;
  readonly propertyId?: number;
  readonly valueHex?: string;
  readonly errorClass?: number;
  readonly errorCode?: number;
}

export function encodeBacnetIpReadProperty(input: BacnetIpReadPropertyV1): Uint8Array {
  assertReadProperty(input);
  const apdu = Uint8Array.of(
    0x00, 0x05, input.invokeId, 0x0c,
    0x0c, ...encodeObjectIdentifier(input.objectType, input.objectInstance),
    ...encodeUnsignedContext(1, input.propertyId),
  );
  const npdu = Uint8Array.of(0x01, 0x04, ...apdu);
  return Uint8Array.of(0x81, 0x0a, (npdu.length + 4) >> 8, (npdu.length + 4) & 0xff, ...npdu);
}

export function decodeBacnetIpFrame(
  bytes: Uint8Array, direction: HardwareProtocolFrameV1["direction"],
): Omit<HardwareProtocolDecodedFrameV1, "sequence"> {
  if (bytes.length < 8) return invalid("invalid_length", { frameLength: bytes.length });
  const bvlcType = bytes[0]!;
  const bvlcFunction = bytes[1]!;
  const declaredLength = readUint16(bytes, 2);
  const header = { bvlcType, bvlcFunction, declaredLength, frameLength: bytes.length };
  if (bvlcType !== 0x81 || bvlcFunction !== 0x0a || declaredLength !== bytes.length || declaredLength < 8) {
    return invalid("invalid_bvlc", header);
  }
  // Direct replies normally clear "expecting reply". Older captures echo the request bit.
  const control = bytes[5]!;
  if (bytes[4] !== 0x01 || (control & 0xf8) !== 0 || (direction === "tx" && !(control & 0x04))) {
    return invalid("invalid_npdu", header);
  }
  const pdu = bytes.subarray(6);
  if (direction === "tx") return decodeRequest(pdu, header);
  return decodeResponse(pdu, header);
}

export function matchBacnetIpReadProperty(
  request: Omit<HardwareProtocolDecodedFrameV1, "sequence"> | undefined,
  reply: Omit<HardwareProtocolDecodedFrameV1, "sequence"> | undefined,
  incomplete: boolean,
): BacnetIpFrameMatchV1 {
  if (incomplete || !request || !reply) return { status: "incomplete_capture" };
  if (!request.checksumValid || !reply.checksumValid) return { status: "invalid_frame" };
  const expected = request.fields;
  const actual = reply.fields;
  if (request.messageType !== "read_property_request" || expected.invokeId !== actual.invokeId) {
    return { status: "mismatched_response" };
  }
  if (reply.messageType === "error_response") {
    return {
      status: "device_error", ...(numberField(actual.invokeId) === undefined ? {} : { invokeId: numberField(actual.invokeId) }),
      ...(numberField(actual.objectType) === undefined ? {} : { objectType: numberField(actual.objectType) }),
      ...(numberField(actual.objectInstance) === undefined ? {} : { objectInstance: numberField(actual.objectInstance) }),
      ...(numberField(actual.propertyId) === undefined ? {} : { propertyId: numberField(actual.propertyId) }),
      ...(numberField(actual.errorClass) === undefined ? {} : { errorClass: numberField(actual.errorClass) }),
      ...(numberField(actual.errorCode) === undefined ? {} : { errorCode: numberField(actual.errorCode) }),
    };
  }
  if (reply.messageType !== "read_property_ack" || expected.objectType !== actual.objectType
    || expected.objectInstance !== actual.objectInstance || expected.propertyId !== actual.propertyId) {
    return { status: "mismatched_response" };
  }
  return {
    status: "read_property", invokeId: numberField(actual.invokeId), objectType: numberField(actual.objectType),
    objectInstance: numberField(actual.objectInstance), propertyId: numberField(actual.propertyId),
    valueHex: typeof actual.valueHex === "string" ? actual.valueHex : undefined,
  };
}

function decodeRequest(pdu: Uint8Array, header: Readonly<Record<string, number>>): Omit<HardwareProtocolDecodedFrameV1, "sequence"> {
  if (pdu.length < 11 || (pdu[0]! & 0xfd) !== 0x00 || pdu[3] !== 0x0c) return invalid("invalid_apdu", header);
  const invokeId = pdu[2]!;
  const object = decodeContextObjectIdentifier(pdu, 4);
  if (!object) return invalid("invalid_object_identifier", { ...header, invokeId });
  const property = decodeTaggedUnsigned(pdu, object.nextOffset, 0x18);
  if (!property || property.nextOffset !== pdu.length || !validUnsigned(property.value, 0xffffffff)) {
    return invalid("invalid_property_identifier", { ...header, invokeId, ...object });
  }
  return {
    messageType: "read_property_request",
    fields: { ...header, invokeId, objectType: object.objectType, objectInstance: object.objectInstance, propertyId: property.value },
    checksumValid: true,
  };
}

function decodeResponse(pdu: Uint8Array, header: Readonly<Record<string, number>>): Omit<HardwareProtocolDecodedFrameV1, "sequence"> {
  if (pdu.length < 3) return invalid("invalid_apdu", header);
  const pduType = pdu[0]!;
  const invokeId = pdu[1]!;
  if (pduType === 0x50) return decodeError(pdu, header, invokeId);
  if (pduType !== 0x30 || pdu[2] !== 0x0c) return invalid("unsupported_apdu", { ...header, invokeId });
  if (pdu.length < 11) return invalid("invalid_apdu", { ...header, invokeId });
  const object = decodeContextObjectIdentifier(pdu, 3);
  if (!object) return invalid("invalid_object_identifier", { ...header, invokeId });
  const property = decodeTaggedUnsigned(pdu, object.nextOffset, 0x18);
  if (!property || property.nextOffset >= pdu.length) return invalid("invalid_property_identifier", { ...header, invokeId, ...object });
  const valueOffset = property.nextOffset;
  if (pdu[valueOffset] !== 0x3e) return invalid("invalid_property_value", { ...header, invokeId, ...object, propertyId: property.value });
  const closingOffset = pdu.lastIndexOf(0x3f);
  if (closingOffset <= valueOffset + 1 || closingOffset !== pdu.length - 1) {
    return invalid("invalid_property_value", { ...header, invokeId, ...object, propertyId: property.value });
  }
  const valueStart = valueOffset + 1;
  return {
    messageType: "read_property_ack",
    fields: {
      ...header, invokeId, objectType: object.objectType, objectInstance: object.objectInstance,
      propertyId: property.value, valueHex: bytesToHex(pdu.subarray(valueStart, closingOffset)),
    },
    checksumValid: true,
  };
}

function decodeError(pdu: Uint8Array, header: Readonly<Record<string, number>>, invokeId: number): Omit<HardwareProtocolDecodedFrameV1, "sequence"> {
  if (pdu.length < 7 || pdu[2] !== 0x0c) return invalid("invalid_error", { ...header, invokeId });
  // ReadProperty errors carry two application Enumerated values. Also decode
  // the context-tagged pair in stored captures, without mixing the two forms.
  const enumerated = (pdu[3]! & 0xf8) === 0x90;
  const errorClass = decodeTaggedUnsigned(pdu, 3, enumerated ? 0x90 : 0x08);
  const errorCode = errorClass && decodeTaggedUnsigned(pdu, errorClass.nextOffset, enumerated ? 0x90 : 0x18);
  if (!errorClass || !errorCode || errorCode.nextOffset !== pdu.length) return invalid("invalid_error", { ...header, invokeId });
  return { messageType: "error_response", fields: { ...header, invokeId, errorClass: errorClass.value, errorCode: errorCode.value }, checksumValid: true };
}

function encodeObjectIdentifier(objectType: number, objectInstance: number): Uint8Array {
  const value = (objectType << 22) | objectInstance;
  return Uint8Array.of((value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff);
}

function encodeUnsignedContext(tag: number, value: number): Uint8Array {
  if (!Number.isSafeInteger(value) || value < 0 || value > 0xffffffff) throw new RangeError("BACnet unsigned value is invalid");
  const length = value <= 0xff ? 1 : value <= 0xffff ? 2 : value <= 0xffffff ? 3 : 4;
  const bytes = new Uint8Array(length + 1);
  bytes[0] = (tag << 4) | 0x08 | length;
  for (let i = 1; i <= length; i++) bytes[i] = value >>> ((length - i) * 8);
  return bytes;
}

function decodeContextObjectIdentifier(bytes: Uint8Array, offset: number): { objectType: number; objectInstance: number; nextOffset: number } | undefined {
  if (offset + 5 > bytes.length || bytes[offset] !== 0x0c) return undefined;
  const value = ((bytes[offset + 1]! * 0x1000000) + (bytes[offset + 2]! << 16) + (bytes[offset + 3]! << 8) + bytes[offset + 4]!) >>> 0;
  return { objectType: value >>> 22, objectInstance: value & 0x3fffff, nextOffset: offset + 5 };
}

function decodeTaggedUnsigned(bytes: Uint8Array, offset: number, tag: number): { value: number; nextOffset: number } | undefined {
  if (offset >= bytes.length || (bytes[offset]! & 0xf8) !== tag) return undefined;
  const length = bytes[offset]! & 0x07;
  const nextOffset = offset + 1 + length;
  if (length < 1 || length > 4 || nextOffset > bytes.length) return undefined;
  let value = 0;
  for (let i = offset + 1; i < nextOffset; i++) value = value * 256 + bytes[i]!;
  return { value, nextOffset };
}

function readUint16(bytes: Uint8Array, offset: number): number {
  return (bytes[offset]! << 8) | bytes[offset + 1]!;
}

function assertReadProperty(input: BacnetIpReadPropertyV1): void {
  if (!Number.isInteger(input.invokeId) || input.invokeId < 0 || input.invokeId > 255
    || !Number.isInteger(input.objectType) || input.objectType < 0 || input.objectType > 1023
    || !Number.isInteger(input.objectInstance) || input.objectInstance < 0 || input.objectInstance > 0x3fffff
    || !validUnsigned(input.propertyId, 0xffffffff)) throw new RangeError("BACnet/IP ReadProperty request is invalid");
}

function validUnsigned(value: number, maximum: number): boolean {
  return Number.isSafeInteger(value) && value >= 0 && value <= maximum;
}

function numberField(value: string | number | boolean | undefined): number | undefined {
  return typeof value === "number" ? value : undefined;
}

function bytesToHex(bytes: Uint8Array): string {
  return [...bytes].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

function invalid(messageType: string, fields: Readonly<Record<string, number>>): Omit<HardwareProtocolDecodedFrameV1, "sequence"> {
  return { messageType, fields, checksumValid: false };
}
