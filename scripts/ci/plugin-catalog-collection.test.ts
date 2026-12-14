import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { CUA_DRIVER_PACKAGE_REVISION } from "../../apps/desktop/scripts/cua-driver-package-staging-contract.mjs";
import { readVerifiedReleaseAsset, reviewedReleasePins, verifyRuntimeMembers } from "../plugins/collect-official-releases.mjs";

const cuaRoot = `runtime/providers/cua-driver/${CUA_DRIVER_PACKAGE_REVISION}`;
const committedLock = new URL(`../../apps/desktop/resources/providers/cua-driver/${CUA_DRIVER_PACKAGE_REVISION}/provider-lock.json`, import.meta.url);
const winCatalog = `${cuaRoot}/win32-x64/provider-integrity.cat`;
const mainPe = "payload/ling-cua-driver.exe";
const limits = ["elevated_pixel_input", "uwp_send_input"];
const historicalProvider = {
  revision: "0.8.3-ling.1",
  lockSha256: "3c61056f81b8b453b0c063239c984cf2865a00c8f2540929e67706da1674fe34",
};

test("catalog inputs accept a single reviewed release or a unique sequence ordered by stable version", () => {
  const pin = (tag: string) => ({
    tag,
    sourceSha: "a".repeat(40),
    sha256: { "darwin-arm64": sha256(`darwin ${tag}`), "win32-x64": sha256(`win32 ${tag}`) },
  });
  const old = pin("v0.9.9");
  const next = pin("v0.10.0");
  const newest = pin("v1.0.0");
  const pluginId = "official:cua-driver";
  assert.deepEqual(reviewedReleasePins(old, pluginId), [old]);
  assert.deepEqual(reviewedReleasePins([next, newest, old], pluginId), [old, next, newest]);
  assert.throws(() => reviewedReleasePins([old, old], pluginId), /Duplicate stable release pin/u);
  assert.throws(() => reviewedReleasePins([old, pin("v0.10.0-dev.1")], pluginId), /stable tag/u);
  assert.throws(() => reviewedReleasePins({ ...next, sha256: { "darwin-arm64": sha256("Darwin only") } }, pluginId), /asset digests/u);
});

test("historical Cua Driver pins require the reviewed release, source commit and provider lock", () => {
  const pluginId = "official:cua-driver";
  const previous = {
    tag: "v0.2.3",
    sourceSha: "004638a31d0fcad32c6ebc9706ee180ef3392f74",
    sha256: { "darwin-arm64": sha256("darwin"), "win32-x64": sha256("win32") },
    provider: historicalProvider,
  };
  const rollback = { ...previous, tag: "v0.2.2", sourceSha: "c3fcbcbe52e83f2c91548d5ec952c212c6de3dfa" };
  const current = { tag: "v0.2.4", sourceSha: "a".repeat(40), sha256: previous.sha256 };
  assert.deepEqual(reviewedReleasePins([current, rollback, previous], pluginId), [rollback, previous, current]);
  for (const changed of [
    { ...current, provider: historicalProvider },
    { ...previous, provider: undefined },
    { ...rollback, provider: { ...historicalProvider, revision: CUA_DRIVER_PACKAGE_REVISION } },
    { ...previous, tag: "v0.2.2" },
    { ...previous, sourceSha: "a".repeat(40) },
    { ...previous, provider: { ...historicalProvider, lockSha256: sha256("another lock") } },
    { ...previous, provider: { ...historicalProvider, revision: "0.7.0-ling.1" } },
  ]) {
    assert.throws(() => reviewedReleasePins(changed, pluginId), /does not match the reviewed release/u);
  }
  assert.throws(() => reviewedReleasePins({ ...previous, provider: { revision: historicalProvider.revision } }, pluginId),
    /requires a Cua Driver revision and reviewed lock digest/u);
  assert.throws(() => reviewedReleasePins(previous, "official:chrome-browser"),
    /requires a Cua Driver revision and reviewed lock digest/u);
});

test("collection requires downloaded bytes, GitHub metadata and the review pin to agree", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "ling-plugin-release-asset-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const archiveName = "official-cua-driver.ling-plugin.zip";
  const bytes = Buffer.from("the reviewed release asset");
  const digest = sha256(bytes);
  const asset = { name: archiveName, state: "uploaded", size: bytes.length, digest: `sha256:${digest}` };
  await writeFile(join(root, archiveName), bytes);
  assert.deepEqual(await readVerifiedReleaseAsset(root, [asset], archiveName, 1024, digest), bytes);
  await assert.rejects(readVerifiedReleaseAsset(root, [asset], archiveName, 1024, sha256("another pin")), /GitHub release asset metadata/u);
  await assert.rejects(readVerifiedReleaseAsset(root, [{ ...asset, digest: null }], archiveName, 1024), /GitHub release asset metadata/u);
  bytes[0] ^= 1;
  await writeFile(join(root, archiveName), bytes);
  await assert.rejects(readVerifiedReleaseAsset(root, [asset], archiveName, 1024, digest), /Downloaded release asset digest/u);
});

test("macOS source packages require the pinned lock, source build and honest ad-hoc seal", async () => {
  const { members, seal, lockDigest, sealPath, executablePath } = await providerFixture("darwin");
  await verifyProvider(members, "darwin", lockDigest);
  await assert.rejects(verifyProvider(members, "darwin", sha256("another source lock")), /differs from the reviewed source commit/u);
  await assert.rejects(
    verifyProvider({ ...members, [sealPath]: JSON.stringify({ ...seal, teamId: "NotSigned", productionEligible: true }) }, "darwin", lockDigest),
    /source seal does not match/u,
  );
  const changedBinary = "a different provider binary";
  await assert.rejects(
    verifyProvider({ ...members, [executablePath]: changedBinary,
      [sealPath]: JSON.stringify({ ...seal, executableSha256: sha256(changedBinary) }) }, "darwin", lockDigest),
    /does not describe the locked ad-hoc binary/u,
  );
});

test("Windows collection requires a production integrity catalog and rejects one for unsigned source packages", async () => {
  const { members, seal, lockDigest, sealPath } = await providerFixture("win32");
  await verifyProvider(members, "win32", lockDigest);
  await assert.rejects(verifyProvider({ ...members, [winCatalog]: "unexpected" }, "win32", lockDigest), /Unexpected Cua Driver runtime members/u);
  await assert.rejects(
    verifyProvider({ ...members, [`${cuaRoot}/win32-x64/payload/another.exe`]: "unexpected" }, "win32", lockDigest),
    /Unexpected Cua Driver runtime members/u,
  );
  const productionMembers = {
    ...members,
    [sealPath]: JSON.stringify({
      ...seal,
      signingTier: "production_signed",
      distributionChannel: "production",
      productionEligible: true,
      integrityCatalogRelativePath: "provider-integrity.cat",
    }),
  };
  await assert.rejects(verifyProvider(productionMembers, "win32", lockDigest), /requires an integrity catalog/u);
  await verifyProvider({ ...productionMembers, [winCatalog]: "fixture catalog" }, "win32", lockDigest);
});

test("collection rejects a file missing from the signed checksum index", async () => {
  const { members, lockDigest } = await providerFixture("win32");
  const { zip, index } = archiveFixture({ ...members, "extra.txt": "unindexed" });
  delete index.files["extra.txt"];
  await assert.rejects(verifyRuntimeMembers(zip, index, "official:cua-driver", "win32", {
    revision: CUA_DRIVER_PACKAGE_REVISION,
    lockSha256: lockDigest,
  }), /unexpected member extra\.txt/u);
});

test("a historical archive must contain the exact reviewed lock bytes", async () => {
  const { members, lockDigest } = await providerFixture("darwin");
  const renamed = Object.fromEntries(Object.entries(members).map(([path, value]) => [
    path.replace(CUA_DRIVER_PACKAGE_REVISION, historicalProvider.revision), value,
  ]));
  const { zip, index } = archiveFixture(renamed);
  await assert.rejects(verifyRuntimeMembers(zip, index, "official:cua-driver", "darwin", {
    revision: historicalProvider.revision,
    lockSha256: lockDigest,
  }), /allowed Cua Driver provider and reviewed source lock are required/u);
  await assert.rejects(verifyRuntimeMembers(zip, index, "official:cua-driver", "darwin", historicalProvider),
    /provider lock differs from the reviewed source commit/u);
});

async function verifyProvider(members: Record<string, string>, platform: "darwin" | "win32", lockDigest: string) {
  const { zip, index } = archiveFixture(members);
  await verifyRuntimeMembers(zip, index, "official:cua-driver", platform, {
    revision: CUA_DRIVER_PACKAGE_REVISION,
    lockSha256: lockDigest,
  });
}

function archiveFixture(members: Record<string, string>) {
  const files = Object.fromEntries(Object.entries(members).map(([name, bytes]) => [name, {
    name,
    dir: false,
    async async() { return Buffer.from(bytes); },
  }]));
  const index = {
    algorithm: "sha256",
    files: Object.fromEntries(Object.entries(members).map(([name, bytes]) => [name, sha256(bytes)])),
  };
  return { zip: { files, file: (path: string) => files[path] ?? null }, index };
}

async function providerFixture(platform: "darwin" | "win32") {
  const license = "fixture license";
  const executable = "fixture source build";
  const executableDigest = sha256(executable);
  const lock = JSON.parse(await readFile(committedLock, "utf8"));
  lock.upstream.licenseSha256 = sha256(license);
  const darwin = lock.platforms.darwin;
  darwin.sourceBuild.binarySha256BeforeSigning = executableDigest;
  if (platform === "win32") {
    lock.enabledPlatforms = ["win32-x64"];
    lock.platforms = { win32X64: windowsLock(darwin, executableDigest) };
  }
  const platformLock = platform === "darwin" ? darwin : lock.platforms.win32X64;
  const lockBytes = JSON.stringify(lock);
  const lockDigest = sha256(lockBytes);
  const common = {
    platform,
    componentId: platformLock.componentId,
    lockSha256: lockDigest,
    distributionRevision: lock.distributionRevision,
    providerVersion: lock.upstream.version,
    toolsListCanonicalSha256: platformLock.compatibility.toolsListSha256,
    serverInitializeProtocolVersion: platformLock.compatibility.serverInitializeProtocolVersion,
    healthSchemaVersion: platformLock.compatibility.healthSchemaVersion,
    stateSchemaVersion: platformLock.runtime.stateSchemaVersion,
    signingTier: "unsigned_dev",
    distributionChannel: "development",
    productionEligible: false,
  };
  const cdhash = "a".repeat(40);
  const requirement = `cdhash H"${cdhash}"`;
  const seal = platform === "darwin" ? {
    ...common,
    schemaVersion: 1,
    executableRelativePath: "ling-cua-driver",
    executableSha256: executableDigest,
    architectures: ["arm64"],
    cdhashes: { arm64: cdhash },
    codeIdentifier: "ling-cua-driver-presign",
    teamId: "not set",
    hardenedRuntime: false,
    designatedRequirement: requirement,
    designatedRequirementSha256: sha256(requirement),
    entitlementsCanonicalSha256: sha256("{}"),
  } : {
    ...common,
    schemaVersion: 2,
    limitations: limits,
    integrityCatalogRelativePath: null,
    main: {
      authenticodeStatus: "NotSigned",
      architecture: "x86_64",
      relativePath: mainPe,
      peManifestCanonicalSha256: platformLock.binary.mainManifestCanonicalSha256,
      sha256: executableDigest,
    },
  };
  const executablePath = `${cuaRoot}/${platform === "darwin" ? "darwin/ling-cua-driver" : `win32-x64/${mainPe}`}`;
  const sealPath = `${cuaRoot}/${platform === "darwin" ? "darwin" : "win32-x64/payload"}/provider-seal.json`;
  const members = {
    ".ling-plugin/plugin.json": "{}",
    [`${cuaRoot}/provider-lock.json`]: lockBytes,
    [`${cuaRoot}/LICENSE.md`]: license,
    [`${cuaRoot}/THIRD_PARTY_NOTICES.md`]: "fixture notices",
    [executablePath]: executable,
    [sealPath]: JSON.stringify(seal),
  };
  return { members, seal, lockDigest, sealPath, executablePath };
}

function windowsLock(darwin: Record<string, any>, mainSha256: string) {
  return {
    ...darwin,
    componentId: "cua-driver-win32-x64",
    referenceReleaseArtifact: {
      ...darwin.referenceReleaseArtifact,
      authenticodeStatus: "unsigned-reference",
      binaries: {
        "cua-driver.exe": { sha256: sha256("reference main") },
        "cua-driver-uia.exe": { sha256: sha256("reference UIAccess") },
      },
    },
    sourceBuild: {
      ...darwin.sourceBuild,
      target: "x86_64-pc-windows-msvc",
      windowsSdkVersion: "fixture SDK",
      msvcToolsetVersion: "fixture MSVC",
      binariesSha256BeforeSigning: { main: mainSha256, uiaAuditArtifact: sha256("fixture UIAccess") },
    },
    binary: {
      ...darwin.binary,
      architecture: "x86_64",
      mainRelativePath: mainPe,
      providerSealRelativePath: "payload/provider-seal.json",
      mainManifestCanonicalSha256: sha256("fixture PE manifest"),
      integrityCatalogRelativePathBySigningTier: {
        unsigned_dev: null,
        test_signed_internal: "provider-integrity.cat",
        production_signed: "provider-integrity.cat",
      },
      packagedFilesBySigningTier: { unsigned_dev: [mainPe, "payload/provider-seal.json"] },
      uiaAuditArtifact: {
        packaged: false,
        relativeBuildOutput: "cua-driver-uia.exe",
        requestedExecutionLevel: "asInvoker",
        uiAccess: true,
        manifestCanonicalSha256: sha256("fixture UIAccess manifest"),
      },
    },
    runtime: {
      ...darwin.runtime,
      limitations: limits,
      requiredSession: "interactive-user",
      rejectSessionZero: true,
      managedReadinessMethod: "ling/managed_readiness",
      managedReadinessChangedNotification: "ling/managed_readiness_changed",
      childInstanceNonceEnvironmentVariable: "CUA_DRIVER_CHILD_INSTANCE_NONCE",
      leaseGenerationEnvironmentVariable: "CUA_DRIVER_LEASE_GENERATION",
      killOnJobCloseRequired: true,
      defaultIntegrityCoverage: "standard",
    },
  };
}

function sha256(bytes: string | Uint8Array) {
  return createHash("sha256").update(bytes).digest("hex");
}
