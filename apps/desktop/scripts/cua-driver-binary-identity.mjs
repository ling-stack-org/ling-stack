import { createHash } from "node:crypto";

export { inspectWindowsPe } from "../shared/cua-driver-windows-pe.mjs";

const MACHO_FAT_MAGIC = 0xcafebabe;
const MACHO_FAT_MAGIC_64 = 0xcafebabf;
const MACHO_MAGIC_64 = 0xfeedfacf;
const MACHO_FILETYPE_EXECUTE = 0x2;
const LC_BUILD_VERSION = 0x32;

export function sha256Bytes(value) {
  return createHash("sha256").update(value).digest("hex");
}

export function verifyPinnedBytes(buffer, expected, label) {
  assert(Buffer.isBuffer(buffer), `${label} is not a Buffer`);
  if (expected.sizeBytes !== undefined) {
    assert(buffer.length === expected.sizeBytes, `${label} size mismatch: expected ${expected.sizeBytes}, found ${buffer.length}`);
  }
  const sha256 = sha256Bytes(buffer);
  assert(sha256 === expected.sha256, `${label} SHA-256 mismatch: expected ${expected.sha256}, found ${sha256}`);
  return { sizeBytes: buffer.length, sha256 };
}

export function inspectUniversalMachO(buffer, label = "macOS provider binary") {
  assert(Buffer.isBuffer(buffer) && buffer.length >= 8, `${label} is too small to be a Mach-O universal binary`);
  const magic = buffer.readUInt32BE(0);
  assert(magic === MACHO_FAT_MAGIC || magic === MACHO_FAT_MAGIC_64, `${label} is not a Mach-O universal binary`);
  const is64BitFat = magic === MACHO_FAT_MAGIC_64;
  const sliceCount = buffer.readUInt32BE(4);
  assert(sliceCount > 0 && sliceCount <= 8, `${label} has an invalid Mach-O slice count`);
  const entrySize = is64BitFat ? 32 : 20;
  const headerSize = 8 + sliceCount * entrySize;
  assert(headerSize <= buffer.length, `${label} has a truncated universal header`);
  const entries = [];
  for (let index = 0; index < sliceCount; index += 1) {
    const entryOffset = 8 + index * entrySize;
    const cpuType = buffer.readUInt32BE(entryOffset);
    const architecture = cpuType === 0x01000007
      ? "x86_64"
      : cpuType === 0x0100000c
        ? "arm64"
        : `cpu-0x${cpuType.toString(16)}`;
    const sliceOffset = is64BitFat
      ? toSafeNumber(buffer.readBigUInt64BE(entryOffset + 8), `${label} slice offset`)
      : buffer.readUInt32BE(entryOffset + 8);
    const sliceSize = is64BitFat
      ? toSafeNumber(buffer.readBigUInt64BE(entryOffset + 16), `${label} slice size`)
      : buffer.readUInt32BE(entryOffset + 12);
    assert(sliceSize > 0, `${label} has an empty ${architecture} slice`);
    assert(sliceOffset >= headerSize, `${label} ${architecture} slice overlaps the universal header`);
    assert(sliceOffset + sliceSize <= buffer.length, `${label} has an out-of-range ${architecture} slice`);
    entries.push({ architecture, cpuType, sliceOffset, sliceSize });
  }
  const byOffset = [...entries].sort((left, right) => left.sliceOffset - right.sliceOffset);
  for (let index = 1; index < byOffset.length; index += 1) {
    const previous = byOffset[index - 1];
    const current = byOffset[index];
    assert(
      previous.sliceOffset + previous.sliceSize <= current.sliceOffset,
      `${label} contains overlapping Mach-O slices`,
    );
  }
  const slices = entries.map(({ architecture, cpuType, sliceOffset, sliceSize }) =>
    inspectMachOSlice(
      buffer.subarray(sliceOffset, sliceOffset + sliceSize),
      architecture,
      cpuType,
      label,
    ));
  slices.sort((left, right) => compareText(left.architecture, right.architecture));
  const architectures = slices.map((slice) => slice.architecture);
  assert(JSON.stringify(architectures) === JSON.stringify(["arm64", "x86_64"]), `${label} must contain exactly arm64 and x86_64 slices`);
  return {
    format: "Mach-O universal",
    architectures,
    slices,
  };
}

export function inspectArm64MachO(buffer, label = "macOS provider binary") {
  assert(Buffer.isBuffer(buffer) && buffer.length >= 32, `${label} is too small to be a Mach-O 64-bit executable`);
  const slice = inspectMachOSlice(buffer, "arm64", 0x0100000c, label);
  return {
    format: "Mach-O 64-bit",
    architecture: "arm64",
    minimumOSVersion: slice.minimumOSVersion,
    sdkVersion: slice.sdkVersion,
  };
}

export function verifyVersionOutput(output, expectedVersion = "0.8.3") {
  const normalized = String(output).trim();
  assert(normalized === `cua-driver ${expectedVersion}`, `provider version output mismatch: ${normalized || "<empty>"}`);
  return normalized;
}

function inspectMachOSlice(buffer, architecture, expectedCpuType, label) {
  assert(buffer.length >= 32 && buffer.readUInt32LE(0) === MACHO_MAGIC_64, `${label} ${architecture} slice is not little-endian Mach-O 64-bit`);
  assert(buffer.readUInt32LE(4) === expectedCpuType, `${label} ${architecture} inner CPU type does not match its universal entry`);
  assert(buffer.readUInt32LE(12) === MACHO_FILETYPE_EXECUTE, `${label} ${architecture} slice is not MH_EXECUTE`);
  const commandCount = buffer.readUInt32LE(16);
  const commandBytes = buffer.readUInt32LE(20);
  assert(32 + commandBytes <= buffer.length, `${label} ${architecture} load commands are truncated`);
  let cursor = 32;
  let buildVersion;
  for (let index = 0; index < commandCount; index += 1) {
    assert(cursor + 8 <= 32 + commandBytes, `${label} ${architecture} has a truncated load command`);
    const command = buffer.readUInt32LE(cursor);
    const size = buffer.readUInt32LE(cursor + 4);
    assert(size >= 8 && cursor + size <= 32 + commandBytes, `${label} ${architecture} has an invalid load command size`);
    if (command === LC_BUILD_VERSION) {
      assert(!buildVersion, `${label} ${architecture} contains duplicate LC_BUILD_VERSION commands`);
      assert(size >= 24, `${label} ${architecture} has an invalid LC_BUILD_VERSION`);
      buildVersion = {
        platform: buffer.readUInt32LE(cursor + 8),
        minimumOSVersion: decodePackedVersion(buffer.readUInt32LE(cursor + 12)),
        sdkVersion: decodePackedVersion(buffer.readUInt32LE(cursor + 16)),
      };
    }
    cursor += size;
  }
  assert(buildVersion, `${label} ${architecture} is missing LC_BUILD_VERSION`);
  assert(buildVersion.platform === 1, `${label} ${architecture} does not target macOS`);
  return {
    architecture,
    minimumOSVersion: buildVersion.minimumOSVersion,
    sdkVersion: buildVersion.sdkVersion,
  };
}

function decodePackedVersion(value) {
  const major = value >>> 16;
  const minor = (value >>> 8) & 0xff;
  const patch = value & 0xff;
  return patch === 0 ? `${major}.${minor}` : `${major}.${minor}.${patch}`;
}

function toSafeNumber(value, label) {
  const number = Number(value);
  assert(Number.isSafeInteger(number), `${label} is outside the safe integer range`);
  return number;
}

function compareText(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function fail(message) {
  throw new Error(message);
}

function assert(condition, message) {
  if (!condition) fail(message);
}
