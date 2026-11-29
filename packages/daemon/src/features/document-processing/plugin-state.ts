import {
  OFFICE_DOCUMENTS_MCP_SERVER_ID,
  OFFICE_PROCESSING_PLUGIN_ID,
  PDF_DOCUMENTS_PLUGIN_ID,
  isOfficeDocumentToolName,
} from "@ling-stack/contracts";
import type { ManagedPluginStoreFacet } from "@ling-stack/core";
import {
  isOfficialNativePluginId,
  readOfficialPluginRuntimePointerSync,
  usesHostPluginCache,
} from "@ling-stack/core/official-plugin-runtime";

export type DocumentProcessingPluginKind = "pdf" | "office";
export type DocumentProcessingPluginErrorCode =
  | "document_processing_plugin_not_installed"
  | "document_processing_plugin_disabled"
  | "document_processing_plugin_dependency_missing"
  | "document_processing_plugin_incompatible"
  | "document_processing_plugin_failed"
  | "document_processing_plugin_health_unknown";

export interface DocumentProcessingPluginAvailability {
  readonly enabled: boolean;
  readonly errorCode?: DocumentProcessingPluginErrorCode;
  readonly errorMessage?: string;
  readonly pluginId?: string;
  readonly runtimeMode?: "plugin";
}

/**
 * Resolve workspace-local processing availability at the execution boundary.
 * Compatibility mode intentionally remains available when no managed-plugin
 * record exists; packaged/plugin mode requires an explicitly enabled record.
 */
export function resolveDocumentProcessingPluginAvailability(
  store: Partial<Pick<ManagedPluginStoreFacet,
    "getManagedPlugin" | "getManagedPluginHealthSnapshot" | "getManagedPluginPackage">>
    | undefined,
  kind: DocumentProcessingPluginKind,
): DocumentProcessingPluginAvailability {
  const pluginId = kind === "pdf" ? PDF_DOCUMENTS_PLUGIN_ID : OFFICE_PROCESSING_PLUGIN_ID;
  const label = kind === "pdf" ? "PDF" : "Office";
  const record = store?.getManagedPlugin?.(pluginId);
  if (record?.enabled === false) {
    return {
      enabled: false,
      errorCode: "document_processing_plugin_disabled",
      errorMessage: `${label} document processing is disabled for this workspace.`,
    };
  }
  if (process.env.LING_DOCUMENT_PROCESSING_MODE === "plugin" && record?.enabled !== true) {
    return {
      enabled: false,
      errorCode: "document_processing_plugin_not_installed",
      errorMessage: `${label} document processing is not enabled for this workspace.`,
    };
  }
  if (process.env.LING_DOCUMENT_PROCESSING_MODE === "plugin") {
    const getManagedPluginPackage = store?.getManagedPluginPackage;
    const packageRecord = getManagedPluginPackage?.(pluginId);
    if (getManagedPluginPackage && (!packageRecord || packageRecord.status !== "installed")) {
      return {
        enabled: false,
        errorCode: "document_processing_plugin_not_installed",
        errorMessage: `${label} document processing package is not installed for this workspace.`,
      };
    }
    const getManagedPluginHealthSnapshot = store?.getManagedPluginHealthSnapshot;
    const health = getManagedPluginHealthSnapshot?.(pluginId, new Date().toISOString());
    if (getManagedPluginHealthSnapshot && health?.status !== "ready") {
      const errorCode = health?.status === "failed" || health?.status === "expired"
        ? documentProcessingHealthErrorCode(health.details)
        : "document_processing_plugin_health_unknown";
      return {
        enabled: false,
        errorCode,
        errorMessage: health?.message ?? `${label} document processing runtime health has not been verified.`,
      };
    }
    if (getManagedPluginHealthSnapshot && packageRecord && usesHostPluginCache(packageRecord.cacheRef)) {
      const selectionError = resolveHostSelectionError(pluginId, packageRecord, health);
      if (selectionError) return { enabled: false, ...selectionError };
    }
  }
  return process.env.LING_DOCUMENT_PROCESSING_MODE === "plugin"
    ? { enabled: true, pluginId, runtimeMode: "plugin" }
    : { enabled: true };
}

function resolveHostSelectionError(
  pluginId: string,
  packageRecord: NonNullable<ReturnType<NonNullable<ManagedPluginStoreFacet["getManagedPluginPackage"]>>>,
  health: ReturnType<NonNullable<ManagedPluginStoreFacet["getManagedPluginHealthSnapshot"]>>,
): Pick<DocumentProcessingPluginAvailability, "errorCode" | "errorMessage"> | undefined {
  if (!isOfficialNativePluginId(pluginId)) {
    return {
      errorCode: "document_processing_plugin_incompatible",
      errorMessage: "The document processing package uses an unsupported host runtime selection.",
    };
  }
  let pointer;
  try {
    pointer = readOfficialPluginRuntimePointerSync({ pluginId });
  } catch (error) {
    return {
      errorCode: "document_processing_plugin_failed",
      errorMessage: error instanceof Error ? error.message : String(error),
    };
  }
  if (!pointer) {
    return {
      errorCode: "document_processing_plugin_not_installed",
      errorMessage: "The selected document processing runtime is not installed on this host.",
    };
  }
  if (pointer.pluginId !== packageRecord.pluginId
    || pointer.version !== packageRecord.version
    || pointer.cacheRef !== packageRecord.cacheRef
    || pointer.packageHash !== packageRecord.packageHash
    || pointer.artifactId !== packageRecord.artifactId
    || pointer.platform !== packageRecord.platform
    || pointer.arch !== packageRecord.arch
    || pointer.platform !== process.platform
    || pointer.arch !== process.arch
    || typeof pointer.runtimeChecksumSignature !== "string") {
    return {
      errorCode: "document_processing_plugin_health_unknown",
      errorMessage: "The host runtime selection changed; run a plugin health check before using document processing.",
    };
  }
  const details = health?.details;
  if (!isRecord(details) || details.pluginId !== pluginId || details.version !== packageRecord.version) {
    return {
      errorCode: "document_processing_plugin_health_unknown",
      errorMessage: "The document processing runtime health check does not match the selected package.",
    };
  }
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function throwIfDocumentProcessingPluginUnavailable(
  availability: DocumentProcessingPluginAvailability,
): void {
  if (availability.enabled) return;
  const error = new Error(availability.errorMessage ?? "Document processing plugin is unavailable.");
  Object.defineProperty(error, "code", {
    configurable: true,
    enumerable: false,
    value: availability.errorCode ?? "document_processing_plugin_not_installed",
    writable: false,
  });
  throw error;
}

/** Keep stale persisted MCP tool rows out of user/model-facing catalogs. */
export function isOfficeDocumentToolAvailable(
  store: Partial<Pick<ManagedPluginStoreFacet,
    "getManagedPlugin" | "getManagedPluginHealthSnapshot" | "getManagedPluginPackage">>,
  serverId: string,
  rawName: string,
): boolean {
  return serverId !== OFFICE_DOCUMENTS_MCP_SERVER_ID
    || !isOfficeDocumentToolName(rawName)
    || resolveDocumentProcessingPluginAvailability(store, "office").enabled;
}

function documentProcessingHealthErrorCode(details: unknown): DocumentProcessingPluginErrorCode {
  const raw = details && typeof details === "object" && !Array.isArray(details) &&
    "errorCode" in details && typeof details.errorCode === "string"
    ? details.errorCode
    : undefined;
  if (raw === "document_processing_plugin_not_installed") return raw;
  if (raw && /incompat/iu.test(raw)) return "document_processing_plugin_incompatible";
  if (raw && /(depend|module|package|binary|not[_-]?found)/iu.test(raw)) {
    return "document_processing_plugin_dependency_missing";
  }
  return "document_processing_plugin_failed";
}
