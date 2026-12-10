import { createHash } from "node:crypto";

const PE_MACHINE_AMD64 = 0x8664;
const PE32_PLUS_MAGIC = 0x20b;
const PE_RESOURCE_DIRECTORY_INDEX = 2;
const PE_SECURITY_DIRECTORY_INDEX = 4;
const RT_MANIFEST = 24;

/** @param {Buffer} buffer */
export function inspectWindowsPe(buffer, label = "Windows provider binary") {
  assert(Buffer.isBuffer(buffer) && buffer.length >= 0x100, `${label} is too small to be a PE executable`);
  assert(buffer[0] === 0x4d && buffer[1] === 0x5a, `${label} is missing the DOS MZ header`);
  const peOffset = readU32LE(buffer, 0x3c, label);
  assert(peOffset >= 0x40 && peOffset + 24 <= buffer.length, `${label} has an invalid PE header offset`);
  assert(buffer.subarray(peOffset, peOffset + 4).equals(Buffer.from([0x50, 0x45, 0, 0])), `${label} is missing the PE signature`);

  const machine = readU16LE(buffer, peOffset + 4, label);
  assert(machine === PE_MACHINE_AMD64, `${label} must target Windows x86_64 (PE machine 0x8664)`);
  const sectionCount = readU16LE(buffer, peOffset + 6, label);
  const optionalHeaderSize = readU16LE(buffer, peOffset + 20, label);
  const optionalHeaderOffset = peOffset + 24;
  assert(optionalHeaderSize >= 112 + 16 * 8, `${label} has an incomplete PE32+ optional header`);
  assert(optionalHeaderOffset + optionalHeaderSize <= buffer.length, `${label} has an invalid PE32+ optional header`);
  assert(readU16LE(buffer, optionalHeaderOffset, label) === PE32_PLUS_MAGIC, `${label} must be PE32+`);

  const dataDirectoryOffset = optionalHeaderOffset + 112;
  const resourceRva = readU32LE(buffer, dataDirectoryOffset + PE_RESOURCE_DIRECTORY_INDEX * 8, label);
  const resourceSize = readU32LE(buffer, dataDirectoryOffset + PE_RESOURCE_DIRECTORY_INDEX * 8 + 4, label);
  const certificateTableOffset = readU32LE(buffer, dataDirectoryOffset + PE_SECURITY_DIRECTORY_INDEX * 8, label);
  const certificateTableSize = readU32LE(buffer, dataDirectoryOffset + PE_SECURITY_DIRECTORY_INDEX * 8 + 4, label);
  const sectionTableOffset = optionalHeaderOffset + optionalHeaderSize;
  assert(sectionTableOffset + sectionCount * 40 <= buffer.length, `${label} has a truncated section table`);
  const sections = [];
  for (let index = 0; index < sectionCount; index += 1) {
    const offset = sectionTableOffset + index * 40;
    sections.push({
      virtualSize: readU32LE(buffer, offset + 8, label),
      virtualAddress: readU32LE(buffer, offset + 12, label),
      rawSize: readU32LE(buffer, offset + 16, label),
      rawOffset: readU32LE(buffer, offset + 20, label),
    });
  }
  assert(resourceRva > 0 && resourceSize > 0, `${label} is missing its manifest resource directory`);
  const resourceOffset = rvaToOffset(resourceRva, sections, buffer.length, label);
  const manifestBytes = extractManifestResource(buffer, resourceOffset, resourceRva, sections, label);
  const manifestText = decodeManifest(manifestBytes, label);
  const execution = parseRequestedExecutionLevel(manifestText, label);

  return {
    format: "PE32+",
    machine: "0x8664",
    architecture: "x86_64",
    embeddedCertificateTablePresent: certificateTableOffset > 0 || certificateTableSize > 0,
    manifest: {
      sha256: createHash("sha256").update(manifestBytes).digest("hex"),
      executionLevel: execution.level,
      uiAccess: execution.uiAccess,
    },
  };
}

function extractManifestResource(buffer, resourceOffset, resourceRva, sections, label) {
  const typeEntry = findResourceId(buffer, resourceOffset, resourceOffset, RT_MANIFEST, label);
  const typeDirectory = resourceSubdirectory(buffer, resourceOffset, typeEntry, label);
  const nameEntry = firstResourceIdEntry(buffer, resourceOffset, typeDirectory, label);
  const languageDirectory = resourceSubdirectory(buffer, resourceOffset, nameEntry, label);
  const languageEntry = firstResourceIdEntry(buffer, resourceOffset, languageDirectory, label);
  assert((languageEntry.offset & 0x80000000) === 0, `${label} manifest language entry does not reference data`);
  const dataEntryOffset = resourceOffset + languageEntry.offset;
  assert(dataEntryOffset + 16 <= buffer.length, `${label} manifest data entry is truncated`);
  const dataRva = buffer.readUInt32LE(dataEntryOffset);
  const dataSize = buffer.readUInt32LE(dataEntryOffset + 4);
  const dataOffset = rvaToOffset(dataRva, sections, buffer.length, label);
  assert(dataRva >= resourceRva && dataOffset + dataSize <= buffer.length, `${label} manifest bytes are out of range`);
  return buffer.subarray(dataOffset, dataOffset + dataSize);
}

function findResourceId(buffer, resourceBase, directoryOffset, id, label) {
  return resourceEntries(buffer, resourceBase, directoryOffset, label)
    .find((entry) => entry.id === id) ?? fail(`${label} is missing RT_MANIFEST/${id}`);
}

function firstResourceIdEntry(buffer, resourceBase, directoryOffset, label) {
  const entries = resourceEntries(buffer, resourceBase, directoryOffset, label).filter((entry) => entry.id !== undefined);
  assert(entries.length > 0, `${label} manifest resource directory is empty`);
  entries.sort((left, right) => left.id - right.id);
  return entries[0];
}

function resourceEntries(buffer, resourceBase, directoryOffset, label) {
  assert(directoryOffset >= resourceBase && directoryOffset + 16 <= buffer.length, `${label} resource directory is out of range`);
  const named = buffer.readUInt16LE(directoryOffset + 12);
  const ids = buffer.readUInt16LE(directoryOffset + 14);
  const count = named + ids;
  assert(count <= 256 && directoryOffset + 16 + count * 8 <= buffer.length, `${label} resource entries are truncated`);
  const entries = [];
  for (let index = 0; index < count; index += 1) {
    const offset = directoryOffset + 16 + index * 8;
    const name = buffer.readUInt32LE(offset);
    entries.push({
      id: (name & 0x80000000) === 0 ? name & 0xffff : undefined,
      offset: buffer.readUInt32LE(offset + 4),
    });
  }
  return entries;
}

function resourceSubdirectory(buffer, resourceBase, entry, label) {
  assert((entry.offset & 0x80000000) !== 0, `${label} manifest resource entry is not a directory`);
  const offset = resourceBase + (entry.offset & 0x7fffffff);
  assert(offset < buffer.length, `${label} manifest resource subdirectory is out of range`);
  return offset;
}

function rvaToOffset(rva, sections, bufferLength, label) {
  for (const section of sections) {
    const length = Math.max(section.virtualSize, section.rawSize);
    if (rva < section.virtualAddress || rva >= section.virtualAddress + length) continue;
    const offset = section.rawOffset + (rva - section.virtualAddress);
    assert(offset < bufferLength, `${label} RVA resolves outside the file`);
    return offset;
  }
  fail(`${label} RVA 0x${rva.toString(16)} is outside every section`);
}

function decodeManifest(buffer, label) {
  let text;
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    text = buffer.subarray(2).toString("utf16le");
  } else {
    text = buffer.toString("utf8");
  }
  text = text.replaceAll("\0", "").trim();
  assert(text.startsWith("<?xml") || text.startsWith("<assembly"), `${label} manifest is not XML`);
  return text;
}

function parseRequestedExecutionLevel(text, label) {
  const matches = [...text.matchAll(/<requestedExecutionLevel\b([^>]*)\/?\s*>/gu)];
  assert(matches.length === 1, `${label} must contain exactly one requestedExecutionLevel`);
  const attributes = Object.fromEntries(
    [...matches[0][1].matchAll(/([A-Za-z][A-Za-z0-9]*)\s*=\s*"([^"]*)"/gu)]
      .map((match) => [match[1], match[2]]),
  );
  assert(Object.keys(attributes).sort().join(",") === "level,uiAccess", `${label} requestedExecutionLevel attributes changed`);
  assert(attributes.level === "asInvoker", `${label} execution level must be asInvoker`);
  assert(attributes.uiAccess === "true" || attributes.uiAccess === "false", `${label} uiAccess must be explicit`);
  return { level: attributes.level, uiAccess: attributes.uiAccess === "true" };
}

function readU16LE(buffer, offset, label) {
  assert(offset >= 0 && offset + 2 <= buffer.length, `${label} read is out of range`);
  return buffer.readUInt16LE(offset);
}

function readU32LE(buffer, offset, label) {
  assert(offset >= 0 && offset + 4 <= buffer.length, `${label} read is out of range`);
  return buffer.readUInt32LE(offset);
}

function fail(message) {
  throw new Error(message);
}

function assert(condition, message) {
  if (!condition) fail(message);
}
