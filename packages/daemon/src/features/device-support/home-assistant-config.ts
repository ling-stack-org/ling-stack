import { isDeviceSecretReferenceV1 } from "@ling-stack/contracts";
import { assertDeviceSecretResolution, type DeviceSecretBrokerV1, type HomeAssistantAdapterOptions } from "@ling-stack/core";
import { readPrivateDeviceFile } from "./private-device-file.js";

interface HomeAssistantConfiguration {
  readonly baseUrl: string;
  readonly token: HomeAssistantAdapterOptions["token"];
  readonly entities: ReadonlySet<string>;
  readonly reloadEntities: ReadonlySet<string>;
  readonly automationEntities: ReadonlySet<string>;
}

export function readHomeAssistantConfiguration(path: string, broker?: DeviceSecretBrokerV1): HomeAssistantConfiguration {
  let row: unknown;
  try {
    row = JSON.parse(readPrivateDeviceFile(path, 32_768));
  } catch (cause) {
    if (!(cause instanceof SyntaxError)) throw cause;
    throw new Error("Invalid Home Assistant configuration JSON.");
  }
  if (
    !row ||
    typeof row !== "object" ||
    Array.isArray(row) ||
    Object.keys(row).some((key) => !["baseUrl", "tokenFile", "tokenRef", "entities", "reloadEntities", "automationEntities"].includes(key)) ||
    !("baseUrl" in row) ||
    typeof row.baseUrl !== "string" ||
    !URL.canParse(row.baseUrl) ||
    ("tokenFile" in row) === ("tokenRef" in row) ||
    !("entities" in row) ||
    !Array.isArray(row.entities) ||
    !row.entities.length ||
    row.entities.length > 256 ||
    !row.entities.every((id) => typeof id === "string" && id.length <= 255 && /^[a-z0-9_]+\.[a-z0-9_]+$/.test(id)) ||
    ("reloadEntities" in row && (!Array.isArray(row.reloadEntities) || row.reloadEntities.length > 256
      || !row.reloadEntities.every((id) => typeof id === "string" && id.length <= 255 && /^[a-z0-9_]+\.[a-z0-9_]+$/.test(id)))) ||
    ("automationEntities" in row && (!Array.isArray(row.automationEntities) || row.automationEntities.length > 256
      || !row.automationEntities.every((id) => typeof id === "string" && id.length <= 255 && /^automation\.[a-z0-9_]+$/.test(id))))
  ) {
    throw new Error("Select a Home Assistant HTTPS origin, one credential source and explicit entities.");
  }
  const url = new URL(row.baseUrl);
  if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("Home Assistant requires an HTTPS origin without embedded credentials.");
  }
  const entities = new Set(row.entities as string[]);
  const reloadEntities = new Set(("reloadEntities" in row && Array.isArray(row.reloadEntities) ? row.reloadEntities : []) as string[]);
  const automationEntities = new Set(("automationEntities" in row && Array.isArray(row.automationEntities) ? row.automationEntities : []) as string[]);
  if ("tokenFile" in row && typeof row.tokenFile === "string") {
    const path = row.tokenFile;
    const token = () => {
      const value = readPrivateDeviceFile(path, 8192).trim();
      if (!value || /\s/u.test(value)) throw new Error("The configured Home Assistant token is invalid.");
      return value;
    };
    token();
    return { baseUrl: url.origin, token, entities, reloadEntities, automationEntities };
  }
  if (!("tokenRef" in row) || !isDeviceSecretReferenceV1(row.tokenRef) || row.tokenRef.purpose !== "home-assistant-api" || !broker) {
    throw new Error("Home Assistant requires a target-bound API credential and a configured device broker.");
  }
  const reference = row.tokenRef;
  return { baseUrl: url.origin, entities, reloadEntities, automationEntities, token: ({ actionId, targetDeviceId, now }) => {
    if (targetDeviceId !== reference.targetDeviceId || Date.parse(now) >= Date.parse(reference.expiresAt)) {
      throw new Error("Home Assistant credential binding is not current.");
    }
    const result = broker.resolve({ actionId, targetDeviceId, reference, now });
    assertDeviceSecretResolution(reference, result);
    return result.value;
  } };
}
