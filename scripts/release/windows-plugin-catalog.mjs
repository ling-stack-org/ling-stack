import assert from "node:assert/strict";
import { DEFAULT_PLUGIN_CATALOG_URL, selectOfficialPluginArtifact } from "../../packages/daemon/dist/features/plugins/remote-catalog.js";

// The installed Daemon filters artifacts by Ling version but retains the catalog-wide latestStableVersion.
export function selectWindowsCatalogArtifact(result, pluginId, version) {
  assert.equal(result.signatureVerified, true);
  assert.equal(result.catalogUrl, DEFAULT_PLUGIN_CATALOG_URL);
  const artifact = selectOfficialPluginArtifact({
    catalog: result.catalog, pluginId, platform: "win32", arch: "x64", channel: "stable", version,
  });
  assert.match(artifact.signature, /^ed25519:/u);
  assert.match(artifact.runtimeChecksumSignature, /^ed25519:/u);
  return artifact;
}

export function reviewedWindowsCatalogArtifacts(result, byPhase) {
  const artifacts = new Map();
  for (const versions of byPhase) {
    for (const pin of versions) {
      const artifact = selectWindowsCatalogArtifact(result, pin.id, pin === versions.at(-1) ? undefined : pin.version);
      assert.equal(artifact.version, pin.version, `${pin.id} latest compatible version differs from the reviewed pin`);
      assert.equal(artifact.sha256, pin.sha256, `${pin.id}/${pin.version} differs from reviewed bytes`);
      artifacts.set(`${pin.id}/${pin.version}`, artifact);
    }
  }
  return artifacts;
}
