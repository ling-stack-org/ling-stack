export function makeWindowsPe({ machine = 0x8664, signed = false, uiAccess = false } = {}): Buffer {
  const manifest = Buffer.from(
    `<assembly><trustInfo><security><requestedPrivileges><requestedExecutionLevel level="asInvoker" uiAccess="${uiAccess}"/></requestedPrivileges></security></trustInfo></assembly>`,
    "utf8",
  );
  const buffer = Buffer.alloc(0x800);
  const peOffset = 0x80;
  const optionalHeaderOffset = peOffset + 24;
  const optionalHeaderSize = 0xf0;
  const sectionTableOffset = optionalHeaderOffset + optionalHeaderSize;
  const resourceOffset = 0x200;
  const resourceRva = 0x1000;
  buffer.write("MZ", 0, "ascii");
  buffer.writeUInt32LE(peOffset, 0x3c);
  buffer.write("PE\0\0", peOffset, "binary");
  buffer.writeUInt16LE(machine, peOffset + 4);
  buffer.writeUInt16LE(1, peOffset + 6);
  buffer.writeUInt16LE(optionalHeaderSize, peOffset + 20);
  buffer.writeUInt16LE(0x20b, optionalHeaderOffset);
  const dataDirectoryOffset = optionalHeaderOffset + 112;
  buffer.writeUInt32LE(resourceRva, dataDirectoryOffset + 2 * 8);
  buffer.writeUInt32LE(0x200, dataDirectoryOffset + 2 * 8 + 4);
  buffer.writeUInt32LE(0x400, sectionTableOffset + 8);
  buffer.writeUInt32LE(resourceRva, sectionTableOffset + 12);
  buffer.writeUInt32LE(0x400, sectionTableOffset + 16);
  buffer.writeUInt32LE(resourceOffset, sectionTableOffset + 20);

  writeResourceDirectory(buffer, resourceOffset, 24, 0x80000020);
  writeResourceDirectory(buffer, resourceOffset + 0x20, 1, 0x80000040);
  writeResourceDirectory(buffer, resourceOffset + 0x40, 1033, 0x60);
  buffer.writeUInt32LE(resourceRva + 0x80, resourceOffset + 0x60);
  buffer.writeUInt32LE(manifest.byteLength, resourceOffset + 0x64);
  manifest.copy(buffer, resourceOffset + 0x80);
  setPeCertificateTable(buffer, signed);
  return buffer;
}

function writeResourceDirectory(buffer: Buffer, offset: number, id: number, target: number): void {
  buffer.writeUInt16LE(1, offset + 14);
  buffer.writeUInt32LE(id, offset + 16);
  buffer.writeUInt32LE(target, offset + 20);
}

export function setPeCertificateTable(buffer: Buffer, present: boolean): void {
  const peOffset = buffer.readUInt32LE(0x3c);
  const optionalHeaderOffset = peOffset + 24;
  const certificateDirectoryOffset = optionalHeaderOffset + 112 + 4 * 8;
  buffer.writeUInt32LE(present ? 0x700 : 0, certificateDirectoryOffset);
  buffer.writeUInt32LE(present ? 0x20 : 0, certificateDirectoryOffset + 4);
}
