export const MAX_AUDIO_BYTES = 25 * 1024 * 1024;
export const AUDIO_PROBE_BYTES = 64 * 1024;

const audioTypes = new Map([
  [".wav", "audio/wav"],
  [".mp3", "audio/mpeg"],
  [".ogg", "audio/ogg"],
  [".webm", "audio/webm"],
]);

export function audioContentType(extension: string): string | undefined {
  return audioTypes.get(extension.toLowerCase());
}

// Bound signature inspection independently of file length. Decoding stays in the player.
export function matchesAudioHeader(bytes: Buffer, type: string): boolean {
  const header = bytes.subarray(0, AUDIO_PROBE_BYTES);
  const starts = (value: string, offset = 0) => header.toString("latin1", offset, offset + value.length) === value;
  switch (type) {
    case "audio/wav":
      return header.length >= 44 && starts("RIFF") && starts("WAVE", 8) && header.includes("fmt ", 12);
    case "audio/mpeg": {
      let offset = 0;
      if (starts("ID3")) {
        if (header.length < 10 || header.subarray(6, 10).some(byte => byte > 127)) return false;
        offset = 10 + header.subarray(6, 10).reduce((size, byte) => size * 128 + byte, 0);
        if (offset >= header.length) return offset >= AUDIO_PROBE_BYTES && header.length === AUDIO_PROBE_BYTES;
      }
      if (offset + 4 > header.length) return false;
      const frame = header.readUInt16BE(offset);
      const info = header.readUInt8(offset + 2);
      return (frame & 0xffe6) === 0xffe2 && (frame & 0x18) !== 8 && (info & 0xf0) !== 0xf0 && (info & 12) !== 12;
    }
    case "audio/ogg":
      return starts("OggS\x00") && (header.includes("OpusHead") || header.includes("\x01vorbis") || header.includes("FLAC"));
    case "audio/webm":
      return header.length > 4 && header.readUInt32BE(0) === 0x1a45dfa3 && header.includes("webm")
        && (header.includes("A_OPUS") || header.includes("A_VORBIS")) && !header.includes("V_VP") && !header.includes("V_AV1");
    default:
      return false;
  }
}
