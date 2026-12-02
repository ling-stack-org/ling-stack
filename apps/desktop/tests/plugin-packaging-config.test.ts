import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { withCuaDriverBuilderEnvironment } from "../scripts/cua-driver-builder-environment.mjs";
import { verifyCandidateCuaDriverAuthority } from "../../../scripts/release/verify-desktop-package.mjs";
import { CUA_DRIVER_PACKAGE_AUTHORITY_METADATA_KEY, createExternalOnlyCuaDriverPackageAuthority } from "../shared/cua-driver-package-authority-contract.mjs";
import { writeCuaDriverPackageAuthorityFiles } from "../scripts/cua-driver-package-runtime-policy.mjs";

type Resource = { readonly to?: string };
type BuilderConfig = {
  readonly extraResources: readonly Resource[];
  readonly files: readonly { readonly filter: readonly string[] }[];
  readonly extraMetadata: { readonly lingPluginResourceMode: string };
  readonly mac: { readonly extraResources: readonly Resource[] };
};

const desktop = fileURLToPath(new URL("../", import.meta.url));
const desktopRequire = createRequire(new URL("../package.json", import.meta.url));
const builderRequire = createRequire(desktopRequire.resolve("electron-builder/package.json"));
const { getConfig } = builderRequire("app-builder-lib/out/util/config/config.js") as {
  getConfig(projectDir: string, configPath: null, config: BuilderConfig): Promise<BuilderConfig>;
};

test("the macOS Builder merge excludes compatibility plugin resources in on-demand mode", async () => {
  for (const [setting, mode] of [["0", "bundled"], ["1", "on-demand"]]) {
    await withCuaDriverBuilderEnvironment({
      LING_PLUGIN_EXTERNAL_ONLY: setting,
      LING_CUA_DRIVER_CATALOG_MANAGED: "0",
      LING_CUA_DRIVER_PACKAGE_PROVIDER: "0",
      LING_CUA_PACKAGE_HOST_AUTHORITY_JSON: undefined,
      LING_CUA_PACKAGE_RESOURCES_ROOT: undefined,
      LING_CUA_SIGNING_TIER: "unsigned_dev",
      LING_CUA_DISTRIBUTION_CHANNEL: "development",
    }, async () => {
      const url = new URL("../scripts/cua-driver-electron-builder.config.mjs", import.meta.url);
      url.searchParams.set("pluginResourceMode", mode);
      const { default: config } = await import(url.href) as { default: BuilderConfig };
      const effective = await getConfig(desktop, null, config);
      const roots = effective.extraResources.map(resource => resource.to?.split("/")[0]);
      for (const root of ["office-driver", "browser-host", "browser-extension", "bundled"]) {
        assert.equal(roots.includes(root), mode === "bundled", root);
      }
      assert.equal(effective.extraMetadata.lingPluginResourceMode, mode);
      assert.ok(roots.includes("web"));
      assert.ok(effective.mac.extraResources.some(resource => resource.to === "office-local"));
      assert.equal(effective.files.some(entry => entry.filter.includes("!dist/office-driver{,/**/*}")), mode === "on-demand");
    });
  }
});

test("candidate verification checks the catalog authority and its actual packaged policy bytes", async t => {
  const resources = await mkdtemp(join(tmpdir(), "ling-catalog-candidate-"));
  t.after(() => rm(resources, { recursive: true, force: true }));
  const outputRoot = join(resources, "providers", "cua-driver");
  await mkdir(outputRoot, { recursive: true });
  const signingProfile = { signingTier: "production_signed", distributionChannel: "production" };
  const { hostAuthority, capabilitiesPath } = await writeCuaDriverPackageAuthorityFiles({
    outputRoot, platform: "darwin", providerSource: "official-cache", expectedTeamId: "EXAMPLE001", signingProfile,
  });
  const metadata = { [CUA_DRIVER_PACKAGE_AUTHORITY_METADATA_KEY]: hostAuthority };
  const ordinaryMetadata = { [CUA_DRIVER_PACKAGE_AUTHORITY_METADATA_KEY]: createExternalOnlyCuaDriverPackageAuthority() };
  assert.deepEqual(await verifyCandidateCuaDriverAuthority(ordinaryMetadata, resources, "darwin", false), {
    cuaDriverProviderSource: "external-only",
  });
  assert.deepEqual(await verifyCandidateCuaDriverAuthority(metadata, resources, "darwin", true, "production_signed"), {
    cuaDriverProviderSource: "official-cache", cuaDriverProviderSigningTier: "production_signed",
  });
  await assert.rejects(verifyCandidateCuaDriverAuthority(metadata, resources, "darwin", true, "unsigned_dev"), /signing tier/u);
  await assert.rejects(verifyCandidateCuaDriverAuthority(metadata, resources, "darwin", false), /requested build/u);
  await assert.rejects(verifyCandidateCuaDriverAuthority(metadata, resources, "win32", true), /requested build/u);
  await assert.rejects(verifyCandidateCuaDriverAuthority(ordinaryMetadata, resources, "darwin", true), /requested build/u);
  await writeFile(capabilitiesPath, "{}");
  await assert.rejects(verifyCandidateCuaDriverAuthority(metadata, resources, "darwin", true), /does not match app.asar/u);

  const winResources = join(resources, "win");
  const winSigner = { subject: "CN=Test Publisher", certificateSha256: "a".repeat(64) };
  const { hostAuthority: winAuthority, runtimeTrustPolicyPath } = await writeCuaDriverPackageAuthorityFiles({
    outputRoot: join(winResources, "providers", "cua-driver"), platform: "win32-x64",
    providerSource: "official-cache", signingProfile, providerSigner: winSigner, catalogSigner: winSigner,
  });
  const winMetadata = { [CUA_DRIVER_PACKAGE_AUTHORITY_METADATA_KEY]: winAuthority };
  assert.deepEqual(await verifyCandidateCuaDriverAuthority(winMetadata, winResources, "win32", true, "production_signed"), {
    cuaDriverProviderSource: "official-cache", cuaDriverProviderSigningTier: "production_signed",
  });
  await writeFile(runtimeTrustPolicyPath, "{}");
  await assert.rejects(verifyCandidateCuaDriverAuthority(winMetadata, winResources, "win32", true), /does not match app.asar/u);
});

test("the catalog candidate creates a trust policy on both platforms without publisher certificates", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-catalog-source-candidates-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const [platform, target] of [["darwin", "darwin"], ["win32-x64", "win32"]] as const) {
    const resources = join(root, target);
    const { hostAuthority, runtimeTrustPolicy } = await writeCuaDriverPackageAuthorityFiles({
      outputRoot: join(resources, "providers", "cua-driver"), platform, providerSource: "official-cache",
      signingProfile: { signingTier: "unsigned_dev", distributionChannel: "development" },
    });
    assert.ok(hostAuthority.providerExpected);
    assert.equal(hostAuthority.signingTier, "unsigned_dev");
    if (target === "darwin") {
      assert.ok(runtimeTrustPolicy.platform === "darwin" && "signatureMode" in runtimeTrustPolicy);
      assert.equal(runtimeTrustPolicy.signatureMode, "ad-hoc");
    } else {
      assert.equal(runtimeTrustPolicy.platform, "win32");
      if (runtimeTrustPolicy.platform !== "win32") assert.fail("Windows policy required");
      assert.equal(runtimeTrustPolicy.signingPolicy.signingTier, "unsigned_dev");
    }
    const metadata = { [CUA_DRIVER_PACKAGE_AUTHORITY_METADATA_KEY]: hostAuthority };
    assert.deepEqual(await verifyCandidateCuaDriverAuthority(metadata, resources, target, true, "unsigned_dev"), {
      cuaDriverProviderSource: "official-cache", cuaDriverProviderSigningTier: "unsigned_dev",
    });
  }
});
