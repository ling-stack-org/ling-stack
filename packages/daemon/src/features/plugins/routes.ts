import type { IncomingMessage, ServerResponse } from "node:http";
import { readEnabledStartupAnimationVideo } from "./startup-animation.js";
import type {
  ManagedPluginDescriptor,
  ManagedPluginHealthSnapshot,
  ManagedPluginPackageRecord,
  PublicMcpServer,
  SecretResolver,
} from "@ling-stack/core";
import { OFFICIAL_NATIVE_PLUGIN_IDS, usesHostPluginCache } from "@ling-stack/core/official-plugin-runtime";
import { LING_PRODUCT_VERSION } from "@ling-stack/contracts";
import type { LingExtensionRegistry } from "@ling-stack/plugin-sdk";
import type { ResolvedDaemonConfig } from "../../config.js";
import type { ExternalSecretStore, McpBroker } from "../../context.js";
import { HttpError } from "../../errors.js";
import type { RunStoreRegistry } from "../../runtime/store-registry.js";
import { readJsonBody } from "../../shared/request.js";
import { writeJson } from "../../shared/response.js";
import {
  createPluginHealthSnapshot,
  ensureManagedPluginRecord,
  getManagedPluginDescriptor,
  getManagedPluginView,
  listManagedPluginViews,
} from "./catalog.js";
import {
  applyCuaDriverToolApprovalOverrides,
  CUA_DRIVER_MCP_SERVER_ID,
  CUA_DRIVER_PLUGIN_ID,
  CUA_DRIVER_UNSUPPORTED_PLATFORM_MESSAGE,
  isCuaDriverPlatformSupported,
  resolveCuaDriverCommand,
} from "./presets.js";
import {
  checkCuaDriverProviderHealth,
} from "./provider-health.js";
import {
  parseManagedPluginApplyPresetRequest,
  parseManagedPluginConnectRequest,
  parseManagedPluginCreateRequest,
  parseManagedPluginDisableRequest,
  parseManagedPluginInstallRequest,
  parseManagedPluginRemoteInstallRequest,
  parseManagedPluginUninstallRequest,
  parseManagedPluginValidatePackageRequest,
  parsePluginImportApplyRequest,
  parsePluginImportPreviewRequest,
} from "./schemas.js";
import { applyPluginImport, buildPluginImportPreview } from "./import/apply.js";
import {
  configuredCuaDriverCommand,
  connectCuaDriver,
} from "./cua-driver.js";
import { bundledEmbeddedCuaDriverGateEnabled } from "./cua-driver-feature-gates.js";
import type {
  BundledCuaDriverActivationResult,
  BundledCuaDriverActivationService,
} from "./cua-driver-bundled-activation.js";
import { activateCuaDriver, pluginHealthFromMcpSnapshot } from "./cua-driver-activation.js";
import { toPublicMcpServer } from "../mcp/secrets.js";
import {
  getBundledPluginPackage,
  listPluginSourceViews,
  toPluginPackageView,
} from "./source-index.js";
import { comparePluginVersions, fetchOfficialPluginCatalog, pluginArtifactSupportsLing, selectOfficialPluginArtifact } from "./remote-catalog.js";
import {
  installRemotePluginArtifact,
  readCurrentPluginPointer,
  rollbackRemotePluginArtifact,
  syncOfficialNativePluginPackage,
  withRemotePluginMutation,
} from "./remote-package.js";
import {
  checkInstalledPluginRuntimeDependencies,
  assertExclusiveBundledCuaMcpServerOwnership,
  installBundledPluginPackage,
  refreshManagedPluginPackage,
  uninstallManagedPluginPackage,
  linkVerifiedPluginContributions,
} from "./install.js";
import { buildManagedPluginRuntimePreview } from "./runtime-injection.js";
import { createTrustedLocalMcpPlugin } from "./create-local-plugin.js";
import type { LockedComputerControlRegistry } from "../computer-use/locked-control-registry.js";
import {
  CHROME_BROWSER_PLUGIN_ID,
  DESKTOP_BROWSER_PLUGIN_ID,
  OFFICE_DOCUMENTS_PLUGIN_ID,
  OFFICE_PROCESSING_PLUGIN_ID,
  PDF_DOCUMENTS_PLUGIN_ID,
} from "@ling-stack/contracts";
import type { DesktopBrowserPluginService } from "./desktop-browser.js";
import type { ChromeBrowserPluginService } from "./chrome-browser.js";
import type { OfficeDocumentsPluginService } from "./office-documents.js";
import {
  checkDocumentProcessingRuntime,
  closeDocumentProcessingRuntime,
  OFFICE_PROCESSING_RUNTIME_PLUGIN_ID,
  PDF_DOCUMENTS_RUNTIME_PLUGIN_ID,
} from "../document-processing/runtime-client.js";

export type ManagedPluginRoute =
  | {
      readonly pluginId: string;
      readonly action?: "enable" | "disable" | "check" | "check-update" | "connect" | "pairing" | "revoke" | "repair-browser-host" | "apply-preset" | "validate-package" | "install" | "install-remote" | "uninstall" | "refresh-package" | "rollback" | "runtime-preview";
    };

const bundledCanonicalCuaDriverActions = new Set<NonNullable<ManagedPluginRoute["action"]>>([
  "enable",
  "disable",
  "check",
]);

const catalogManagedCuaDriverActions = new Set(["install-remote", "check-update", "rollback"]);

export async function handlePluginsCollection(
  request: IncomingMessage,
  response: ServerResponse,
  config: ResolvedDaemonConfig,
  storeRegistry: RunStoreRegistry,
  extensionRegistry: LingExtensionRegistry,
  mcpBroker: McpBroker,
  lockedComputerControl?: LockedComputerControlRegistry,
  chromeBrowserPlugin?: ChromeBrowserPluginService,
): Promise<void> {
  const url = new URL(request.url ?? "/", `http://${request.headers.host ?? `${config.host}:${config.port}`}`);
  const cwd = url.searchParams.get("cwd");
  if (!cwd) {
    writeJson(response, 400, { error: "bad_request", message: "cwd query parameter is required" });
    return;
  }
  try {
    const store = storeRegistry.getStore(cwd);
    if (request.method === "GET") {
      const now = new Date().toISOString();
      const nativePluginIds = OFFICIAL_NATIVE_PLUGIN_IDS
        .filter((pluginId) => pluginId !== CUA_DRIVER_PLUGIN_ID || config.cuaDriver.catalogManaged);
      const syncedNativePlugins = await Promise.all(nativePluginIds
        .map((pluginId) => withRemotePluginMutation(pluginId, () => syncOfficialNativePluginPackage(
          store, pluginId, LING_PRODUCT_VERSION, now,
        ))));
      nativePluginIds.forEach((pluginId, index) => {
        if (syncedNativePlugins[index] === true) invalidateDocumentProcessingRuntime(pluginId);
      });
      writeJson(response, 200, {
        cwd,
        plugins: listManagedPluginViews({
          cwd,
          extensionRegistry,
          store,
          now,
          cuaDriverRuntimeAuthority: mcpBroker.cuaDriverRuntimeAuthority,
          cuaDriverFeatureFlags: config.cuaDriver,
          lockedControlProjection: lockedComputerControl?.snapshot().projection,
        }),
      });
      return;
    }
    if (request.method === "POST") {
      const body = await readJsonBody(request, config.maxBodyBytes);
      const input = parseManagedPluginCreateRequest(body);
      const now = new Date().toISOString();
      const created = createTrustedLocalMcpPlugin({ store, ...input, now });
      writeJson(response, 201, {
        cwd,
        plugin: getRequiredPluginView({
          cwd,
          extensionRegistry,
          store,
          pluginId: created.pluginId,
          includeEvents: true,
          cuaDriverRuntimeAuthority: mcpBroker.cuaDriverRuntimeAuthority,
          cuaDriverFeatureFlags: config.cuaDriver,
        }),
      });
      return;
    }
    writeJson(response, 405, { error: "method_not_allowed", message: `${request.method} is not supported for /plugins` });
  } catch (error) {
    writeRouteError(response, error);
  }
}

export async function handlePluginSourcesCollection(
  request: IncomingMessage,
  response: ServerResponse,
  config: ResolvedDaemonConfig,
): Promise<void> {
  const url = new URL(request.url ?? "/", `http://${request.headers.host ?? `${config.host}:${config.port}`}`);
  const cwd = url.searchParams.get("cwd");
  if (!cwd) {
    writeJson(response, 400, { error: "bad_request", message: "cwd query parameter is required" });
    return;
  }
  if (request.method !== "GET") {
    writeJson(response, 405, { error: "method_not_allowed", message: `${request.method} is not supported for /plugins/sources` });
    return;
  }
  writeJson(response, 200, { cwd, sources: listPluginSourceViews() });
}

export async function handleOfficialPluginCatalog(
  request: IncomingMessage,
  response: ServerResponse,
  config: ResolvedDaemonConfig,
): Promise<void> {
  const url = new URL(request.url ?? "/", `http://${request.headers.host ?? `${config.host}:${config.port}`}`);
  const cwd = url.searchParams.get("cwd");
  if (!cwd) {
    writeJson(response, 400, { error: "bad_request", message: "cwd query parameter is required" });
    return;
  }
  if (request.method !== "GET") {
    writeJson(response, 405, { error: "method_not_allowed", message: `${request.method} is not supported for /plugins/catalog` });
    return;
  }
  try {
    const result = await fetchOfficialPluginCatalog();
    const requestedLimit = Number.parseInt(url.searchParams.get("limit") ?? "50", 10);
    const limit = Number.isFinite(requestedLimit) ? Math.min(Math.max(requestedLimit, 1), 50) : 50;
    const requestedCursor = Number.parseInt(url.searchParams.get("cursor") ?? "0", 10);
    const cursor = Number.isFinite(requestedCursor) ? Math.max(requestedCursor, 0) : 0;
    const query = (url.searchParams.get("query") ?? "").trim().toLocaleLowerCase();
    const filtered = query
      ? result.catalog.plugins.filter((plugin) => `${plugin.displayName}\n${plugin.description ?? ""}\n${plugin.trustSummary}`.toLocaleLowerCase().includes(query))
      : result.catalog.plugins;
    const page = filtered.slice(cursor, cursor + limit).map((plugin) => ({
      ...plugin,
      artifacts: plugin.artifacts.filter((artifact) => {
        try {
          return (plugin.pluginId !== CUA_DRIVER_PLUGIN_ID
              || !artifact.runtimeChecksumSignature || config.cuaDriver.catalogManaged)
            && artifact.platform === toPluginArtifactPlatform(process.platform)
            && artifact.arch === toPluginArtifactArchitecture(process.arch)
            && pluginArtifactSupportsLing(artifact, LING_PRODUCT_VERSION);
        } catch {
          return false;
        }
      }),
    }));
    writeJson(response, 200, {
      cwd,
      catalog: { ...result.catalog, plugins: page },
      catalogUrl: result.url,
      signatureVerified: result.signatureVerified,
      nextCursor: cursor + page.length < filtered.length ? String(cursor + page.length) : undefined,
      pageSize: limit,
    });
  } catch (error) {
    writeRouteError(response, error);
  }
}

export async function handleStartupAnimationMedia(
  request: IncomingMessage,
  response: ServerResponse,
  config: ResolvedDaemonConfig,
  storeRegistry: RunStoreRegistry,
): Promise<void> {
  const url = new URL(request.url ?? "/", `http://${request.headers.host ?? `${config.host}:${config.port}`}`);
  const cwd = url.searchParams.get("cwd");
  if (!cwd) {
    writeJson(response, 400, { error: "bad_request", message: "cwd query parameter is required" });
    return;
  }
  if (request.method !== "GET") {
    writeJson(response, 405, { error: "method_not_allowed", message: "Only GET is supported for startup animation media." });
    return;
  }
  try {
    const video = await readEnabledStartupAnimationVideo(storeRegistry.getStore(cwd));
    if (!video) {
      response.writeHead(204, { "Cache-Control": "no-store" });
      response.end();
      return;
    }
    response.writeHead(200, {
      "Content-Type": "video/mp4",
      "Content-Length": String(video.byteLength),
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    response.end(video);
  } catch (error) {
    writeRouteError(response, error);
  }
}

export async function handlePluginsImport(
  request: IncomingMessage,
  response: ServerResponse,
  config: ResolvedDaemonConfig,
  storeRegistry: RunStoreRegistry,
  mcpBroker: McpBroker,
  secretResolver: SecretResolver,
  externalSecretStore: ExternalSecretStore | undefined,
  route: { readonly action: "preview" | "apply" },
): Promise<void> {
  const url = new URL(request.url ?? "/", `http://${request.headers.host ?? `${config.host}:${config.port}`}`);
  const cwd = url.searchParams.get("cwd");
  if (!cwd) {
    writeJson(response, 400, { error: "bad_request", message: "cwd query parameter is required" });
    return;
  }
  try {
    if (request.method !== "POST") {
      writeJson(response, 405, { error: "method_not_allowed", message: `${request.method} is not supported for /plugins/import/${route.action}` });
      return;
    }
    const store = storeRegistry.getStore(cwd);
    const body = await readJsonBody(request, config.maxBodyBytes);
    const now = new Date().toISOString();
    if (route.action === "preview") {
      const input = parsePluginImportPreviewRequest(body);
      const report = buildPluginImportPreview({ store, source: input.source });
      writeJson(response, 200, { cwd, ...report });
      return;
    }
    const input = parsePluginImportApplyRequest(body);
    const report = await applyPluginImport({
      store,
      mcpBroker,
      secretResolver,
      externalSecretStore,
      source: input.source,
      names: input.names,
      now,
    });
    writeJson(response, 200, { cwd, ...report });
  } catch (error) {
    writeRouteError(response, error);
  }
}

export async function handlePluginPackageItem(
  request: IncomingMessage,
  response: ServerResponse,
  config: ResolvedDaemonConfig,
  pluginId: string,
): Promise<void> {
  const url = new URL(request.url ?? "/", `http://${request.headers.host ?? `${config.host}:${config.port}`}`);
  const cwd = url.searchParams.get("cwd");
  if (!cwd) {
    writeJson(response, 400, { error: "bad_request", message: "cwd query parameter is required" });
    return;
  }
  if (request.method !== "GET") {
    writeJson(response, 405, { error: "method_not_allowed", message: `${request.method} is not supported for /plugins/packages/:id` });
    return;
  }
  const pluginPackage = getBundledPluginPackage(pluginId);
  if (!pluginPackage) {
    writeJson(response, 404, { error: "plugin_package_not_found", message: `Plugin package not found: ${pluginId}` });
    return;
  }
  writeJson(response, 200, {
    cwd,
    package: toPluginPackageView(pluginPackage),
    validation: pluginPackage.validation,
  });
}

export async function handlePluginItem(
  request: IncomingMessage,
  response: ServerResponse,
  config: ResolvedDaemonConfig,
  storeRegistry: RunStoreRegistry,
  extensionRegistry: LingExtensionRegistry,
  mcpBroker: McpBroker,
  secretResolver: SecretResolver,
  bundledCuaDriverActivation: BundledCuaDriverActivationService,
  route: ManagedPluginRoute,
  chromeBrowserPlugin?: ChromeBrowserPluginService,
  officeDocumentsPlugin?: OfficeDocumentsPluginService,
  desktopBrowserPlugin?: DesktopBrowserPluginService,
): Promise<void> {
  const url = new URL(request.url ?? "/", `http://${request.headers.host ?? `${config.host}:${config.port}`}`);
  const cwd = url.searchParams.get("cwd");
  if (!cwd) {
    writeJson(response, 400, { error: "bad_request", message: "cwd query parameter is required" });
    return;
  }

  try {
    if (
      route.pluginId === CUA_DRIVER_PLUGIN_ID
      && bundledEmbeddedCuaDriverGateEnabled(config, process.platform)
      && route.action
    ) {
      assertBundledCuaDriverWorkspace(config, cwd);
      if (!bundledCanonicalCuaDriverActions.has(route.action)
        && !(config.cuaDriver.catalogManaged && catalogManagedCuaDriverActions.has(route.action))) {
        throw new HttpError(
          409,
          "cua_driver_bundled_action_forbidden",
          `Bundled Cua Driver does not allow the ${route.action} package action on its canonical runtime surface.`,
        );
      }
    }
    const store = storeRegistry.getStore(cwd);
    if (route.pluginId !== CUA_DRIVER_PLUGIN_ID || config.cuaDriver.catalogManaged) {
      const syncedNativePlugin = await withRemotePluginMutation(route.pluginId, () => syncOfficialNativePluginPackage(
        store, route.pluginId, LING_PRODUCT_VERSION, new Date().toISOString(),
      ));
      if (syncedNativePlugin) invalidateDocumentProcessingRuntime(route.pluginId);
    }
    if (route.pluginId === DESKTOP_BROWSER_PLUGIN_ID && request.method === "POST" && route.action) {
      if (!desktopBrowserPlugin) throw new HttpError(503, "browser_desktop_required", "Ling Desktop browser is unavailable.");
      if (route.action !== "enable" && route.action !== "disable" && route.action !== "check") {
        throw new HttpError(409, "browser_action_unsupported", "Ling Browser supports enable, disable and check.");
      }
      const health = route.action === "check" ? desktopBrowserPlugin.sync(cwd)
        : desktopBrowserPlugin.setEnabled(cwd, route.action === "enable");
      writeJson(response, 200, { plugin: getRequiredPluginView({ cwd, extensionRegistry, store, pluginId: route.pluginId,
        includeEvents: true, cuaDriverRuntimeAuthority: mcpBroker.cuaDriverRuntimeAuthority, cuaDriverFeatureFlags: config.cuaDriver }), health });
      return;
    }
    if (route.pluginId === OFFICE_DOCUMENTS_PLUGIN_ID) {
      if (!officeDocumentsPlugin) {
        throw new HttpError(503, "office_documents_unavailable", "Office Documents plugin service is unavailable.");
      }
      if (request.method === "POST" && route.action === "enable") {
        const health = officeDocumentsPlugin.enable(cwd);
        writeJson(response, 200, {
          plugin: getRequiredPluginView({ cwd, extensionRegistry, store, pluginId: route.pluginId, includeEvents: true, cuaDriverRuntimeAuthority: mcpBroker.cuaDriverRuntimeAuthority, cuaDriverFeatureFlags: config.cuaDriver }),
          health,
        });
        return;
      }
      if (request.method === "POST" && route.action === "disable") {
        const body = await readJsonBody(request, config.maxBodyBytes);
        const input = parseManagedPluginDisableRequest(body);
        const health = officeDocumentsPlugin.disable(cwd, input.reason);
        writeJson(response, 200, {
          plugin: getRequiredPluginView({ cwd, extensionRegistry, store, pluginId: route.pluginId, includeEvents: true, cuaDriverRuntimeAuthority: mcpBroker.cuaDriverRuntimeAuthority, cuaDriverFeatureFlags: config.cuaDriver }),
          health,
        });
        return;
      }
      if (request.method === "POST" && route.action === "check") {
        const health = officeDocumentsPlugin.sync(cwd);
        writeJson(response, health.status === "failed" ? 400 : 200, {
          plugin: getRequiredPluginView({ cwd, extensionRegistry, store, pluginId: route.pluginId, includeEvents: true, cuaDriverRuntimeAuthority: mcpBroker.cuaDriverRuntimeAuthority, cuaDriverFeatureFlags: config.cuaDriver }),
          health,
        });
        return;
      }
    }
    if (route.pluginId === CHROME_BROWSER_PLUGIN_ID) {
      if (!chromeBrowserPlugin) {
        throw new HttpError(503, "chrome_browser_unavailable", "Chrome browser plugin service is unavailable.");
      }
      if (!chromeBrowserPlugin.supportsWorkspace(cwd)) {
        throw new HttpError(409, "chrome_browser_workspace_mismatch", "Chrome is available only in the daemon authority workspace.");
      }
      if (request.method === "POST" && route.action === "enable") {
        chromeBrowserPlugin.enable(cwd);
        writeJson(response, 200, {
          plugin: getRequiredPluginView({ cwd, extensionRegistry, store, pluginId: route.pluginId, includeEvents: true, cuaDriverRuntimeAuthority: mcpBroker.cuaDriverRuntimeAuthority, cuaDriverFeatureFlags: config.cuaDriver }),
        });
        return;
      }
      if (request.method === "POST" && route.action === "disable") {
        const body = await readJsonBody(request, config.maxBodyBytes);
        const input = parseManagedPluginDisableRequest(body);
        chromeBrowserPlugin.disable(cwd, input.reason);
        writeJson(response, 200, {
          plugin: getRequiredPluginView({ cwd, extensionRegistry, store, pluginId: route.pluginId, includeEvents: true, cuaDriverRuntimeAuthority: mcpBroker.cuaDriverRuntimeAuthority, cuaDriverFeatureFlags: config.cuaDriver }),
        });
        return;
      }
      if (request.method === "POST" && route.action === "check") {
        const health = chromeBrowserPlugin.sync(cwd);
        const plugin = getRequiredPluginView({ cwd, extensionRegistry, store, pluginId: route.pluginId, includeEvents: true, cuaDriverRuntimeAuthority: mcpBroker.cuaDriverRuntimeAuthority, cuaDriverFeatureFlags: config.cuaDriver });
        writeJson(response, health.status === "ready" ? 200 : 400, health.status === "ready"
          ? { plugin, health }
          : { error: readChromeHealthError(health), message: health.message ?? "Chrome is not connected.", plugin, health });
        return;
      }
      if (request.method === "POST" && route.action === "repair-browser-host") {
        const health = await chromeBrowserPlugin.repairHost(cwd);
        const plugin = getRequiredPluginView({ cwd, extensionRegistry, store, pluginId: route.pluginId, includeEvents: true, cuaDriverRuntimeAuthority: mcpBroker.cuaDriverRuntimeAuthority, cuaDriverFeatureFlags: config.cuaDriver });
        writeJson(response, 200, { plugin, health });
        return;
      }
      if (request.method === "POST" && route.action === "pairing") {
        const pairing = chromeBrowserPlugin.createPairing(cwd);
        writeJson(response, 200, {
          pluginId: CHROME_BROWSER_PLUGIN_ID,
          pairingCode: pairing.pairingCode,
          expiresAt: pairing.expiresAt,
          ...(pairing.storeUrl ? { storeUrl: pairing.storeUrl } : {}),
        });
        return;
      }
      if (request.method === "POST" && route.action === "revoke") {
        const health = chromeBrowserPlugin.revoke(cwd);
        writeJson(response, 200, {
          plugin: getRequiredPluginView({ cwd, extensionRegistry, store, pluginId: route.pluginId, includeEvents: true, cuaDriverRuntimeAuthority: mcpBroker.cuaDriverRuntimeAuthority, cuaDriverFeatureFlags: config.cuaDriver }),
          health,
        });
        return;
      }
    }
    if (request.method === "POST" && route.action === "validate-package") {
      const body = await readJsonBody(request, config.maxBodyBytes);
      parseManagedPluginValidatePackageRequest(body);
      const validationPackage = getBundledPluginPackage(route.pluginId);
      if (!validationPackage) {
        writeJson(response, 404, { error: "plugin_package_not_found", message: `Plugin package not found: ${route.pluginId}` });
        return;
      }
      const plugin = validationPackage.validation.compiledDescriptor
        ? getManagedPluginView({
            cwd,
            extensionRegistry,
            store,
            pluginId: validationPackage.validation.compiledDescriptor.id,
            now: new Date().toISOString(),
            includeEvents: true,
            cuaDriverRuntimeAuthority: mcpBroker.cuaDriverRuntimeAuthority,
            cuaDriverFeatureFlags: config.cuaDriver,
          })
        : undefined;
      writeJson(response, 200, {
        cwd,
        ...(plugin ? { plugin } : {}),
        package: toPluginPackageView(validationPackage),
        validation: validationPackage.validation,
      });
      return;
    }

    if (request.method === "POST" && route.action === "install-remote") {
      const body = await readJsonBody(request, config.maxBodyBytes);
      const input = parseManagedPluginRemoteInstallRequest(body);
      const now = new Date().toISOString();
      const installedResult = await withRemotePluginMutation(route.pluginId, async () => {
        const catalogResult = await fetchOfficialPluginCatalog();
        const artifact = selectOfficialPluginArtifact({
          catalog: catalogResult.catalog,
          pluginId: route.pluginId,
          platform: toPluginArtifactPlatform(process.platform),
          arch: toPluginArtifactArchitecture(process.arch),
          channel: input.channel,
          version: input.version,
          lingVersion: LING_PRODUCT_VERSION,
        });
        if (route.pluginId === CUA_DRIVER_PLUGIN_ID
          && (artifact.runtimeChecksumSignature || config.cuaDriver.catalogManaged)
          && (!config.cuaDriver.catalogManaged || !catalogResult.signatureVerified || !artifact.runtimeChecksumSignature)) {
          throw new HttpError(409, "cua_driver_catalog_authority_required",
            "A catalog-managed Desktop package and signed Cua Driver runtime are required.");
        }
        if (input.version === undefined) {
          const currentPointer = await readCurrentPluginPointer(store.paths, route.pluginId);
          const currentPackage = store.getManagedPluginPackage(route.pluginId);
          const currentVersion = [currentPointer?.version, currentPackage?.version]
            .filter((version): version is string => version !== undefined)
            .reduce<string | undefined>((latest, version) => latest === undefined || comparePluginVersions(version, latest) > 0 ? version : latest, undefined);
          if (currentVersion !== undefined && comparePluginVersions(artifact.version, currentVersion) < 0) {
            throw new HttpError(409, "plugin_install_stale", `A newer ${route.pluginId} version is already selected: ${currentVersion}.`);
          }
        }
        const installed = await installRemotePluginArtifact({
          paths: store.paths,
          artifact,
          catalogVersion: catalogResult.catalog.generatedAt,
          lingVersion: LING_PRODUCT_VERSION,
          requireArtifactSignature: catalogResult.signatureVerified,
          now,
        });
        const descriptor = installed.plugin.validation.compiledDescriptor;
        if (!descriptor) throw new HttpError(400, "plugin_package_invalid", "Remote plugin package did not produce a valid descriptor.");
        invalidateDocumentProcessingRuntime(descriptor.id);
        const packageRecord = store.upsertManagedPluginPackage({
          pluginId: descriptor.id,
          sourceKind: "official-remote",
          version: descriptor.version,
          status: "installed",
          cacheRef: installed.cacheRef,
          packageHash: installed.packageHash,
          manifestJson: JSON.stringify(installed.plugin.manifest),
          artifactId: artifact.artifactId,
          platform: artifact.platform,
          arch: artifact.arch,
          sourceUrl: installed.sourceUrl,
          catalogVersion: catalogResult.catalog.generatedAt,
          previousVersion: installed.previousVersion,
        }, now);
        if (usesHostPluginCache(installed.cacheRef)) {
          ensureNativePluginEventOwner(store, extensionRegistry, descriptor.id, now);
        } else {
          ensureManagedPluginRecord({ store, descriptor, enabled: store.getManagedPlugin(descriptor.id)?.enabled ?? false, now });
          await linkVerifiedPluginContributions({
            store,
            pluginPackage: installed.plugin,
            enabled: store.getManagedPlugin(descriptor.id)?.enabled === true,
            now,
          });
        }
        store.appendManagedPluginEvent({
          pluginId: descriptor.id,
          type: "installed",
          actor: "local-user",
          message: `Official plugin ${descriptor.version} installed.`,
          data: { artifactId: artifact.artifactId, packageHash: installed.packageHash, catalogVersion: catalogResult.catalog.generatedAt },
        }, now);
        try {
          await verifyDocumentProcessingPackageAfterChange({
            descriptor,
            store,
            mcpBroker,
            secretResolver,
            now,
          });
        } catch (error) {
          if (installed.previousVersion !== undefined) {
            const rolledBack = await rollbackRemotePluginSelection({
              store,
              extensionRegistry,
              pluginId: descriptor.id,
              cacheRef: packageRecord.cacheRef,
              now,
            });
            try {
              await verifyDocumentProcessingPackageAfterChange({
                descriptor: rolledBack.descriptor,
                store,
                mcpBroker,
                secretResolver,
                now,
              });
            } catch {
              // Keep the original failed update result when the previous runtime cannot be verified.
            }
            store.appendManagedPluginEvent({
              pluginId: descriptor.id,
              type: "package_refreshed",
              actor: "system",
              message: `Plugin update failed; rolled back to ${rolledBack.descriptor.version}.`,
              data: { version: rolledBack.descriptor.version },
            }, now);
          }
          throw error;
        } finally {
          syncOfficeDocumentProcessingConsumer(officeDocumentsPlugin, descriptor.id, cwd);
        }
        return { descriptor, packageRecord };
      });
      writeJson(response, 200, {
        plugin: getRequiredPluginView({ cwd, extensionRegistry, store, pluginId: installedResult.descriptor.id, includeEvents: true, cuaDriverRuntimeAuthority: mcpBroker.cuaDriverRuntimeAuthority, cuaDriverFeatureFlags: config.cuaDriver }),
        package: publicPluginPackage(installedResult.packageRecord),
      });
      return;
    }

    if (request.method === "POST" && route.action === "check-update") {
      const catalogResult = await fetchOfficialPluginCatalog();
      const current = store.getManagedPluginPackage(route.pluginId)?.version
        ?? store.getManagedPlugin(route.pluginId)?.version;
      const artifact = selectOfficialPluginArtifact({
        catalog: catalogResult.catalog,
        pluginId: route.pluginId,
        platform: toPluginArtifactPlatform(process.platform),
        arch: toPluginArtifactArchitecture(process.arch),
        channel: "stable",
        lingVersion: LING_PRODUCT_VERSION,
      });
      writeJson(response, 200, {
        cwd,
        pluginId: route.pluginId,
        currentVersion: current,
        latestVersion: artifact.version,
        updateAvailable: !current || comparePluginVersions(artifact.version, current) > 0,
        catalogUrl: catalogResult.url,
        signatureVerified: catalogResult.signatureVerified,
        artifact,
      });
      return;
    }

    if (request.method === "POST" && route.action === "rollback") {
      const now = new Date().toISOString();
      const rollbackResult = await withRemotePluginMutation(route.pluginId, async () => {
        const rolledBack = await rollbackRemotePluginSelection({
          store,
          extensionRegistry,
          pluginId: route.pluginId,
          cacheRef: store.getManagedPluginPackage(route.pluginId)?.cacheRef,
          now,
        });
        const descriptor = rolledBack.descriptor;
        const packageRecord = rolledBack.packageRecord;
        store.appendManagedPluginEvent({
          pluginId: descriptor.id,
          type: "package_refreshed",
          actor: "local-user",
          message: `Official plugin rolled back to ${descriptor.version}.`,
          data: { cacheRef: packageRecord.cacheRef, packageHash: packageRecord.packageHash },
        }, now);
        try {
          await verifyDocumentProcessingPackageAfterChange({
            descriptor,
            store,
            mcpBroker,
            secretResolver,
            now,
          });
        } finally {
          syncOfficeDocumentProcessingConsumer(officeDocumentsPlugin, descriptor.id, cwd);
        }
        return { descriptor, packageRecord };
      });
      writeJson(response, 200, {
        plugin: getRequiredPluginView({ cwd, extensionRegistry, store, pluginId: rollbackResult.descriptor.id, includeEvents: true, cuaDriverRuntimeAuthority: mcpBroker.cuaDriverRuntimeAuthority, cuaDriverFeatureFlags: config.cuaDriver }),
        package: publicPluginPackage(rollbackResult.packageRecord),
      });
      return;
    }

    const descriptor = getManagedPluginDescriptor(extensionRegistry, store, route.pluginId);
    if (!descriptor) {
      throw new HttpError(404, "plugin_not_found", `Plugin not found: ${route.pluginId}`);
    }
    if (request.method === "GET" && !route.action) {
      writeJson(response, 200, {
        plugin: getRequiredPluginView({ cwd, extensionRegistry, store, pluginId: route.pluginId, includeEvents: true, cuaDriverRuntimeAuthority: mcpBroker.cuaDriverRuntimeAuthority, cuaDriverFeatureFlags: config.cuaDriver }),
      });
      return;
    }

    if (request.method === "GET" && route.action === "runtime-preview") {
      const now = new Date().toISOString();
      const preview = buildManagedPluginRuntimePreview({
        cwd,
        store,
        descriptor,
        now,
        cuaDriverRuntimeAuthority: mcpBroker.cuaDriverRuntimeAuthority,
      });
      ensureManagedPluginRecord({
        store,
        descriptor,
        enabled: store.getManagedPlugin(route.pluginId)?.enabled ?? descriptor.defaultEnabled === true,
        now,
      });
      store.appendManagedPluginEvent({
        pluginId: route.pluginId,
        type: "runtime_previewed",
        actor: "local-user",
        message: `Runtime preview ${preview.status}.`,
        data: { status: preview.status, blockers: preview.blockers, policyOverlayCount: preview.policyOverlays.length },
      }, now);
      writeJson(response, 200, {
        cwd,
        plugin: getRequiredPluginView({ cwd, extensionRegistry, store, pluginId: route.pluginId, includeEvents: true, cuaDriverRuntimeAuthority: mcpBroker.cuaDriverRuntimeAuthority, cuaDriverFeatureFlags: config.cuaDriver }),
        preview,
      });
      return;
    }

    if (request.method === "POST" && route.action === "connect") {
      if (route.pluginId !== CUA_DRIVER_PLUGIN_ID) {
        throw new HttpError(400, "plugin_connect_not_supported", `Plugin does not support connect: ${route.pluginId}`);
      }
      assertBundledCuaDriverRuntimeAvailable(config);
      const body = await readJsonBody(request, config.maxBodyBytes);
      const input = parseManagedPluginConnectRequest(body);
      const now = new Date().toISOString();
      let linkedServer;
      try {
        linkedServer = connectCuaDriver({
          store,
          descriptor,
          command: input.command,
          now,
        });
      } catch (error) {
        if (error instanceof HttpError) {
          throw error;
        }
        throw new HttpError(400, "plugin_connect_failed", "Cua Driver could not be connected.");
      }
      writeJson(response, 200, {
        plugin: getRequiredPluginView({ cwd, extensionRegistry, store, pluginId: route.pluginId, includeEvents: true, cuaDriverRuntimeAuthority: mcpBroker.cuaDriverRuntimeAuthority, cuaDriverFeatureFlags: config.cuaDriver }),
        linkedMcpServer: publicMcpServer(store, linkedServer.id, secretResolver, now),
      });
      return;
    }

    if (request.method === "POST" && route.action === "enable") {
      if (route.pluginId === CUA_DRIVER_PLUGIN_ID) {
        if (bundledEmbeddedCuaDriverGateEnabled(config, process.platform)) {
          assertBundledCuaDriverWorkspace(config, cwd);
          const now = new Date().toISOString();
          const result = await bundledCuaDriverActivation.enable({ store, descriptor, now });
          writeBundledActivationResponse({
            response,
            cwd,
            descriptor,
            extensionRegistry,
            store,
            secretResolver,
            result,
            cuaDriverRuntimeAuthority: mcpBroker.cuaDriverRuntimeAuthority,
            cuaDriverFeatureFlags: config.cuaDriver,
            now,
          });
          return;
        }
        const configuredCommand = configuredCuaDriverCommand(store);
        await handlePluginApplyPreset({
          response,
          cwd,
          descriptor,
          extensionRegistry,
          store,
          pluginId: route.pluginId,
          options: configuredCommand ? { command: configuredCommand } : {},
          operation: "enable",
          mcpBroker,
          secretResolver,
          cuaDriverFeatureFlags: config.cuaDriver,
        });
        return;
      }
      const now = new Date().toISOString();
      if (route.pluginId === "official:cua-driver") {
        assertExclusiveBundledCuaMcpServerOwnership({ store, descriptor, now });
      }
      ensureManagedPluginRecord({ store, descriptor, enabled: true, now });
      setLinkedContributionsEnabled(store, route.pluginId, true, now);
      try {
        await checkInstalledPluginRuntimeDependencies({
          descriptor,
          store,
          mcpBroker,
          secretResolver,
          now,
        });
      } catch (error) {
        ensureManagedPluginRecord({
          store,
          descriptor,
          enabled: false,
          disabledReason: error instanceof Error ? error.message : "Plugin runtime dependency check failed.",
          now,
        });
        setLinkedContributionsEnabled(store, route.pluginId, false, now);
        throw error;
      }
      store.appendManagedPluginEvent({
        pluginId: route.pluginId,
        type: "enabled",
        actor: "local-user",
        message: "Plugin enabled.",
      }, now);
      syncOfficeDocumentProcessingConsumer(officeDocumentsPlugin, route.pluginId, cwd);
      writeJson(response, 200, {
        plugin: getRequiredPluginView({ cwd, extensionRegistry, store, pluginId: route.pluginId, includeEvents: true, cuaDriverRuntimeAuthority: mcpBroker.cuaDriverRuntimeAuthority, cuaDriverFeatureFlags: config.cuaDriver }),
      });
      return;
    }

    if (request.method === "POST" && route.action === "disable") {
      const body = await readJsonBody(request, config.maxBodyBytes);
      const input = parseManagedPluginDisableRequest(body);
      const now = new Date().toISOString();
      if (
        route.pluginId === CUA_DRIVER_PLUGIN_ID
        && bundledEmbeddedCuaDriverGateEnabled(config, process.platform)
      ) {
        assertBundledCuaDriverWorkspace(config, cwd);
        const result = await bundledCuaDriverActivation.disable({
          store,
          descriptor,
          now,
          reason: input.reason,
        });
        writeBundledActivationResponse({
          response,
          cwd,
          descriptor,
          extensionRegistry,
          store,
          secretResolver,
          result,
          cuaDriverRuntimeAuthority: mcpBroker.cuaDriverRuntimeAuthority,
          cuaDriverFeatureFlags: config.cuaDriver,
          now,
        });
        return;
      }
      ensureManagedPluginRecord({
        store,
        descriptor,
        enabled: false,
        disabledReason: input.reason,
        now,
      });
      setLinkedContributionsEnabled(store, route.pluginId, false, now);
      invalidateDocumentProcessingRuntime(route.pluginId);
      store.appendManagedPluginEvent({
        pluginId: route.pluginId,
        type: "disabled",
        actor: "local-user",
        message: input.reason ? `Plugin disabled: ${input.reason}` : "Plugin disabled.",
      }, now);
      syncOfficeDocumentProcessingConsumer(officeDocumentsPlugin, route.pluginId, cwd);
      writeJson(response, 200, {
        plugin: getRequiredPluginView({ cwd, extensionRegistry, store, pluginId: route.pluginId, includeEvents: true, cuaDriverRuntimeAuthority: mcpBroker.cuaDriverRuntimeAuthority, cuaDriverFeatureFlags: config.cuaDriver }),
      });
      return;
    }

    if (request.method === "POST" && route.action === "check") {
      if (
        route.pluginId === CUA_DRIVER_PLUGIN_ID
        && bundledEmbeddedCuaDriverGateEnabled(config, process.platform)
      ) {
        assertBundledCuaDriverWorkspace(config, cwd);
        const now = new Date().toISOString();
        const result = await bundledCuaDriverActivation.check({ store, descriptor, now });
        writeBundledActivationResponse({
          response,
          cwd,
          descriptor,
          extensionRegistry,
          store,
          secretResolver,
          result,
          cuaDriverRuntimeAuthority: mcpBroker.cuaDriverRuntimeAuthority,
          cuaDriverFeatureFlags: config.cuaDriver,
          now,
        });
        return;
      }
      await handlePluginCheck({
        response,
        cwd,
        descriptor,
        extensionRegistry,
        store,
        pluginId: route.pluginId,
        mcpBroker,
        secretResolver,
        cuaDriverFeatureFlags: config.cuaDriver,
      });
      syncOfficeDocumentProcessingConsumer(officeDocumentsPlugin, route.pluginId, cwd);
      return;
    }

    if (request.method === "POST" && route.action === "install") {
      const body = await readJsonBody(request, config.maxBodyBytes);
      const input = parseManagedPluginInstallRequest(body);
      const now = new Date().toISOString();
      const result = await installBundledPluginPackage({
        cwd,
        store,
        pluginId: route.pluginId,
        options: input.options,
        now,
      });
      invalidateDocumentProcessingRuntime(result.descriptor.id);
      try {
        await verifyDocumentProcessingPackageAfterChange({
          descriptor: result.descriptor,
          store,
          mcpBroker,
          secretResolver,
          now,
        });
      } finally {
        syncOfficeDocumentProcessingConsumer(officeDocumentsPlugin, result.descriptor.id, cwd);
      }
      writeJson(response, 200, {
        plugin: getRequiredPluginView({ cwd, extensionRegistry, store, pluginId: result.descriptor.id, includeEvents: true, cuaDriverRuntimeAuthority: mcpBroker.cuaDriverRuntimeAuthority, cuaDriverFeatureFlags: config.cuaDriver }),
        package: publicPluginPackage(result.packageRecord),
      });
      return;
    }

    if (request.method === "POST" && route.action === "uninstall") {
      const body = await readJsonBody(request, config.maxBodyBytes);
      const input = parseManagedPluginUninstallRequest(body);
      const now = new Date().toISOString();
      const packageRecord = uninstallManagedPluginPackage({
        store,
        descriptor,
        reason: input.reason,
        now,
      });
      invalidateDocumentProcessingRuntime(route.pluginId);
      syncOfficeDocumentProcessingConsumer(officeDocumentsPlugin, route.pluginId, cwd);
      writeJson(response, 200, {
        plugin: getRequiredPluginView({ cwd, extensionRegistry, store, pluginId: route.pluginId, includeEvents: true, cuaDriverRuntimeAuthority: mcpBroker.cuaDriverRuntimeAuthority, cuaDriverFeatureFlags: config.cuaDriver }),
        ...(packageRecord ? { package: publicPluginPackage(packageRecord) } : {}),
      });
      return;
    }

    if (request.method === "POST" && route.action === "refresh-package") {
      const body = await readJsonBody(request, config.maxBodyBytes);
      const input = parseManagedPluginInstallRequest(body);
      const now = new Date().toISOString();
      const result = await refreshManagedPluginPackage({
        cwd,
        store,
        pluginId: route.pluginId,
        options: input.options,
        now,
      });
      invalidateDocumentProcessingRuntime(result.descriptor.id);
      try {
        await verifyDocumentProcessingPackageAfterChange({
          descriptor: result.descriptor,
          store,
          mcpBroker,
          secretResolver,
          now,
        });
      } finally {
        syncOfficeDocumentProcessingConsumer(officeDocumentsPlugin, result.descriptor.id, cwd);
      }
      writeJson(response, 200, {
        plugin: getRequiredPluginView({ cwd, extensionRegistry, store, pluginId: result.descriptor.id, includeEvents: true, cuaDriverRuntimeAuthority: mcpBroker.cuaDriverRuntimeAuthority, cuaDriverFeatureFlags: config.cuaDriver }),
        package: publicPluginPackage(result.packageRecord),
      });
      return;
    }

    if (request.method === "POST" && route.action === "apply-preset") {
      if (route.pluginId === CUA_DRIVER_PLUGIN_ID) {
        assertBundledCuaDriverRuntimeAvailable(config);
      }
      const body = await readJsonBody(request, config.maxBodyBytes);
      const input = parseManagedPluginApplyPresetRequest(body);
      await handlePluginApplyPreset({
        response,
        cwd,
        descriptor,
        extensionRegistry,
        store,
        pluginId: route.pluginId,
        options: input.options,
        operation: "apply",
        mcpBroker,
        secretResolver,
        cuaDriverFeatureFlags: config.cuaDriver,
      });
      syncOfficeDocumentProcessingConsumer(officeDocumentsPlugin, route.pluginId, cwd);
      return;
    }

    writeJson(response, 405, {
      error: "method_not_allowed",
      message: `${request.method} is not supported for plugin route.`,
    });
  } catch (error) {
    writeRouteError(response, error);
  }
}

export function assertBundledCuaDriverRuntimeAvailable(
  config: ResolvedDaemonConfig,
  platform: NodeJS.Platform = process.platform,
): void {
  if (bundledEmbeddedCuaDriverGateEnabled(config, platform)) {
    throw new HttpError(
      409,
      "cua_desktop_lease_unavailable",
      "Bundled Cua Driver runtime is not available until Desktop publishes a validated lease.",
    );
  }
}

function invalidateDocumentProcessingRuntime(pluginId: string): void {
  if (pluginId === PDF_DOCUMENTS_PLUGIN_ID || pluginId === OFFICE_PROCESSING_PLUGIN_ID) {
    closeDocumentProcessingRuntime(pluginId);
  }
}

function syncOfficeDocumentProcessingConsumer(
  officeDocumentsPlugin: OfficeDocumentsPluginService | undefined,
  pluginId: string,
  cwd: string,
): void {
  if (pluginId === OFFICE_PROCESSING_PLUGIN_ID) {
    officeDocumentsPlugin?.sync(cwd);
  }
}

async function verifyDocumentProcessingPackageAfterChange(input: {
  readonly descriptor: ManagedPluginDescriptor;
  readonly store: ReturnType<RunStoreRegistry["getStore"]>;
  readonly mcpBroker: McpBroker;
  readonly secretResolver: SecretResolver;
  readonly now: string;
}): Promise<void> {
  if (
    process.env.LING_DOCUMENT_PROCESSING_MODE !== "plugin"
    || (input.descriptor.id !== PDF_DOCUMENTS_PLUGIN_ID && input.descriptor.id !== OFFICE_PROCESSING_PLUGIN_ID)
  ) {
    return;
  }
  await checkInstalledPluginRuntimeDependencies({
    descriptor: input.descriptor,
    store: input.store,
    mcpBroker: input.mcpBroker,
    secretResolver: input.secretResolver,
    now: input.now,
  });
}

function assertBundledCuaDriverWorkspace(config: ResolvedDaemonConfig, cwd: string): void {
  if (cwd !== config.defaultWorkspaceCwd) {
    throw new HttpError(
      409,
      "cua_driver_workspace_mismatch",
      "Bundled Cua Driver is available only to the Desktop authority workspace.",
    );
  }
}

function writeBundledActivationResponse(input: {
  readonly response: ServerResponse;
  readonly cwd: string;
  readonly descriptor: ManagedPluginDescriptor;
  readonly extensionRegistry: LingExtensionRegistry;
  readonly store: ReturnType<RunStoreRegistry["getStore"]>;
  readonly secretResolver: SecretResolver;
  readonly result: BundledCuaDriverActivationResult;
  readonly cuaDriverRuntimeAuthority: McpBroker["cuaDriverRuntimeAuthority"];
  readonly cuaDriverFeatureFlags: ResolvedDaemonConfig["cuaDriver"];
  readonly now: string;
}): void {
  writeJson(input.response, input.result.statusCode, {
    ...(input.result.error
      ? {
          error: input.result.error,
          message: input.result.message ?? input.result.health.message ?? "Bundled Cua Driver activation failed.",
        }
      : {}),
    plugin: getRequiredPluginView({
      cwd: input.cwd,
      extensionRegistry: input.extensionRegistry,
      store: input.store,
      pluginId: input.descriptor.id,
      includeEvents: true,
      cuaDriverRuntimeAuthority: input.cuaDriverRuntimeAuthority,
      cuaDriverFeatureFlags: input.cuaDriverFeatureFlags,
    }),
    linkedMcpServer: publicMcpServer(
      input.store,
      input.result.linkedMcpServerId,
      input.secretResolver,
      input.now,
    ),
    ...(input.result.statusSnapshot ? { statusSnapshot: input.result.statusSnapshot } : {}),
    health: input.result.health,
    tools: input.result.tools,
  });
}

async function handlePluginCheck(input: {
  readonly response: ServerResponse;
  readonly cwd: string;
  readonly descriptor: ManagedPluginDescriptor;
  readonly extensionRegistry: LingExtensionRegistry;
  readonly store: ReturnType<RunStoreRegistry["getStore"]>;
  readonly pluginId: string;
  readonly mcpBroker: McpBroker;
  readonly secretResolver: SecretResolver;
  readonly cuaDriverFeatureFlags?: {
    readonly catalogManaged?: boolean;
    readonly bundledEmbedded: { readonly darwin: boolean; readonly win32: boolean };
    readonly packagedProvider: { readonly darwin: boolean; readonly win32: boolean };
  };
}): Promise<void> {
  return withRemotePluginMutation(input.pluginId, async () => {
    const now = new Date().toISOString();
    const record = ensureManagedPluginRecord({
    store: input.store,
    descriptor: input.descriptor,
    enabled: input.store.getManagedPlugin(input.pluginId)?.enabled ?? input.descriptor.defaultEnabled === true,
    now,
    });
    const health = await checkPluginHealth({
    descriptor: input.descriptor,
    store: input.store,
    mcpBroker: input.mcpBroker,
    secretResolver: input.secretResolver,
    now,
    });
    let storedHealth = input.store.upsertManagedPluginHealthSnapshot(health, now);
    let automaticRollback: { readonly version: string } | undefined;
    const currentPackage = input.store.getManagedPluginPackage(input.pluginId);
    const remoteHealthFailed = storedHealth.status === "failed"
    && (input.descriptor.sourceKind === "official-remote" || currentPackage?.sourceKind === "official-remote");
    const previousPackage = remoteHealthFailed ? currentPackage : undefined;
    // Host-cache selection changes through explicit rollback and takes effect on Desktop restart.
    if (remoteHealthFailed && !usesHostPluginCache(previousPackage?.cacheRef)) {
      try {
        const rolledBack = await rollbackRemotePluginSelection({
        store: input.store,
        extensionRegistry: input.extensionRegistry,
        pluginId: input.pluginId,
        now,
        cacheRef: previousPackage?.cacheRef,
        });
        const rolledBackDescriptor = rolledBack.descriptor;
        automaticRollback = { version: rolledBackDescriptor.version };
        const recoveredHealth = await checkPluginHealth({
        descriptor: rolledBackDescriptor,
        store: input.store,
        mcpBroker: input.mcpBroker,
        secretResolver: input.secretResolver,
        now,
        });
        storedHealth = input.store.upsertManagedPluginHealthSnapshot(recoveredHealth, now);
        input.store.appendManagedPluginEvent({
        pluginId: input.pluginId,
        type: "package_refreshed",
        actor: "system",
        message: `Plugin health check failed; rolled back to ${rolledBackDescriptor.version}.`,
        data: { version: rolledBackDescriptor.version },
        }, now);
      } catch {
        // Keep the original failed health result when no valid rollback exists.
      }
    }
    input.store.appendManagedPluginEvent({
    pluginId: input.pluginId,
    type: "checked",
    actor: "local-user",
    message: storedHealth.message,
    data: { status: storedHealth.status, ...(automaticRollback ? { automaticRollback } : {}) },
    }, now);
    const plugin = getRequiredPluginView({
    cwd: input.cwd,
    extensionRegistry: input.extensionRegistry,
    store: input.store,
    pluginId: record.id,
    includeEvents: true,
    cuaDriverRuntimeAuthority: input.mcpBroker.cuaDriverRuntimeAuthority,
    cuaDriverFeatureFlags: input.cuaDriverFeatureFlags,
    });
    const status = storedHealth.status === "failed" ? 400 : 200;
    writeJson(input.response, status, status === 200
    ? { plugin, health: storedHealth }
    : {
        error: storedHealth.details && isRecord(storedHealth.details) && typeof storedHealth.details.errorCode === "string"
          ? storedHealth.details.errorCode
          : "plugin_check_failed",
        message: storedHealth.message ?? "Plugin check failed.",
        plugin,
        health: storedHealth,
      });
  });
}

async function rollbackRemotePluginSelection(input: {
  readonly store: ReturnType<RunStoreRegistry["getStore"]>;
  readonly extensionRegistry: LingExtensionRegistry;
  readonly pluginId: string;
  readonly now: string;
  readonly cacheRef?: string;
}): Promise<{ readonly descriptor: ManagedPluginDescriptor; readonly packageRecord: ManagedPluginPackageRecord }> {
  const previousPackage = input.store.getManagedPluginPackage(input.pluginId);
  const rolledBack = await rollbackRemotePluginArtifact({
    paths: input.store.paths,
    pluginId: input.pluginId,
    now: input.now,
    cacheRef: input.cacheRef,
    lingVersion: LING_PRODUCT_VERSION,
  });
  const descriptor = rolledBack.plugin.validation.compiledDescriptor;
  if (!descriptor) throw new HttpError(400, "plugin_package_invalid", "Previous plugin package did not produce a valid descriptor.");
  invalidateDocumentProcessingRuntime(descriptor.id);
  const packageRecord = input.store.upsertManagedPluginPackage({
    pluginId: descriptor.id,
    sourceKind: "official-remote",
    version: descriptor.version,
    status: "installed",
    cacheRef: rolledBack.pointer.cacheRef ?? "",
    packageHash: rolledBack.pointer.packageHash ?? "",
    manifestJson: JSON.stringify(rolledBack.plugin.manifest),
    artifactId: rolledBack.pointer.artifactId,
    platform: rolledBack.pointer.platform,
    arch: rolledBack.pointer.arch,
    sourceUrl: rolledBack.pointer.sourceUrl,
    catalogVersion: rolledBack.pointer.catalogVersion,
    previousVersion: previousPackage?.version,
  }, input.now);
  if (usesHostPluginCache(rolledBack.pointer.cacheRef)) {
    ensureNativePluginEventOwner(input.store, input.extensionRegistry, descriptor.id, input.now);
  } else {
    const enabled = input.store.getManagedPlugin(descriptor.id)?.enabled ?? false;
    ensureManagedPluginRecord({ store: input.store, descriptor, enabled, now: input.now });
    await linkVerifiedPluginContributions({
      store: input.store,
      pluginPackage: rolledBack.plugin,
      enabled,
      now: input.now,
    });
  }
  return { descriptor, packageRecord };
}

async function handlePluginApplyPreset(input: {
  readonly response: ServerResponse;
  readonly cwd: string;
  readonly descriptor: ManagedPluginDescriptor;
  readonly extensionRegistry: LingExtensionRegistry;
  readonly store: ReturnType<RunStoreRegistry["getStore"]>;
  readonly pluginId: string;
  readonly options: Readonly<Record<string, unknown>>;
  readonly operation: "apply" | "enable";
  readonly mcpBroker: McpBroker;
  readonly secretResolver: SecretResolver;
  readonly cuaDriverFeatureFlags?: {
    readonly catalogManaged?: boolean;
    readonly bundledEmbedded: { readonly darwin: boolean; readonly win32: boolean };
    readonly packagedProvider: { readonly darwin: boolean; readonly win32: boolean };
  };
}): Promise<void> {
  if (input.pluginId !== CUA_DRIVER_PLUGIN_ID) {
    throw new HttpError(400, "plugin_preset_not_applicable", `Plugin does not support apply-preset: ${input.pluginId}`);
  }
  const now = new Date().toISOString();
  const command = typeof input.options.command === "string" ? input.options.command : undefined;
  const result = await activateCuaDriver({
    store: input.store,
    descriptor: input.descriptor,
    pluginId: input.pluginId,
    command,
    operation: input.operation,
    mcpBroker: input.mcpBroker,
    secretResolver: input.secretResolver,
    now,
  });
  writeJson(input.response, result.statusCode, {
    ...(result.error ? { error: result.error, message: result.message ?? result.health.message ?? "Cua Driver activation failed." } : {}),
    plugin: getRequiredPluginView({
      cwd: input.cwd,
      extensionRegistry: input.extensionRegistry,
      store: input.store,
      pluginId: input.pluginId,
      includeEvents: true,
      cuaDriverRuntimeAuthority: input.mcpBroker.cuaDriverRuntimeAuthority,
      cuaDriverFeatureFlags: input.cuaDriverFeatureFlags,
    }),
    ...(result.linkedMcpServerId ? { linkedMcpServer: publicMcpServer(input.store, result.linkedMcpServerId, input.secretResolver, now) } : {}),
    ...(result.statusSnapshot ? { statusSnapshot: result.statusSnapshot } : {}),
    health: result.health,
    tools: result.tools,
  });
}

async function checkPluginHealth(input: {
  readonly descriptor: ManagedPluginDescriptor;
  readonly store: ReturnType<RunStoreRegistry["getStore"]>;
  readonly mcpBroker: McpBroker;
  readonly secretResolver: SecretResolver;
  readonly now: string;
}): Promise<ManagedPluginHealthSnapshot> {
  if (input.descriptor.id === PDF_DOCUMENTS_PLUGIN_ID || input.descriptor.id === OFFICE_PROCESSING_PLUGIN_ID) {
    const runtimePluginId = input.descriptor.id === PDF_DOCUMENTS_PLUGIN_ID
      ? PDF_DOCUMENTS_RUNTIME_PLUGIN_ID
      : OFFICE_PROCESSING_RUNTIME_PLUGIN_ID;
    try {
      const runtime = await checkDocumentProcessingRuntime(runtimePluginId);
      return createPluginHealthSnapshot({
        pluginId: input.descriptor.id,
        now: input.now,
        status: "ready",
        message: "Document processing runtime is ready.",
        details: runtime,
      });
    } catch (error) {
      return createPluginHealthSnapshot({
        pluginId: input.descriptor.id,
        now: input.now,
        status: "failed",
        message: error instanceof Error ? error.message : String(error),
        details: {
          errorCode: error && typeof error === "object" && "code" in error
            && typeof error.code === "string" ? error.code : "document_processing_runtime_unavailable",
        },
      });
    }
  }
  if (input.descriptor.id === CUA_DRIVER_PLUGIN_ID || input.descriptor.id === "official:cua-driver") {
    if (!isCuaDriverPlatformSupported()) {
      return createPluginHealthSnapshot({
        pluginId: input.descriptor.id,
        now: input.now,
        status: "failed",
        message: CUA_DRIVER_UNSUPPORTED_PLATFORM_MESSAGE,
        details: { errorCode: "plugin_platform_blocked" },
      });
    }
    if (input.descriptor.id === "official:cua-driver") {
      assertExclusiveBundledCuaMcpServerOwnership({
        store: input.store,
        descriptor: input.descriptor,
        now: input.now,
      });
    }
    const linkedServer = input.store.getMcpServer(CUA_DRIVER_MCP_SERVER_ID);
    if (linkedServer) {
      const result = await input.mcpBroker.checkServer(linkedServer, {
        secretResolver: input.secretResolver,
        now: () => input.now,
      });
      const statusSnapshot = input.store.upsertMcpStatusSnapshot(result.statusSnapshot, input.now);
      if (statusSnapshot.status !== "ready") {
        return pluginHealthFromMcpSnapshot(input.descriptor.id, statusSnapshot);
      }
      if (process.platform === "win32") {
        const listed = await input.mcpBroker.listTools(linkedServer, {
          secretResolver: input.secretResolver,
          now: () => input.now,
        });
        const listedSnapshot = input.store.upsertMcpStatusSnapshot(listed.statusSnapshot, input.now);
        if (listedSnapshot.status !== "ready") {
          return pluginHealthFromMcpSnapshot(input.descriptor.id, listedSnapshot);
        }
        const tools = applyCuaDriverToolApprovalOverrides(listed.tools);
        input.store.replaceMcpServerTools(linkedServer.id, tools, input.now);
        const providerHealth = await checkCuaDriverProviderHealth({
          server: linkedServer,
          mcpBroker: input.mcpBroker,
          secretResolver: input.secretResolver,
          now: input.now,
          availableToolNames: tools.map((tool) => tool.rawName),
        });
        return createPluginHealthSnapshot({
          pluginId: input.descriptor.id,
          now: input.now,
          status: providerHealth.ok ? "ready" : "failed",
          message: providerHealth.message,
          details: providerHealth.details,
        });
      }
      return pluginHealthFromMcpSnapshot(input.descriptor.id, statusSnapshot);
    }
    const command = resolveCuaDriverCommand();
    return createPluginHealthSnapshot({
      pluginId: input.descriptor.id,
      now: input.now,
      status: command.ok ? "ready" : "failed",
      message: command.ok
        ? "cua-driver binary found."
        : command.message ?? "cua-driver binary was not found.",
      details: command.ok
        ? { binaryFound: true }
        : { errorCode: "plugin_binary_not_found" },
    });
  }
  const mcpContribution = input.store.listManagedPluginContributions(input.descriptor.id)
    .find((contribution) => contribution.contributionKind === "mcp-server");
  if (input.descriptor.contributions.some((contribution) => contribution.kind === "mcp-server")) {
    const linkedServer = mcpContribution?.linkedResourceId
      ? input.store.getMcpServer(mcpContribution.linkedResourceId)
      : undefined;
    if (!linkedServer) {
      return createPluginHealthSnapshot({
        pluginId: input.descriptor.id,
        now: input.now,
        status: "failed",
        message: "Linked MCP server is missing.",
        details: { errorCode: "plugin_linked_resource_missing" },
      });
    }
    const result = await input.mcpBroker.checkServer(linkedServer, {
      secretResolver: input.secretResolver,
      now: () => input.now,
    });
    const statusSnapshot = input.store.upsertMcpStatusSnapshot(result.statusSnapshot, input.now);
    return pluginHealthFromMcpSnapshot(input.descriptor.id, statusSnapshot);
  }
  return createPluginHealthSnapshot({
    pluginId: input.descriptor.id,
    now: input.now,
    status: "ready",
    message: "Built-in plugin metadata is available.",
  });
}


function setLinkedContributionsEnabled(
  store: ReturnType<RunStoreRegistry["getStore"]>,
  pluginId: string,
  enabled: boolean,
  now: string,
): void {
  const contributions = store.listManagedPluginContributions(pluginId);
  if (contributions.length > 0) {
    store.replaceManagedPluginContributions(
      pluginId,
      contributions.map((contribution) => ({
        contributionKind: contribution.contributionKind,
        contributionId: contribution.contributionId,
        linkedResourceId: contribution.linkedResourceId,
        enabled,
      })),
      now,
    );
  }
  for (const contribution of contributions) {
    if (contribution.contributionKind === "mcp-server" && contribution.linkedResourceId) {
      store.updateMcpServer(contribution.linkedResourceId, { enabled }, now);
    }
  }
}

function ensureNativePluginEventOwner(
  store: ReturnType<RunStoreRegistry["getStore"]>,
  extensionRegistry: LingExtensionRegistry,
  pluginId: string,
  now: string,
): void {
  if (store.getManagedPlugin(pluginId)) return;
  const descriptor = getManagedPluginDescriptor(extensionRegistry, store, pluginId);
  if (!descriptor) throw new HttpError(404, "plugin_not_found", `Plugin not found: ${pluginId}`);
  ensureManagedPluginRecord({ store, descriptor, enabled: false, now });
}

function getRequiredPluginView(input: {
  readonly cwd: string;
  readonly extensionRegistry: LingExtensionRegistry;
  readonly store: ReturnType<RunStoreRegistry["getStore"]>;
  readonly pluginId: string;
  readonly includeEvents: boolean;
  readonly cuaDriverRuntimeAuthority: McpBroker["cuaDriverRuntimeAuthority"];
  readonly cuaDriverFeatureFlags?: {
    readonly catalogManaged?: boolean;
    readonly bundledEmbedded: { readonly darwin: boolean; readonly win32: boolean };
    readonly packagedProvider: { readonly darwin: boolean; readonly win32: boolean };
  };
}) {
  const plugin = getManagedPluginView({
    cwd: input.cwd,
    extensionRegistry: input.extensionRegistry,
    store: input.store,
    pluginId: input.pluginId,
    now: new Date().toISOString(),
    includeEvents: input.includeEvents,
    cuaDriverRuntimeAuthority: input.cuaDriverRuntimeAuthority,
    cuaDriverFeatureFlags: input.cuaDriverFeatureFlags,
  });
  if (!plugin) {
    throw new HttpError(404, "plugin_not_found", `Plugin not found: ${input.pluginId}`);
  }
  return plugin;
}

function publicMcpServer(
  store: ReturnType<RunStoreRegistry["getStore"]>,
  serverId: string,
  secretResolver: SecretResolver,
  now: string,
): PublicMcpServer | undefined {
  const server = store.getMcpServer(serverId);
  return server ? toPublicMcpServer({ store, server, secretResolver, now }) : undefined;
}

function publicPluginPackage(record: ManagedPluginPackageRecord) {
  return {
    pluginId: record.pluginId,
    sourceKind: record.sourceKind,
    version: record.version,
    status: record.status,
    cacheRef: record.cacheRef,
    packageHash: record.packageHash,
    installedAt: record.installedAt,
    updatedAt: record.updatedAt,
    uninstalledAt: record.uninstalledAt,
    artifactId: record.artifactId,
    platform: record.platform,
    arch: record.arch,
    sourceUrl: record.sourceUrl,
    catalogVersion: record.catalogVersion,
    previousVersion: record.previousVersion,
  };
}

function toPluginArtifactPlatform(platform: NodeJS.Platform): "darwin" | "linux" | "win32" {
  if (platform === "darwin" || platform === "linux" || platform === "win32") return platform;
  throw new HttpError(409, "plugin_platform_unsupported", `Official plugins are not supported on ${platform}.`);
}

function toPluginArtifactArchitecture(arch: string): "arm64" | "x64" | "ia32" | "universal" {
  if (arch === "arm64" || arch === "x64" || arch === "ia32") return arch;
  throw new HttpError(409, "plugin_architecture_unsupported", `Official plugins are not supported on ${arch}.`);
}

function writeRouteError(response: ServerResponse, error: unknown): void {
  writeJson(response, error instanceof HttpError ? error.statusCode : 400, {
    error: error instanceof HttpError ? error.code : "bad_request",
    message: error instanceof Error ? error.message : String(error),
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readChromeHealthError(health: ManagedPluginHealthSnapshot): string {
  return isRecord(health.details) && typeof health.details.errorCode === "string"
    ? health.details.errorCode
    : "chrome_browser_disconnected";
}
