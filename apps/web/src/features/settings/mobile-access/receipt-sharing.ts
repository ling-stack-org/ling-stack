import { validateReceiptSharingConfiguration } from "@ling-stack/remote-protocol";
import type { DesktopMobileAccessStatus, DesktopReceiptSharingConfiguration } from "../../../../../desktop/shared/desktop-capabilities.js";

export function receiptSharingScope(status: DesktopMobileAccessStatus | undefined): string | undefined {
  if (!status?.enabled || !status.listener.listening || !status.pairedDevice) return undefined;
  return JSON.stringify([status.gatewayId, status.gatewayIdentityFingerprint, status.gatewayOrigin, status.workspaceBindingId,
    status.pairedDevice.deviceId, status.pairedDevice.pairedAt]);
}

export async function readReceiptSharingFiles(files: readonly File[]): Promise<DesktopReceiptSharingConfiguration> {
  if ((files.length !== 1 && files.length !== 3) || files.some(file => file.size === 0 || file.size > 64 * 1024)) {
    throw new Error("Invalid receipt sharing files");
  }
  const records: unknown[] = await Promise.all(files.map(async file => JSON.parse(await file.text()) as unknown));
  if (records.length === 1) return validateReceiptSharingConfiguration(records[0]);
  const byRole: Record<string, unknown> = {};
  for (const record of records) {
    if (!record || typeof record !== "object" || Array.isArray(record)) throw new Error("Invalid public record");
    const role = "peerKind" in record ? record.peerKind : "server";
    const key = role === "pc" ? "pcEnrollment" : role === "mobile" ? "mobileEnrollment" : role === "server" ? "server" : undefined;
    if (!key || Object.hasOwn(byRole, key)) throw new Error("Invalid public record role");
    byRole[key] = record;
  }
  return validateReceiptSharingConfiguration(byRole);
}
