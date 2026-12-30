import {
  isPcInstallerScopeV1,
  type PcInstallerScopeV1,
} from "@ling-stack/contracts";

import { readPrivateDeviceFile } from "./private-device-file.js";

export interface PcInstallerConfigurationV1 {
  readonly allowedScopes: readonly PcInstallerScopeV1[];
}

/** Reads only installation scopes. Commands and executor details are never configuration data. */
export function readPcInstallerConfiguration(path: string): PcInstallerConfigurationV1 {
  let value: unknown;
  try {
    value = JSON.parse(readPrivateDeviceFile(path, 64 * 1024)) as unknown;
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    throw new Error("Invalid PC installer configuration JSON.");
  }
  if (!isRecord(value)
    || Object.keys(value).some(key => key !== "allowedScopes")
    || !Array.isArray(value.allowedScopes)
    || value.allowedScopes.length === 0
    || value.allowedScopes.length > 64
    || !value.allowedScopes.every(isPcInstallerScopeV1)) {
    throw new Error("PC installer configuration requires one to 64 valid allowlisted scopes.");
  }
  return { allowedScopes: value.allowedScopes.map(scope => structuredClone(scope)) };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
