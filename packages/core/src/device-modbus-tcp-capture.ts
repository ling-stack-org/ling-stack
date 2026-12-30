import {
  isModbusTcpCaptureRecordV1,
  isModbusTcpCaptureSnapshotV1,
  type ModbusTcpCaptureRecordV1,
  type ModbusTcpCaptureSnapshotV1,
} from "@ling-stack/contracts";
import {
  matchModbusTcpResponse,
  parseModbusTcpFrame,
  ModbusTcpCodecError,
  type ModbusTcpFrameV1,
  type ModbusTcpRequestIdentityV1,
} from "./device-modbus-tcp.js";

export type ModbusTcpCaptureErrorCodeV1 =
  | "invalid_capture"
  | "invalid_record"
  | "capture_limit"
  | "sequence_gap"
  | "metadata_mismatch"
  | "decode_error"
  | "response_mismatch";

export class ModbusTcpCaptureError extends Error {
  constructor(readonly code: ModbusTcpCaptureErrorCodeV1, message: string) {
    super(message);
    this.name = "ModbusTcpCaptureError";
  }
}

export interface ModbusTcpCaptureJournalOptionsV1 {
  readonly captureId: string;
  readonly endpoint: string;
  readonly connectionRevision: string;
  readonly createdAt?: string;
  readonly now?: () => string;
  readonly maxRecords?: number;
  readonly maxBytes?: number;
}

export interface ModbusTcpCaptureAppendInputV1 {
  readonly direction: "request" | "response";
  readonly bytes: Uint8Array;
  readonly frame: ModbusTcpFrameV1;
  readonly capturedAt?: string;
}

export type ModbusTcpCaptureFrameHandlerV1 = (input: ModbusTcpCaptureAppendInputV1) => void;

export interface ModbusTcpCaptureReplayPairV1 {
  readonly request: ModbusTcpCaptureRecordV1;
  readonly response: ModbusTcpCaptureRecordV1;
  readonly exception: boolean;
}

export interface ModbusTcpCaptureReplayResultV1 {
  readonly captureId: string;
  readonly pairs: readonly ModbusTcpCaptureReplayPairV1[];
  readonly unmatchedRequests: readonly ModbusTcpCaptureRecordV1[];
}

const DEFAULT_MAX_RECORDS = 10_000;
const DEFAULT_MAX_BYTES = 4 * 1024 * 1024;

/**
 * In-memory capture journal for Modbus TCP request/response ADUs.
 *
 * The snapshot is JSON-safe and can be persisted by a host journal or attached
 * to evidence. Replaying a snapshot only decodes and matches recorded bytes; it
 * never opens a socket or grants access to the captured endpoint.
 */
export class ModbusTcpCaptureJournal {
  readonly #captureId: string;
  readonly #endpoint: string;
  readonly #connectionRevision: string;
  readonly #createdAt: string;
  readonly #now: () => string;
  readonly #maxRecords: number;
  readonly #maxBytes: number;
  readonly #records: ModbusTcpCaptureRecordV1[] = [];
  #bytes = 0;

  constructor(options: ModbusTcpCaptureJournalOptionsV1, records: readonly ModbusTcpCaptureRecordV1[] = []) {
    if (!isNonEmptyBounded(options.captureId, 128) || !isNonEmptyBounded(options.endpoint, 320)
      || !isNonEmptyBounded(options.connectionRevision, 128)) {
      throw new ModbusTcpCaptureError("invalid_capture", "Modbus TCP capture identity is invalid");
    }
    this.#captureId = options.captureId;
    this.#endpoint = options.endpoint;
    this.#connectionRevision = options.connectionRevision;
    this.#createdAt = options.createdAt ?? (options.now ?? (() => new Date().toISOString()))();
    this.#now = options.now ?? (() => new Date().toISOString());
    this.#maxRecords = boundedLimit(options.maxRecords ?? DEFAULT_MAX_RECORDS, DEFAULT_MAX_RECORDS, "maxRecords");
    this.#maxBytes = boundedLimit(options.maxBytes ?? DEFAULT_MAX_BYTES, DEFAULT_MAX_BYTES, "maxBytes");
    for (const record of records) this.#appendRecord(record);
  }

  get captureId(): string {
    return this.#captureId;
  }

  get size(): number {
    return this.#records.length;
  }

  append(input: ModbusTcpCaptureAppendInputV1): ModbusTcpCaptureRecordV1 {
    const parsed = decodeExactFrame(input.bytes, "Captured Modbus TCP bytes do not contain exactly one frame");
    if (!sameFrame(parsed, input.frame)) {
      throw new ModbusTcpCaptureError("metadata_mismatch", "Captured frame metadata does not match its bytes");
    }
    if (input.direction === "request" && (input.frame.pdu.functionCode & 0x80) !== 0) {
      throw new ModbusTcpCaptureError("invalid_record", "A Modbus TCP request cannot use an exception function code");
    }
    const record: ModbusTcpCaptureRecordV1 = {
      schemaVersion: "1.0",
      sequence: this.#records.length + 1,
      capturedAt: input.capturedAt ?? this.#now(),
      direction: input.direction,
      transactionId: input.frame.transactionId,
      protocolId: input.frame.protocolId,
      unitId: input.frame.unitId,
      functionCode: input.frame.pdu.functionCode,
      pduLength: input.frame.length,
      endpoint: this.#endpoint,
      connectionRevision: this.#connectionRevision,
      bytesHex: toHex(input.bytes),
    };
    this.#appendRecord(record);
    return record;
  }

  snapshot(): ModbusTcpCaptureSnapshotV1 {
    return {
      schemaVersion: "1.0",
      captureId: this.#captureId,
      createdAt: this.#createdAt,
      endpoint: this.#endpoint,
      connectionRevision: this.#connectionRevision,
      records: this.#records.map(record => ({ ...record })),
    };
  }

  static fromSnapshot(snapshot: unknown, options: Omit<ModbusTcpCaptureJournalOptionsV1, "captureId" | "endpoint" | "connectionRevision" | "createdAt"> = {}): ModbusTcpCaptureJournal {
    if (!isModbusTcpCaptureSnapshotV1(snapshot)) {
      throw new ModbusTcpCaptureError("invalid_capture", "Modbus TCP capture snapshot is invalid");
    }
    return new ModbusTcpCaptureJournal({
      ...options,
      captureId: snapshot.captureId,
      endpoint: snapshot.endpoint,
      connectionRevision: snapshot.connectionRevision,
      createdAt: snapshot.createdAt,
    }, snapshot.records);
  }

  #appendRecord(record: ModbusTcpCaptureRecordV1): void {
    if (!isModbusTcpCaptureRecordV1(record)) {
      throw new ModbusTcpCaptureError("invalid_record", "Modbus TCP capture record is invalid");
    }
    if (record.sequence !== this.#records.length + 1) {
      throw new ModbusTcpCaptureError("sequence_gap", "Modbus TCP capture sequence is not contiguous");
    }
    if (record.endpoint !== this.#endpoint || record.connectionRevision !== this.#connectionRevision) {
      throw new ModbusTcpCaptureError("metadata_mismatch", "Modbus TCP capture record belongs to another connection");
    }
    const bytes = fromHex(record.bytesHex);
    const parsed = decodeExactFrame(bytes, "Modbus TCP capture record bytes cannot be decoded consistently");
    if (!sameRecordFrame(record, parsed)) {
      throw new ModbusTcpCaptureError("decode_error", "Modbus TCP capture record bytes cannot be decoded consistently");
    }
    if (this.#records.length >= this.#maxRecords || this.#bytes + bytes.length > this.#maxBytes) {
      throw new ModbusTcpCaptureError("capture_limit", "Modbus TCP capture journal limit exceeded");
    }
    this.#records.push({ ...record });
    this.#bytes += bytes.length;
  }
}

/** Adapt a journal to the transport's request/response frame callback. */
export function createModbusTcpCaptureHandler(journal: ModbusTcpCaptureJournal): ModbusTcpCaptureFrameHandlerV1 {
  return input => { journal.append(input); };
}

export function replayModbusTcpCapture(snapshot: unknown): ModbusTcpCaptureReplayResultV1 {
  if (!isModbusTcpCaptureSnapshotV1(snapshot)) {
    throw new ModbusTcpCaptureError("invalid_capture", "Modbus TCP capture snapshot is invalid");
  }
  const pending: ModbusTcpCaptureRecordV1[] = [];
  const pairs: ModbusTcpCaptureReplayPairV1[] = [];
  let expectedSequence = 1;
  for (const record of snapshot.records) {
    if (record.sequence !== expectedSequence) {
      throw new ModbusTcpCaptureError("sequence_gap", `Capture sequence is not contiguous at ${record.sequence}`);
    }
    expectedSequence += 1;
    if (record.endpoint !== snapshot.endpoint || record.connectionRevision !== snapshot.connectionRevision) {
      throw new ModbusTcpCaptureError("metadata_mismatch", `Capture record ${record.sequence} belongs to another connection`);
    }
    const bytes = fromHex(record.bytesHex);
    const parsed = decodeExactFrame(bytes, `Capture record ${record.sequence} cannot be replayed`);
    if (!sameRecordFrame(record, parsed)) {
      throw new ModbusTcpCaptureError("decode_error", `Capture record ${record.sequence} cannot be replayed`);
    }
    if (record.direction === "request") {
      pending.push(record);
      continue;
    }
    const response = parsed;
    const index = pending.findIndex(request => {
      const match = matchModbusTcpResponse(requestIdentity(request), response);
      return match.matched;
    });
    if (index < 0) {
      throw new ModbusTcpCaptureError("response_mismatch", `Capture response ${record.sequence} has no matching request`);
    }
    const request = pending.splice(index, 1)[0]!;
    const match = matchModbusTcpResponse(requestIdentity(request), response);
    pairs.push({ request, response: record, exception: match.exception });
  }
  return { captureId: snapshot.captureId, pairs, unmatchedRequests: pending };
}

function requestIdentity(record: ModbusTcpCaptureRecordV1): ModbusTcpRequestIdentityV1 {
  return { transactionId: record.transactionId, unitId: record.unitId, functionCode: record.functionCode };
}

function sameFrame(left: ModbusTcpFrameV1, right: ModbusTcpFrameV1): boolean {
  return left.transactionId === right.transactionId
    && left.protocolId === right.protocolId
    && left.length === right.length
    && left.unitId === right.unitId
    && left.pdu.functionCode === right.pdu.functionCode
    && left.pdu.data.length === right.pdu.data.length
    && left.pdu.data.every((byte, index) => byte === right.pdu.data[index]);
}

function sameRecordFrame(record: ModbusTcpCaptureRecordV1, frame: ModbusTcpFrameV1): boolean {
  return record.transactionId === frame.transactionId
    && record.protocolId === frame.protocolId
    && record.unitId === frame.unitId
    && record.functionCode === frame.pdu.functionCode
    && record.pduLength === frame.length;
}

function decodeExactFrame(bytes: Uint8Array, message: string): ModbusTcpFrameV1 {
  try {
    const parsed = parseModbusTcpFrame(bytes);
    if (parsed.status !== "frame" || parsed.consumedBytes !== bytes.length) {
      throw new ModbusTcpCaptureError("decode_error", message);
    }
    return parsed.frame;
  } catch (error) {
    if (error instanceof ModbusTcpCaptureError) throw error;
    if (error instanceof ModbusTcpCodecError) {
      throw new ModbusTcpCaptureError("decode_error", `${message}: ${error.message}`);
    }
    throw error;
  }
}

function isNonEmptyBounded(value: unknown, maximum: number): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= maximum;
}

function boundedLimit(value: number, defaultValue: number, label: string): number {
  if (!Number.isSafeInteger(value) || value < 1 || value > defaultValue) {
    throw new ModbusTcpCaptureError("invalid_capture", `${label} is invalid`);
  }
  return value;
}

function toHex(bytes: Uint8Array): string {
  return [...bytes].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

function fromHex(value: string): Uint8Array {
  if (value.length % 2 !== 0 || !/^[0-9a-f]+$/u.test(value)) {
    throw new ModbusTcpCaptureError("invalid_record", "Capture bytes must be lowercase hexadecimal");
  }
  const bytes = new Uint8Array(value.length / 2);
  for (let index = 0; index < bytes.length; index += 1) bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  return bytes;
}
