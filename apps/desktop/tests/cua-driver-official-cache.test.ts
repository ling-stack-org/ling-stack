import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import test from "node:test";
import { DarwinCuaDriverIdentityVerifier } from "../dist/main/cua-driver/adapters/darwin-identity.js";
import { readCuaDriverProviderLock } from "../dist/main/cua-driver/artifact-lock.js";
import { resolveDesktopCuaDriverPackagedStartupAuthority } from "../dist/main/cua-driver/packaged-startup.js";
import { verifyCuaDriverProviderArtifacts } from "../dist/main/cua-driver/provider-seal.js";
import { resolveCuaDriverResourcePaths } from "../dist/main/cua-driver/resource-path.js";

const input = {
  packaged: true,
  platform: "darwin",
  appPath: "/app",
  resourcesPath: "/resources",
  lingVersion: "0.6.1",
} as const;
const authority = {
  schemaVersion: 1,
  componentId: "cua-driver",
  distributionRevision: "0.8.3-ling.1",
  providerExpected: true,
  providerSource: "official-cache",
  platform: "darwin",
  signingTier: "production_signed",
  distributionChannel: "production",
  capabilitiesSha256: "a".repeat(64),
  runtimeTrustPolicySha256: "b".repeat(64),
} as const;
const policy = {
  schemaVersion: 1,
  componentId: "cua-driver",
  distributionRevision: "0.8.3-ling.1",
  platform: "darwin",
  expectedTeamId: "ABCDEFGHIJ",
} as const;
const dependencies = {
  async loadAuthority() { return authority; },
  async loadCapabilities() {
    return { schemaVersion: 1, resourcesValidated: true, darwin: true, win32: false } as const;
  },
  async loadPolicy({ resourcesPath }: { resourcesPath: string }) {
    assert.equal(resourcesPath, input.resourcesPath);
    return policy;
  },
};

test("official cache selection keeps the Desktop policy and never falls back to an external command", async () => {
  const missing = await resolveDesktopCuaDriverPackagedStartupAuthority(input, {
    ...dependencies,
    async readOfficialRuntime() { return undefined; },
  });
  assert.equal(missing.runtimeEligible, false);
  assert.equal(missing.failure, undefined);
  assert.equal(missing.featureFlags.bundledEmbedded.darwin, true);

  const cachedRoot = join("/cache", "verified-package");
  const selected = await resolveDesktopCuaDriverPackagedStartupAuthority(input, {
    ...dependencies,
    async readOfficialRuntime(request) {
      assert.equal(request.lingVersion, input.lingVersion);
      assert.equal(request.executable, "runtime/providers/cua-driver/0.8.3-ling.1/darwin/ling-cua-driver");
      return {
        root: cachedRoot, executablePath: join(cachedRoot, request.executable), version: "0.2.0",
        runtimeChecksums: { [request.executable]: "c".repeat(64) },
      };
    },
  });
  assert.equal(selected.runtimeEligible, true);
  assert.equal(selected.policy, policy);
  assert.equal(selected.providerResourcesPath, join(cachedRoot, "runtime"));
  assert.equal(Object.values(selected.runtimeChecksums ?? {})[0], "c".repeat(64));
});

test("catalog source providers require both the verified runtime inventory and the observed ad-hoc identity", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "ling-cua-catalog-source-test-"));
  t.after(() => rm(root, { force: true, recursive: true }));
  const platform = "darwin" as const;
  const architecture = "arm64" as const;
  const paths = resolveCuaDriverResourcePaths({ resourcesPath: root, platform, architecture });
  const lockDocument = JSON.parse(await readFile(new URL(
    "../resources/providers/cua-driver/0.8.3-ling.1/provider-lock.json", import.meta.url,
  ), "utf8"));
  const executable = "fixture";
  const license = "fixture license";
  lockDocument.platforms.darwin.sourceBuild.binarySha256BeforeSigning = sha256(executable);
  lockDocument.upstream.licenseSha256 = sha256(license);
  const lockBytes = JSON.stringify(lockDocument);
  const cdhash = "c".repeat(40);
  const requirement = `cdhash H"${cdhash}"`;
  const seal = {
    schemaVersion: 1, componentId: "cua-driver-darwin", platform,
    signingTier: "unsigned_dev", distributionChannel: "development", productionEligible: false,
    lockSha256: sha256(lockBytes), providerVersion: "0.8.3", distributionRevision: "ling.1",
    executableRelativePath: "ling-cua-driver", executableSha256: sha256(executable),
    architectures: ["arm64"], cdhashes: { arm64: cdhash }, codeIdentifier: "ling-cua-driver-presign",
    teamId: "not set", designatedRequirement: requirement, designatedRequirementSha256: sha256(requirement),
    hardenedRuntime: false, entitlementsCanonicalSha256: sha256("{}"),
    serverInitializeProtocolVersion: "2025-06-18", healthSchemaVersion: "1", stateSchemaVersion: 1,
    toolsListCanonicalSha256: lockDocument.platforms.darwin.compatibility.toolsListSha256,
  };
  const files = new Map([
    [paths.lockPath, lockBytes], [paths.licensePath, license], [paths.noticesPath, "notices"],
    [paths.executablePath, executable], [paths.sealPath, JSON.stringify(seal)],
  ]);
  await mkdir(dirname(paths.executablePath), { recursive: true });
  for (const [path, bytes] of files) await writeFile(path, bytes);
  const lock = await readCuaDriverProviderLock(paths.lockPath, { platform, architecture });
  const runtimeChecksums = Object.fromEntries([...files].map(([path, bytes]) => [
    `runtime/${relative(root, path).split(sep).join("/")}`, sha256(bytes),
  ]));
  let hasEntitlements = false;
  const platformIdentityVerifier = new DarwinCuaDriverIdentityVerifier({
    signatureMode: "ad-hoc",
    runner: { async run({ executable, args }) {
      if (executable.endsWith("/lipo")) return { stdout: "arm64", stderr: "" };
      if (executable.endsWith("/otool")) return { stdout: "Load command 1\n cmd LC_BUILD_VERSION\n minos 13.0\n", stderr: "" };
      if (args.includes("--requirements")) return { stdout: "", stderr: `# designated => ${requirement}` };
      if (args.includes("--entitlements")) {
        return { stdout: hasEntitlements ? "<?xml version=\"1.0\"?><plist/>" : "", stderr: `Executable=${paths.executablePath}` };
      }
      if (args.includes("--verify")) return { stdout: "", stderr: "" };
      return { stdout: "", stderr: `Identifier=ling-cua-driver-presign\nTeamIdentifier=not set\nCDHash=${cdhash}\nCodeDirectory flags=0x2(adhoc)\nSignature=adhoc` };
    } },
  });
  const input = { platform, architecture, paths, lock, runtimeChecksums, platformIdentityVerifier };
  await assert.rejects(verifyCuaDriverProviderArtifacts(input), /provider_seal_darwin_signing_mismatch/u);
  await assert.rejects(verifyCuaDriverProviderArtifacts({
    ...input, runtimeChecksums: undefined, catalogSourceBuild: true,
  }), /catalog_source_build_authority_missing/u);
  await verifyCuaDriverProviderArtifacts({ ...input, catalogSourceBuild: true });

  hasEntitlements = true;
  await assert.rejects(verifyCuaDriverProviderArtifacts({ ...input, catalogSourceBuild: true }), /platform_identity_invalid/u);
  hasEntitlements = false;
  await writeFile(paths.noticesPath, "changed notices");
  await assert.rejects(verifyCuaDriverProviderArtifacts({
    ...input, catalogSourceBuild: true,
  }), /catalog_runtime_checksum_mismatch/u);
});

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

test("an invalid Desktop policy prevents selecting a downloaded provider", async () => {
  const failure = new Error("policy digest changed");
  const startup = await resolveDesktopCuaDriverPackagedStartupAuthority(input, {
    ...dependencies,
    async loadPolicy() { throw failure; },
    async readOfficialRuntime() { assert.fail("Provider cache was consulted before validating policy"); },
  });
  assert.equal(startup.failure, failure);
  assert.equal(startup.runtimeEligible, false);
  assert.equal(startup.featureFlags.bundledEmbedded.darwin, true);
});
