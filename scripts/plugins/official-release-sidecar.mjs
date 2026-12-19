import { readFile, stat } from "node:fs/promises";
import { cuaDriverCatalogProviderVersion } from "../../apps/desktop/shared/cua-driver-catalog-source-seal.mjs";
import { comparePluginVersions } from "../../packages/contracts/src/plugins.ts";

/** @param {string} path @param {VerifyOfficialReleaseSidecarInput} expected */
export async function verifyOfficialReleaseSidecar(path, expected) {
  const info = await stat(path);
  if (!info.isFile() || info.size < 1 || info.size > 64 * 1024) {
    throw new Error(`Invalid release sidecar size for ${expected.artifactId}.`);
  }
  const record = JSON.parse(await readFile(path, "utf8"));
  if (record?.channel !== "stable") {
    throw new Error(`A stable release sidecar is required for ${expected.artifactId}.`);
  }
  for (const [field, value] of Object.entries(expected)) {
    if (record[field] !== value) {
      throw new Error(`Release sidecar field ${field} does not match ${expected.artifactId}.`);
    }
  }
  // Catalog-managed Desktop 0.1.0 builds include a reader fixed to 0.8.3-ling.1.
  if (expected.pluginId === "official:cua-driver" && cuaDriverCatalogProviderVersion(expected.version) !== "0.8.3"
    && (!expected.minLingVersion || comparePluginVersions(expected.minLingVersion, "0.1.0") <= 0)) {
    throw new Error(`${expected.artifactId} requires a minLingVersion greater than 0.1.0 for the Cua Driver runtime path.`);
  }
}

/**
 * @typedef {object} VerifyOfficialReleaseSidecarInput
 * @property {string} artifactId
 * @property {string} pluginId
 * @property {string} version
 * @property {string} platform
 * @property {string} arch
 * @property {string} url
 * @property {number} sizeBytes
 * @property {string} sha256
 * @property {string} [minLingVersion]
 * @property {string} [maxLingVersion]
 * @property {boolean} [rollbackAllowed]
 */
