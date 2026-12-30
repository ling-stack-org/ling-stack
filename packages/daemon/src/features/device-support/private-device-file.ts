import { createHash } from "node:crypto";
import { constants, closeSync, fstatSync, openSync, readFileSync } from "node:fs";
import { isAbsolute } from "node:path";

export function readPrivateDeviceFile(path: string, maximum: number): string {
  if (!isAbsolute(path) || !process.getuid)
    throw new Error("Device configuration requires an absolute owner-only POSIX credential path.");
  let fd: number;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (cause) {
    throw new Error("Cannot open the configured private device file.", { cause });
  }
  try {
    const stat = fstatSync(fd);
    if (
      !stat.isFile() ||
      stat.uid !== process.getuid() ||
      (stat.mode & 0o077) !== 0 ||
      stat.size < 1 ||
      stat.size > maximum
    ) {
      throw new Error(
        "Device configuration must use bounded regular files accessible only to their owner.",
      );
    }
    return readFileSync(fd, "utf8");
  } finally {
    closeSync(fd);
  }
}

/** Returns the stable digest used to compare bearer credentials without retaining their values. */
export function privateCredentialFingerprint(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}
