import { createHash } from "node:crypto";
import { cuaDriverArtifactLayoutFor } from "./cua-driver-artifact-layout.mjs";

export const CUA_DRIVER_LEGACY_CATALOG_LOCK_SHA256 =
  "3c61056f81b8b453b0c063239c984cf2865a00c8f2540929e67706da1674fe34";

/** @param {string} pluginVersion */
export function cuaDriverCatalogProviderVersion(pluginVersion) {
  return pluginVersion === "0.2.2" || pluginVersion === "0.2.3" ? "0.8.3" : "0.9.1";
}

/** @param {string} pluginVersion @param {string} executableRelativePath */
export function cuaDriverCatalogExecutablePath(pluginVersion, executableRelativePath) {
  return `runtime/providers/cua-driver/${cuaDriverCatalogProviderVersion(pluginVersion)}-ling.1/${executableRelativePath}`;
}

/**
 * Validate a catalog provider against the exact bytes of its reviewed source build.
 * The caller supplies the archive or runtime digest observed under the catalog trust root.
 *
 * @param {{
 *   platform: "darwin" | "win32",
 *   lock: import("@ling-stack/contracts").BundledCuaDriverDistributionLockV2,
 *   lockDigest: string,
 *   executableDigest: string,
 *   seal: unknown,
 * }} input
 */
export function validateCuaDriverCatalogSourceSeal({ platform, lock, lockDigest, executableDigest, seal }) {
  const platformLock = platform === "darwin" ? lock.platforms.darwin : lock.platforms.win32X64;
  if (!platformLock || !isRecord(seal)
    || seal.signingTier !== "unsigned_dev" || seal.distributionChannel !== "development"
    || seal.productionEligible !== false || seal.platform !== platform
    || seal.componentId !== platformLock.componentId
    || seal.providerVersion !== lock.upstream.version || seal.distributionRevision !== lock.distributionRevision
    || seal.lockSha256 !== lockDigest
    || seal.toolsListCanonicalSha256 !== platformLock.compatibility.toolsListSha256
    || seal.serverInitializeProtocolVersion !== platformLock.compatibility.serverInitializeProtocolVersion
    || seal.healthSchemaVersion !== platformLock.compatibility.healthSchemaVersion
    || seal.stateSchemaVersion !== platformLock.runtime.stateSchemaVersion) {
    throw new Error("Cua Driver source seal does not match the reviewed lock.");
  }
  if (platformLock.componentId === "cua-driver-darwin") {
    const cdhash = seal.cdhashes?.arm64;
    const requirement = `cdhash H"${cdhash}"`;
    if (seal.schemaVersion !== 1 || seal.executableRelativePath !== cuaDriverArtifactLayoutFor("darwin").packagedExecutableName
      || seal.executableSha256 !== executableDigest || executableDigest !== platformLock.sourceBuild.binarySha256BeforeSigning
      || !Array.isArray(seal.architectures) || seal.architectures.join(",") !== "arm64"
      || typeof cdhash !== "string" || !/^[a-f0-9]{40}$/u.test(cdhash)
      || seal.codeIdentifier !== "ling-cua-driver-presign" || seal.teamId !== "not set"
      || seal.hardenedRuntime !== false || seal.designatedRequirement !== requirement
      || seal.designatedRequirementSha256 !== sha256(requirement)
      || seal.entitlementsCanonicalSha256 !== sha256("{}")) {
      throw new Error("Cua Driver macOS source seal does not describe the locked ad-hoc binary.");
    }
    return;
  }
  if (seal.schemaVersion !== 2 || seal.integrityCatalogRelativePath !== null
    || !Array.isArray(seal.limitations) || seal.limitations.join(",") !== platformLock.runtime.limitations.join(",")
    || !isRecord(seal.main) || seal.main.authenticodeStatus !== "NotSigned"
    || seal.main.architecture !== platformLock.binary.architecture || seal.main.relativePath !== platformLock.binary.mainRelativePath
    || seal.main.peManifestCanonicalSha256 !== platformLock.binary.mainManifestCanonicalSha256
    || seal.main.sha256 !== executableDigest || executableDigest !== platformLock.sourceBuild.binariesSha256BeforeSigning.main
    || Object.keys(seal.main).length !== 5) {
    throw new Error("Cua Driver Windows source seal does not describe the locked unsigned PE.");
  }
}

/** @param {unknown} value @returns {value is Record<string, any>} */
function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** @param {string} value */
function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}
