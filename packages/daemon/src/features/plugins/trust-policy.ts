import {
  OFFICIAL_PLUGIN_ARTIFACT_PUBLIC_KEY,
  OFFICIAL_PLUGIN_CATALOG_PUBLIC_KEY,
} from "@ling-stack/core/official-plugin-runtime";

/** Packaged Desktop must use the immutable trust roots and remote catalog. */
export function isPackagedDesktopProcess(): boolean {
  return process.env.LING_STACK_PACKAGED_DESKTOP === "1";
}

export function assertPackagedPluginTrustBoundary(input: {
  readonly catalogUrl?: string;
  readonly catalogSignatureUrl?: string;
  readonly catalogPublicKey?: string;
  readonly artifactPublicKey?: string;
} = {}): void {
  if (!isPackagedDesktopProcess()) return;
  const environmentOverride = [
    "LING_PLUGIN_CATALOG_FILE",
    "LING_PLUGIN_CATALOG_URL",
    "LING_PLUGIN_CATALOG_PUBLIC_KEY",
    "LING_PLUGIN_ARTIFACT_PUBLIC_KEY",
    "LING_PLUGIN_ARTIFACT_DIR",
  ].find((name) => process.env[name] !== undefined);
  if (environmentOverride
    || input.catalogUrl !== undefined
    || input.catalogSignatureUrl !== undefined
    || input.catalogPublicKey !== undefined
    || input.artifactPublicKey !== undefined) {
    throw new Error("packaged_plugin_trust_override_forbidden");
  }
}

export function officialCatalogPublicKey(): string {
  assertPackagedPluginTrustBoundary();
  return OFFICIAL_PLUGIN_CATALOG_PUBLIC_KEY;
}

export function officialArtifactPublicKey(input: { readonly officialReleaseUrl?: boolean } = {}): string | undefined {
  assertPackagedPluginTrustBoundary();
  if (isPackagedDesktopProcess()) return OFFICIAL_PLUGIN_ARTIFACT_PUBLIC_KEY;
  if (process.env.LING_PLUGIN_ARTIFACT_PUBLIC_KEY) return process.env.LING_PLUGIN_ARTIFACT_PUBLIC_KEY;
  return input.officialReleaseUrl ? OFFICIAL_PLUGIN_ARTIFACT_PUBLIC_KEY : undefined;
}
