import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type {
  ManagedPluginDescriptor,
  ManagedPluginPackageRecord,
  ManagedPluginStoreFacet,
  McpStoreFacet,
  RunStorePathsFacet,
} from "@ling-stack/core";
import { HttpError } from "../../errors.js";
import type { McpBroker } from "../../context.js";
import type { SecretResolver } from "@ling-stack/core";
import { getBundledPluginPackage } from "./source-index.js";
import { materializeBundledPluginPackage } from "./package-cache.js";
import {
  createCuaDriverMcpServerInput,
  CUA_DRIVER_MCP_SERVER_ID,
  CUA_DRIVER_PLUGIN_ID,
  CUA_DRIVER_UNSUPPORTED_PLATFORM_MESSAGE,
  isCuaDriverPlatformSupported,
  resolveCuaDriverCommand,
  applyCuaDriverToolApprovalOverrides,
} from "./presets.js";
import { createPluginHealthSnapshot, ensureManagedPluginRecord } from "./catalog.js";
import { checkCuaDriverProviderHealth } from "./provider-health.js";
import { pluginHealthFromMcpSnapshot } from "./cua-driver-activation.js";
import type { LoadedPluginPackage } from "./manifest.js";
import {
  CHROME_BROWSER_MCP_SERVER_ID,
  CHROME_BROWSER_PLUGIN_ID,
  OFFICE_DOCUMENTS_MCP_SERVER_ID,
  OFFICE_DOCUMENTS_PLUGIN_ID,
  OFFICE_PROCESSING_PLUGIN_ID,
  PDF_DOCUMENTS_PLUGIN_ID,
} from "@ling-stack/contracts";
import {
  checkDocumentProcessingRuntime,
  OFFICE_PROCESSING_RUNTIME_PLUGIN_ID,
  PDF_DOCUMENTS_RUNTIME_PLUGIN_ID,
} from "../document-processing/runtime-client.js";

type ManagedPluginInstallStore =
  ManagedPluginStoreFacet &
  McpStoreFacet &
  RunStorePathsFacet;

export interface PluginInstallResult {
  readonly descriptor: ManagedPluginDescriptor;
  readonly packageRecord: ManagedPluginPackageRecord;
}

/** Materialize only declarative MCP contributions from a verified remote package. */
export async function linkVerifiedPluginContributions(input: {
  readonly store: ManagedPluginInstallStore;
  readonly pluginPackage: LoadedPluginPackage;
  readonly enabled: boolean;
  readonly now: string;
}): Promise<void> {
  const linked: Array<{
    readonly contributionKind: "mcp-server";
    readonly contributionId: string;
    readonly linkedResourceId: string;
    readonly enabled: boolean;
  }> = [];
  for (const contribution of input.pluginPackage.manifest.contributions) {
    if (contribution.kind !== "mcp-server") continue;
    const filePath = resolve(input.pluginPackage.packageRoot, contribution.path);
    const raw = JSON.parse(await readFile(filePath, "utf8")) as Record<string, unknown>;
    const transport = toMcpTransport(raw);
    // Cua's declarative contribution keeps its manifest-facing id while the
    // runtime uses the canonical server id shared by the provider lease and
    // health checks. Every other remote contribution uses its own id.
    const linkedResourceId = input.pluginPackage.manifest.id === CUA_DRIVER_PLUGIN_ID
      && contribution.id === "mcp:cua-driver"
      ? CUA_DRIVER_MCP_SERVER_ID
      : input.pluginPackage.manifest.id === CHROME_BROWSER_PLUGIN_ID
        && contribution.id === "mcp:official-chrome-browser"
        ? CHROME_BROWSER_MCP_SERVER_ID
        : input.pluginPackage.manifest.id === OFFICE_DOCUMENTS_PLUGIN_ID
          && contribution.id === "mcp:official-office-documents"
          ? OFFICE_DOCUMENTS_MCP_SERVER_ID
          : contribution.id;
    const existing = input.store.getMcpServer(linkedResourceId);
    const serviceOwnsTransport = input.pluginPackage.manifest.id === CHROME_BROWSER_PLUGIN_ID
      || input.pluginPackage.manifest.id === OFFICE_DOCUMENTS_PLUGIN_ID;
    const server = existing
      ? input.store.updateMcpServer(existing.id, serviceOwnsTransport
        ? { displayName: input.pluginPackage.manifest.displayName, enabled: input.enabled }
        : { displayName: input.pluginPackage.manifest.displayName, transport, enabled: input.enabled }, input.now)
        && input.store.getMcpServer(existing.id)
      : input.store.createMcpServer({
          id: linkedResourceId,
          displayName: input.pluginPackage.manifest.displayName,
          transport,
          enabled: input.enabled,
          required: false,
        }, input.now);
    if (!server) throw new Error(`Failed to materialize plugin MCP contribution: ${contribution.id}`);
    linked.push({
      contributionKind: "mcp-server",
      contributionId: contribution.id,
      linkedResourceId: server.id,
      enabled: input.enabled,
    });
  }
  if (linked.length > 0) input.store.replaceManagedPluginContributions(input.pluginPackage.id, linked, input.now);
}

export async function installBundledPluginPackage(input: {
  readonly cwd: string;
  readonly store: ManagedPluginInstallStore;
  readonly pluginId: string;
  readonly options: Readonly<Record<string, unknown>>;
  readonly now: string;
}): Promise<PluginInstallResult> {
  const pluginPackage = getBundledPluginPackage(input.pluginId);
  if (!pluginPackage) {
    throw new HttpError(404, "plugin_package_not_found", `Plugin package not found: ${input.pluginId}`);
  }
  const descriptor = pluginPackage.validation.compiledDescriptor;
  if (!pluginPackage.validation.ok || !descriptor) {
    throw new HttpError(400, "plugin_package_invalid", "Plugin package validation failed.");
  }

  if (input.pluginId === "official:cua-driver") {
    validateCuaInstallEnvironment(input.store, descriptor, input.options, input.now);
    assertBundledCuaMcpServerOwnershipMigratable(input.store, descriptor);
  }

  const materialized = materializeBundledPluginPackage({
    paths: input.store.paths,
    pluginPackage,
    now: input.now,
  });
  const packageRecord = input.store.upsertManagedPluginPackage({
    pluginId: descriptor.id,
    sourceKind: descriptor.sourceKind,
    version: descriptor.version,
    status: "installed",
    cacheRef: materialized.cacheRef,
    packageHash: materialized.packageHash,
    manifestJson: JSON.stringify(materialized.loadedPackage.manifest),
    uninstalledAt: undefined,
  }, input.now);

  const record = ensureManagedPluginRecord({
    store: input.store,
    descriptor,
    enabled: input.store.getManagedPlugin(descriptor.id)?.enabled ?? false,
    now: input.now,
  });

  if (descriptor.id === "official:cua-driver") {
    linkCuaMcpServer({
      store: input.store,
      descriptor,
      enabled: record.enabled,
      options: input.options,
      now: input.now,
    });
  }

  input.store.appendManagedPluginEvent({
    pluginId: descriptor.id,
    type: "installed",
    actor: "local-user",
    message: "Plugin package installed.",
    data: {
      sourceKind: descriptor.sourceKind,
      version: descriptor.version,
      cacheRef: packageRecord.cacheRef,
      packageHash: packageRecord.packageHash,
    },
  }, input.now);

  return { descriptor, packageRecord };
}

export function uninstallManagedPluginPackage(input: {
  readonly store: ManagedPluginInstallStore;
  readonly descriptor: ManagedPluginDescriptor;
  readonly reason?: string;
  readonly now: string;
}): ManagedPluginPackageRecord | undefined {
  const packageRecord = input.store.markManagedPluginPackageUninstalled(input.descriptor.id, input.now);
  input.store.updateManagedPlugin(input.descriptor.id, {
    enabled: false,
    disabledReason: input.reason ?? "Plugin package uninstalled.",
  }, input.now);
  const contributions = input.store.listManagedPluginContributions(input.descriptor.id);
  input.store.replaceManagedPluginContributions(
    input.descriptor.id,
    contributions.map((contribution) => ({
      contributionKind: contribution.contributionKind,
      contributionId: contribution.contributionId,
      linkedResourceId: contribution.linkedResourceId,
      enabled: false,
    })),
    input.now,
  );
  for (const contribution of contributions) {
    if (contribution.contributionKind === "mcp-server" && contribution.linkedResourceId) {
      const server = input.store.getMcpServer(contribution.linkedResourceId);
      if (server) {
        input.store.updateMcpServer(server.id, { enabled: false }, input.now);
      }
    }
  }
  input.store.appendManagedPluginEvent({
    pluginId: input.descriptor.id,
    type: "uninstalled",
    actor: "local-user",
    message: input.reason ? `Plugin package uninstalled: ${input.reason}` : "Plugin package uninstalled.",
    data: { packageStatus: packageRecord?.status ?? "missing" },
  }, input.now);
  return packageRecord;
}

export async function refreshManagedPluginPackage(input: {
  readonly cwd: string;
  readonly store: ManagedPluginInstallStore;
  readonly pluginId: string;
  readonly options: Readonly<Record<string, unknown>>;
  readonly now: string;
}): Promise<PluginInstallResult> {
  const result = await installBundledPluginPackage(input);
  input.store.appendManagedPluginEvent({
    pluginId: result.descriptor.id,
    type: "package_refreshed",
    actor: "local-user",
    message: "Plugin package refreshed.",
    data: {
      cacheRef: result.packageRecord.cacheRef,
      packageHash: result.packageRecord.packageHash,
    },
  }, input.now);
  return result;
}

export async function checkInstalledPluginRuntimeDependencies(input: {
  readonly descriptor: ManagedPluginDescriptor;
  readonly store: ManagedPluginInstallStore;
  readonly mcpBroker: McpBroker;
  readonly secretResolver: SecretResolver;
  readonly now: string;
}): Promise<void> {
  if (input.descriptor.id === PDF_DOCUMENTS_PLUGIN_ID || input.descriptor.id === OFFICE_PROCESSING_PLUGIN_ID) {
    if (process.env.LING_DOCUMENT_PROCESSING_MODE === "plugin") {
      const packageRecord = input.store.getManagedPluginPackage(input.descriptor.id);
      if (!packageRecord || packageRecord.status !== "installed") {
        throw new HttpError(400, "document_processing_plugin_not_installed", "Document processing plugin package is not installed.");
      }
    }
    try {
      const health = await checkDocumentProcessingRuntime(input.descriptor.id === PDF_DOCUMENTS_PLUGIN_ID
        ? PDF_DOCUMENTS_RUNTIME_PLUGIN_ID : OFFICE_PROCESSING_RUNTIME_PLUGIN_ID);
      input.store.upsertManagedPluginHealthSnapshot(createPluginHealthSnapshot({
        pluginId: input.descriptor.id,
        now: input.now,
        status: "ready",
        details: health,
      }), input.now);
    } catch (error) {
      input.store.upsertManagedPluginHealthSnapshot(createPluginHealthSnapshot({
        pluginId: input.descriptor.id,
        now: input.now,
        status: "failed",
        message: error instanceof Error ? error.message : String(error),
        details: { errorCode: error && typeof error === "object" && "code" in error ? error.code : "document_processing_runtime_unavailable" },
      }), input.now);
      throw new HttpError(400, "document_processing_runtime_unavailable", "Document processing runtime is not ready.");
    }
    return;
  }
  if (input.descriptor.id !== "official:cua-driver") {
    return;
  }
  const server = input.store.getMcpServer(CUA_DRIVER_MCP_SERVER_ID);
  if (!server) {
    throw new HttpError(400, "plugin_linked_resource_missing", "Plugin linked MCP server is missing.");
  }
  assertExclusiveBundledCuaMcpServerOwnership({
    store: input.store,
    descriptor: input.descriptor,
    now: input.now,
  });
  let checked;
  try {
    checked = await input.mcpBroker.checkServer(server, {
      secretResolver: input.secretResolver,
      now: () => input.now,
    });
  } catch (error) {
    input.store.upsertManagedPluginHealthSnapshot(createPluginHealthSnapshot({
      pluginId: input.descriptor.id,
      now: input.now,
      status: "failed",
      message: error instanceof Error ? error.message : String(error),
      details: { errorCode: "plugin_provider_unavailable" },
    }), input.now);
    throw new HttpError(400, "plugin_provider_unavailable", "Cua Driver MCP server could not be checked.");
  }
  input.store.upsertMcpStatusSnapshot(checked.statusSnapshot, input.now);
  if (checked.statusSnapshot.status !== "ready") {
    input.store.upsertManagedPluginHealthSnapshot(
      pluginHealthFromMcpSnapshot(input.descriptor.id, checked.statusSnapshot),
      input.now,
    );
    throw new HttpError(
      400,
      checked.statusSnapshot.errorCode ?? "plugin_provider_unavailable",
      checked.statusSnapshot.message ?? "Cua Driver MCP server is not ready.",
    );
  }
  let listed;
  try {
    listed = await input.mcpBroker.listTools(server, {
      secretResolver: input.secretResolver,
      now: () => input.now,
    });
  } catch (error) {
    input.store.upsertManagedPluginHealthSnapshot(createPluginHealthSnapshot({
      pluginId: input.descriptor.id,
      now: input.now,
      status: "failed",
      message: error instanceof Error ? error.message : String(error),
      details: { errorCode: "plugin_provider_unavailable" },
    }), input.now);
    throw new HttpError(400, "plugin_provider_unavailable", "Cua Driver tools could not be listed.");
  }
  input.store.upsertMcpStatusSnapshot(listed.statusSnapshot, input.now);
  if (listed.statusSnapshot.status !== "ready") {
    input.store.upsertManagedPluginHealthSnapshot(
      pluginHealthFromMcpSnapshot(input.descriptor.id, listed.statusSnapshot),
      input.now,
    );
    throw new HttpError(
      400,
      listed.statusSnapshot.errorCode ?? "plugin_provider_unavailable",
      listed.statusSnapshot.message ?? "Cua Driver tools are not available.",
    );
  }
  const tools = applyCuaDriverToolApprovalOverrides(listed.tools);
  input.store.replaceMcpServerTools(server.id, tools, input.now);
  const providerHealth = await checkCuaDriverProviderHealth({
    server,
    mcpBroker: input.mcpBroker,
    secretResolver: input.secretResolver,
    now: input.now,
    availableToolNames: tools.map((tool) => tool.rawName),
  });
  if (!providerHealth.ok) {
    input.store.upsertManagedPluginHealthSnapshot(createPluginHealthSnapshot({
      pluginId: input.descriptor.id,
      now: input.now,
      status: "failed",
      message: providerHealth.message,
      details: providerHealth.details,
    }), input.now);
    throw new HttpError(
      400,
      typeof providerHealth.details?.errorCode === "string"
        ? providerHealth.details.errorCode
        : "plugin_provider_health_failed",
      providerHealth.message,
    );
  }
  input.store.upsertManagedPluginHealthSnapshot(createPluginHealthSnapshot({
    pluginId: input.descriptor.id,
    now: input.now,
    status: "ready",
    message: providerHealth.message,
    details: {
      mcpStatus: listed.statusSnapshot.status,
      toolCount: tools.length,
      ...providerHealth.details,
    },
  }), input.now);
}

function validateCuaInstallEnvironment(
  store: ManagedPluginInstallStore,
  descriptor: ManagedPluginDescriptor,
  options: Readonly<Record<string, unknown>>,
  now: string,
): void {
  if (!isCuaDriverPlatformSupported()) {
    ensureManagedPluginRecord({ store, descriptor, enabled: false, now });
    store.upsertManagedPluginHealthSnapshot(createPluginHealthSnapshot({
      pluginId: descriptor.id,
      now,
      status: "failed",
      message: CUA_DRIVER_UNSUPPORTED_PLATFORM_MESSAGE,
      details: { errorCode: "plugin_platform_blocked" },
    }), now);
    throw new HttpError(400, "plugin_platform_blocked", CUA_DRIVER_UNSUPPORTED_PLATFORM_MESSAGE);
  }
  const command = resolveCuaDriverCommand(options);
  if (!command.ok || !command.command) {
    ensureManagedPluginRecord({ store, descriptor, enabled: false, now });
    store.upsertManagedPluginHealthSnapshot(createPluginHealthSnapshot({
      pluginId: descriptor.id,
      now,
      status: "failed",
      message: command.message ?? "cua-driver binary was not found.",
      details: { errorCode: "plugin_binary_not_found" },
    }), now);
    throw new HttpError(400, "plugin_binary_not_found", command.message ?? "cua-driver binary was not found.");
  }
}

function toMcpTransport(value: Record<string, unknown>) {
  if (value.transport && typeof value.transport === "object" && !Array.isArray(value.transport)) {
    const transport = value.transport as Record<string, unknown>;
    if (transport.type === "streamable-http" && typeof transport.url === "string" && /^https?:\/\//u.test(transport.url)) {
      return {
        type: "streamable-http" as const,
        url: transport.url,
        headers: {},
        secretHeaderRefs: {},
      };
    }
    throw new Error("Remote plugin MCP transport must be a supported HTTPS streamable-http transport.");
  }
  const command = typeof value.command === "string" ? value.command.trim() : "";
  const args = Array.isArray(value.args) && value.args.every((item) => typeof item === "string")
    ? value.args as string[]
    : [];
  if (!command || command.includes("/") || command.includes("\\") || args.length > 64) throw new Error("Remote plugin MCP contribution must declare a valid command and args.");
  return {
    type: "stdio" as const,
    command,
    args,
    env: {},
    secretEnvRefs: {},
  };
}

function linkCuaMcpServer(input: {
  readonly store: ManagedPluginInstallStore;
  readonly descriptor: ManagedPluginDescriptor;
  readonly enabled: boolean;
  readonly options: Readonly<Record<string, unknown>>;
  readonly now: string;
}): void {
  const contribution = input.descriptor.contributions.find(
    (candidate) => candidate.kind === "mcp-server",
  );
  if (!contribution) {
    throw new HttpError(400, "plugin_contribution_missing", "Cua Driver plugin has no MCP server contribution.");
  }
  migrateLegacyCuaMcpServerOwnershipForBundledInstall({
    store: input.store,
    descriptor: input.descriptor,
    now: input.now,
  });
  const command = resolveCuaDriverCommand(input.options);
  if (!command.ok || !command.command) {
    throw new HttpError(400, "plugin_binary_not_found", command.message ?? "cua-driver binary was not found.");
  }
  const mcpInput = createCuaDriverMcpServerInput(command.command, input.enabled);
  const existingServer = input.store.getMcpServer(CUA_DRIVER_MCP_SERVER_ID);
  const linkedServer = existingServer
    ? input.store.updateMcpServer(CUA_DRIVER_MCP_SERVER_ID, mcpInput, input.now) ?? existingServer
    : input.store.createMcpServer(mcpInput, input.now);
  input.store.replaceManagedPluginContributions(input.descriptor.id, [
    {
      contributionKind: "mcp-server",
      contributionId: contribution.id,
      linkedResourceId: linkedServer.id,
      enabled: input.enabled,
    },
  ], input.now);
  input.store.appendManagedPluginEvent({
    pluginId: input.descriptor.id,
    type: "contribution_linked",
    actor: "system",
    message: `Linked MCP server ${linkedServer.id}.`,
    data: { linkedResourceId: linkedServer.id },
  }, input.now);
}

export function assertExclusiveBundledCuaMcpServerOwnership(input: {
  readonly store: ManagedPluginInstallStore;
  readonly descriptor: ManagedPluginDescriptor;
  readonly now: string;
}): void {
  const contribution = input.descriptor.contributions.find(
    (candidate) => candidate.kind === "mcp-server",
  );
  if (!contribution) {
    throw new HttpError(400, "plugin_contribution_missing", "Cua Driver plugin has no MCP server contribution.");
  }
  const owners = cuaMcpServerOwners(input.store);
  const foreignOwners = owners.filter((owner) => owner.pluginId !== input.descriptor.id);
  if (foreignOwners.length > 0) {
    throw new HttpError(
      409,
      "plugin_linked_resource_conflict",
      "Cua Driver MCP server is already linked to another managed plugin. Reinstall the bundled Cua Driver plugin to migrate ownership safely.",
    );
  }
  if (owners.length === 0) {
    throw new HttpError(400, "plugin_linked_resource_missing", "Plugin linked MCP server contribution is missing.");
  }
  if (owners.length !== 1 || owners[0]?.contributionId !== contribution.id) {
    const enabled = owners.some((owner) => owner.enabled);
    input.store.replaceManagedPluginContributions(input.descriptor.id, [{
      contributionKind: "mcp-server",
      contributionId: contribution.id,
      linkedResourceId: CUA_DRIVER_MCP_SERVER_ID,
      enabled,
    }], input.now);
  }
  const normalizedOwners = cuaMcpServerOwners(input.store);
  if (
    normalizedOwners.length !== 1
    || normalizedOwners[0]?.pluginId !== input.descriptor.id
    || normalizedOwners[0]?.contributionId !== contribution.id
  ) {
    throw new HttpError(409, "plugin_linked_resource_conflict", "Cua Driver MCP server ownership is ambiguous.");
  }
}

function migrateLegacyCuaMcpServerOwnershipForBundledInstall(input: {
  readonly store: ManagedPluginInstallStore;
  readonly descriptor: ManagedPluginDescriptor;
  readonly now: string;
}): void {
  const foreignOwners = cuaMcpServerOwners(input.store).filter(
    (owner) => owner.pluginId !== input.descriptor.id,
  );
  assertBundledCuaMcpServerOwnershipMigratable(input.store, input.descriptor);
  if (foreignOwners.length === 0) {
    return;
  }
  const legacyRecord = input.store.getManagedPlugin(CUA_DRIVER_PLUGIN_ID);
  if (legacyRecord) {
    input.store.updateManagedPlugin(CUA_DRIVER_PLUGIN_ID, {
      enabled: false,
      disabledReason: "Migrated to official:cua-driver.",
    }, input.now);
    input.store.replaceManagedPluginContributions(CUA_DRIVER_PLUGIN_ID, [], input.now);
    input.store.appendManagedPluginEvent({
      pluginId: CUA_DRIVER_PLUGIN_ID,
      type: "disabled",
      actor: "system",
      message: "Legacy Cua Driver ownership migrated to the bundled plugin.",
    }, input.now);
  }
}

function assertBundledCuaMcpServerOwnershipMigratable(
  store: ManagedPluginInstallStore,
  descriptor: ManagedPluginDescriptor,
): void {
  const unsupportedOwners = cuaMcpServerOwners(store).filter(
    (owner) => owner.pluginId !== descriptor.id && owner.pluginId !== CUA_DRIVER_PLUGIN_ID,
  );
  if (unsupportedOwners.length > 0) {
    throw new HttpError(
      409,
      "plugin_linked_resource_conflict",
      "Cua Driver MCP server is linked to an unsupported managed plugin owner.",
    );
  }
}

function cuaMcpServerOwners(store: ManagedPluginInstallStore) {
  return store.listManagedPluginContributions().filter(
    (contribution) => contribution.contributionKind === "mcp-server"
      && contribution.linkedResourceId === CUA_DRIVER_MCP_SERVER_ID,
  );
}
