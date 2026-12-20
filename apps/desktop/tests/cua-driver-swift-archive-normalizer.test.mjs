import assert from "node:assert/strict";
import test from "node:test";

import {
  normalizeSwiftArchiveForReproducibility,
} from "../scripts/cua-driver-swift-archive-normalizer.mjs";

test("Swift archive normalization removes non-runtime module hashes and DWARF", () => {
  const object = swiftMachOFixture();
  const archive = archiveFixture("swift.o", object);
  const normalized = normalizeSwiftArchiveForReproducibility(archive);

  assert.equal(normalized.machoMembers, 1);
  assert.equal(normalized.normalizedSections, 1);
  assert.equal(normalized.normalizedDwarfSections, 1);
  assert.equal(normalized.bytes.length, archive.length);
  assert.deepEqual(normalized.bytes.subarray(0, 8), archive.subarray(0, 8));
  const differences = [];
  for (let index = 0; index < archive.length; index += 1) {
    if (archive[index] !== normalized.bytes[index]) differences.push(index);
  }
  assert.equal(differences.length, 28);
  for (const index of differences) assert.equal(normalized.bytes[index], 0);
});

test("Swift archive normalization accepts BSD extended names and fails closed", () => {
  const object = swiftMachOFixture();
  const extended = archiveFixture("CoreMedia.swift.o", object, true);
  assert.equal(normalizeSwiftArchiveForReproducibility(extended).normalizedSections, 1);
  assert.throws(
    () => normalizeSwiftArchiveForReproducibility(Buffer.from("not-an-archive")),
    /archive magic mismatch/u,
  );
  const withoutHash = Buffer.from(object);
  withoutHash.fill(0, 32 + 72, 32 + 72 + 16);
  assert.throws(
    () => normalizeSwiftArchiveForReproducibility(archiveFixture("plain.o", withoutHash)),
    /no module hashes/u,
  );
  const optional = normalizeSwiftArchiveForReproducibility(
    archiveFixture("plain.o", withoutHash),
    { allowMissingModuleHash: true },
  );
  assert.equal(optional.normalizedSections, 0);
  assert.equal(optional.normalizedDwarfSections, 1);
  for (const archive of [archiveFixture("data", Buffer.from("data")), archiveFixture("lib.rmeta", object)]) {
    assert.throws(
      () => normalizeSwiftArchiveForReproducibility(archive, { allowMissingModuleHash: true, allowMissingDwarf: true }),
      /no Mach-O members/u,
    );
  }
});

test("Swift archive normalization leaves Rust metadata members untouched", () => {
  const metadata = swiftMachOFixture();
  const object = swiftMachOFixture();
  const metadataArchive = archiveFixture("lib.rmeta", metadata);
  const objectArchive = archiveFixture("swift.o", object);
  const combined = Buffer.concat([metadataArchive, objectArchive.subarray(8)]);

  const normalized = normalizeSwiftArchiveForReproducibility(combined);
  assert.equal(normalized.machoMembers, 1);
  assert.equal(normalized.normalizedSections, 1);
  assert.equal(normalized.normalizedDwarfSections, 1);
  const metadataPayloadStart = 8 + 60;
  const metadataPayloadEnd = metadataPayloadStart + metadata.length;
  assert.deepEqual(
    normalized.bytes.subarray(metadataPayloadStart, metadataPayloadEnd),
    metadata,
  );
});

test("Swift bridge normalization clears local debug path references and preserves shared symbol strings", () => {
  const pathPrefix = "/private/tmp/cua-build-root";
  const headerSize = 32;
  const commandSize = 24;
  const symbolSize = 16;
  const name = Buffer.from(`${pathPrefix}/object.o\0`);
  const other = Buffer.from(`${pathPrefix}-other/object.o\0`);
  const names = Buffer.concat([Buffer.from([0]), name, other]);
  const symbols = [
    { type: 0x32, stringIndex: 1 }, // N_AST
    { type: 0x66, stringIndex: 1 }, // N_OSO
    { type: 0x0f, stringIndex: 1 }, // External section symbol sharing the full name
    { type: 0x0f, stringIndex: 3 }, // External section symbol sharing a suffix
    { type: 0x66, stringIndex: 1 + name.length },
  ];
  const symbolStart = headerSize + commandSize;
  const stringStart = symbolStart + symbols.length * symbolSize;
  const object = Buffer.alloc(stringStart + names.length);
  object.writeUInt32LE(0xfeedfacf);
  object.writeUInt32LE(1, 12);
  object.writeUInt32LE(1, 16);
  object.writeUInt32LE(commandSize, 20);
  object.writeUInt32LE(2, headerSize);
  object.writeUInt32LE(commandSize, headerSize + 4);
  object.writeUInt32LE(symbolStart, headerSize + 8);
  object.writeUInt32LE(symbols.length, headerSize + 12);
  object.writeUInt32LE(stringStart, headerSize + 16);
  object.writeUInt32LE(names.length, headerSize + 20);
  symbols.forEach(({ type, stringIndex }, index) => {
    const offset = symbolStart + index * symbolSize;
    object.writeUInt32LE(stringIndex, offset);
    object[offset + 4] = type;
  });
  names.copy(object, stringStart);
  const options = { pathPrefix, allowMissingModuleHash: true, allowMissingDwarf: true };
  const archive = archiveFixture("SwiftBridge.o", object);
  const expected = Buffer.from(object);
  expected.writeUInt32LE(0, symbolStart);
  expected.writeUInt32LE(0, symbolStart + symbolSize);
  assert.deepEqual(normalizeSwiftArchiveForReproducibility(archive, options).bytes, archiveFixture("SwiftBridge.o", expected));
  const plainArchive = archiveFixture("other.o", object);
  assert.deepEqual(normalizeSwiftArchiveForReproducibility(plainArchive, options).bytes, plainArchive);
  object.writeUInt32LE(object.length * 2, headerSize + 20);
  assert.throws(() => normalizeSwiftArchiveForReproducibility(archiveFixture("SwiftBridge.o", object), options), /table exceeds/u);
});

test("Swift archive normalization leaves non-Swift Mach-O DWARF untouched", () => {
  const plainObject = swiftMachOFixture();
  plainObject.fill(0, 32 + 72, 32 + 72 + 16);
  const plainArchive = archiveFixture("plain.o", plainObject);
  const swiftArchive = archiveFixture("swift.o", swiftMachOFixture());
  const combined = Buffer.concat([swiftArchive, plainArchive.subarray(8)]);

  const normalized = normalizeSwiftArchiveForReproducibility(combined);
  assert.equal(normalized.machoMembers, 2);
  assert.equal(normalized.normalizedSections, 1);
  assert.equal(normalized.normalizedDwarfSections, 1);
  assert.deepEqual(
    normalized.bytes.subarray(swiftArchive.length),
    plainArchive.subarray(8),
  );
});

function swiftMachOFixture() {
  const headerBytes = 32;
  const segmentBytes = 72;
  const sectionBytes = 80;
  const hashBytes = 16;
  const dwarfBytes = 12;
  const sectionCount = 2;
  const hashOffset = headerBytes + segmentBytes + sectionBytes * sectionCount;
  const dwarfOffset = hashOffset + hashBytes;
  const object = Buffer.alloc(dwarfOffset + dwarfBytes + 1);
  object.writeUInt32LE(0xfeedfacf, 0);
  object.writeUInt32LE(1, 16);
  object.writeUInt32LE(segmentBytes + sectionBytes * sectionCount, 20);
  object.writeUInt32LE(0x19, headerBytes);
  object.writeUInt32LE(segmentBytes + sectionBytes * sectionCount, headerBytes + 4);
  object.writeUInt32LE(sectionCount, headerBytes + 64);
  const section = headerBytes + segmentBytes;
  object.write("__swift_modhash", section, "ascii");
  object.write("__LLVM", section + 16, "ascii");
  object.writeBigUInt64LE(BigInt(hashBytes), section + 40);
  object.writeUInt32LE(hashOffset, section + 48);
  const dwarfSection = section + sectionBytes;
  object.write("__debug_str", dwarfSection, "ascii");
  object.write("__DWARF", dwarfSection + 16, "ascii");
  object.writeBigUInt64LE(BigInt(dwarfBytes), dwarfSection + 40);
  object.writeUInt32LE(dwarfOffset, dwarfSection + 48);
  for (let index = 0; index < hashBytes; index += 1) object[hashOffset + index] = index + 1;
  for (let index = 0; index < dwarfBytes; index += 1) object[dwarfOffset + index] = index + 17;
  object[object.length - 1] = 0xff;
  return object;
}

function archiveFixture(name, payload, extendedName = false) {
  const nameBytes = extendedName ? Buffer.from(name, "ascii") : Buffer.alloc(0);
  const archiveName = extendedName ? `#1/${nameBytes.length}` : `${name}/`;
  const memberSize = nameBytes.length + payload.length;
  const header = Buffer.from([
    archiveName.padEnd(16),
    "0".padEnd(12),
    "0".padEnd(6),
    "0".padEnd(6),
    "100644".padEnd(8),
    String(memberSize).padEnd(10),
    "`\n",
  ].join(""), "ascii");
  const padding = memberSize % 2 ? Buffer.from("\n") : Buffer.alloc(0);
  return Buffer.concat([Buffer.from("!<arch>\n"), header, nameBytes, payload, padding]);
}
