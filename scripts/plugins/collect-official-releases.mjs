import { execFileSync } from "node:child_process";
import { createHash, sign } from "node:crypto";
import { lstat, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { cuaDriverArtifactLayoutFor, cuaDriverArtifactPlatformForRuntime } from "../../apps/desktop/shared/cua-driver-artifact-layout.mjs";
import {
  CUA_DRIVER_LEGACY_CATALOG_LOCK_SHA256,
  cuaDriverCatalogProviderVersion,
  validateCuaDriverCatalogSourceSeal,
} from "../../apps/desktop/shared/cua-driver-catalog-source-seal.mjs";
import { validateCuaDriverProviderLockContract } from "../../apps/desktop/shared/cua-driver-provider-lock-contract.mjs";
import { CUA_DRIVER_PACKAGE_REVISION } from "../../apps/desktop/scripts/cua-driver-package-staging-contract.mjs";
import { verifyOfficialReleaseSidecar } from "./official-release-sidecar.mjs";
import { requireOfficialSigningKey } from "./official-signing-key.mjs";

const repositories = new Map([
  ["official:chrome-browser", "ling-stack-org/ling-plugin-chrome-browser"],
  ["official:office-documents", "ling-stack-org/ling-plugin-office-documents"],
  ["official:cua-driver", "ling-stack-org/ling-plugin-cua-driver"],
]);
const targets = [["darwin", "arm64"], ["win32", "x64"]];
const manifestPath = ".ling-plugin/plugin.json";
const checksumsPath = ".ling-plugin/checksums.json";
const provenancePath = ".ling-plugin/provenance.json";
const compareStableTags = new Intl.Collator("en", { numeric: true }).compare;
const historicalCuaProviderRevision = "0.8.3-ling.1";
const historicalCuaReleaseSources = new Map([
  ["v0.2.2", "c3fcbcbe52e83f2c91548d5ec952c212c6de3dfa"],
  ["v0.2.3", "004638a31d0fcad32c6ebc9706ee180ef3392f74"],
]);

/** @typedef {{ revision: string, lockSha256: string }} ReviewedCuaProvider */
/** @typedef {{ tag: string, sourceSha: string, sha256: Record<string, string>, provider?: ReviewedCuaProvider }} ReleasePin */

if (import.meta.main) await collectOfficialReleases();

async function collectOfficialReleases() {
  const { validateLingPluginCatalog, validateLingPluginPackageManifest } =
    await import("../../packages/plugin-sdk/dist/index.js");
  const { OFFICIAL_PLUGIN_ARTIFACT_PUBLIC_KEY, OFFICIAL_PLUGIN_RUNTIME_SIGNATURE_CONTEXT } =
    await import("../../packages/core/dist/official-plugin-runtime.js");
  const { default: JSZip } = await import("../../packages/daemon/node_modules/jszip/lib/index.js");

  const sources = JSON.parse(process.env.LING_PLUGIN_RELEASE_SOURCES || "null");
  if (sources === null || typeof sources !== "object" || Array.isArray(sources)
    || Object.keys(sources).length !== repositories.size
    || [...repositories.keys()].some((id) => !Object.hasOwn(sources, id))) {
    throw new Error("Release sources must identify each of the three official plugins.");
  }
  const key = requireOfficialSigningKey(process.env.LING_PLUGIN_ARTIFACT_PRIVATE_KEY,
    OFFICIAL_PLUGIN_ARTIFACT_PUBLIC_KEY, "LING_PLUGIN_ARTIFACT_PRIVATE_KEY");
  const signature = (bytes) => `ed25519:${sign(null, bytes, key).toString("base64")}`;

  const root = await mkdtemp(join(tmpdir(), "ling-plugin-releases-"));
  try {
    const plugins = [];
    for (const [pluginId, repository] of repositories) {
      const pins = reviewedReleasePins(sources[pluginId], pluginId);
      const artifacts = [];
      const cuaTiers = new Set();
      let metadata;
      for (const pin of pins) {
        const release = await collectPluginRelease({
          root, pluginId, repository, pin, JSZip, validateLingPluginPackageManifest, signature,
          runtimeSignatureContext: OFFICIAL_PLUGIN_RUNTIME_SIGNATURE_CONTEXT,
        });
        metadata = release.metadata;
        artifacts.push(...release.artifacts);
        for (const tier of release.cuaTiers) cuaTiers.add(tier);
      }
      if (cuaTiers.size > 1) throw new Error("Cua Driver catalog entries must use a single provider signing tier.");
      plugins.push({
        pluginId,
        displayName: metadata.displayName,
        description: metadata.description,
        homepageUrl: `https://github.com/${repository}`,
        trustSummary: metadata.trustSummary,
        latestStableVersion: metadata.version,
        manifest: {
          contributions: metadata.contributions,
          requiredSecrets: metadata.requiredSecrets,
          defaultApprovals: metadata.defaultApprovals,
          healthChecks: metadata.healthChecks,
        },
        artifacts,
      });
    }
    const catalog = {
      schemaVersion: 1,
      source: {
        repository: "ling-stack-org/ling-stack",
        releaseTag: "official-plugin-catalog",
        sourceSha: process.env.GITHUB_SHA,
      },
      generatedAt: new Date().toISOString(),
      plugins,
    };
    validateLingPluginCatalog(catalog);
    await writeFile(resolve(process.argv[2] ?? "plugins/catalog.json"), JSON.stringify(catalog, null, 2) + "\n");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

/**
 * @param {unknown} input
 * @param {string} pluginId
 * @returns {ReadonlyArray<ReleasePin>}
 */
export function reviewedReleasePins(input, pluginId) {
  const pins = Array.isArray(input) ? input : [input];
  if (pins.length === 0 || pins.some((pin) => !pin || typeof pin.tag !== "string"
    || !/^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/u.test(pin.tag)
    || pin.tag.slice(1).split(".").some((field) => !Number.isSafeInteger(Number(field)))
    || typeof pin.sourceSha !== "string" || !/^[a-f0-9]{40}$/u.test(pin.sourceSha)
    || targets.some(([platform, arch]) => {
      const digest = pin.sha256?.[`${platform}-${arch}`];
      return typeof digest !== "string" || !/^[a-f0-9]{64}$/u.test(digest);
    }))) {
    throw new Error(`A stable tag, exact source commit and reviewed asset digests are required for ${pluginId}.`);
  }
  if (new Set(pins.map((pin) => pin.tag)).size !== pins.length) {
    throw new Error(`Duplicate stable release pin for ${pluginId}.`);
  }
  for (const pin of pins) {
    if (pin.provider !== undefined && (pluginId !== "official:cua-driver" || !pin.provider
      || typeof pin.provider.revision !== "string" || typeof pin.provider.lockSha256 !== "string"
      || !/^[a-f0-9]{64}$/u.test(pin.provider.lockSha256))) {
      throw new Error("A provider pin requires a Cua Driver revision and reviewed lock digest.");
    }
    if (pluginId !== "official:cua-driver") continue;
    const matchesProvider = cuaDriverCatalogProviderVersion(pin.tag.slice(1)) === "0.8.3"
      ? pin.provider?.revision === historicalCuaProviderRevision
        && pin.provider.lockSha256 === CUA_DRIVER_LEGACY_CATALOG_LOCK_SHA256
        && pin.sourceSha === historicalCuaReleaseSources.get(pin.tag)
      : pin.provider === undefined || pin.provider.revision === CUA_DRIVER_PACKAGE_REVISION;
    if (!matchesProvider) {
      throw new Error(`The Cua Driver provider pin does not match the reviewed release ${pin.tag}.`);
    }
  }
  return [...pins].sort((left, right) => compareStableTags(left.tag, right.tag));
}

async function collectPluginRelease({ root, pluginId, repository, pin, JSZip, validateLingPluginPackageManifest, signature, runtimeSignatureContext }) {
  const published = github(["api", `repos/${repository}/releases/tags/${pin.tag}`]);
  const commit = github(["api", `repos/${repository}/commits/${pin.tag}`, "--jq", "{sha}"]);
  if (published.tag_name !== pin.tag || published.draft !== false || published.prerelease !== false || commit.sha !== pin.sourceSha) {
    throw new Error(`Release ${repository}@${pin.tag} does not match the reviewed source.`);
  }
  const sourceProvider = pluginId === "official:cua-driver" ? readReviewedCuaProvider(repository, pin) : undefined;
  const slug = pluginId.replace(":", "-");
  const version = pin.tag.slice(1);
  const artifacts = [];
  const cuaTiers = new Set();
  let metadata;
  for (const [platform, arch] of targets) {
    const name = `${slug}-${version}-${platform}-${arch}.ling-plugin.zip`;
    const path = join(root, name);
    github(["release", "download", pin.tag, "--repo", repository,
      "--pattern", name, "--pattern", `${name}.json`, "--dir", root], false);
    const digest = pin.sha256[`${platform}-${arch}`];
    const bytes = await readVerifiedReleaseAsset(root, published.assets, name, 1024 ** 3, digest);
    await readVerifiedReleaseAsset(root, published.assets, `${name}.json`, 64 * 1024);
    const archive = await JSZip.loadAsync(bytes, { checkCRC32: true });
    const checksums = await readMember(archive, checksumsPath);
    const manifest = JSON.parse((await readMember(archive, manifestPath)).toString("utf8"));
    const provenance = JSON.parse((await readMember(archive, provenancePath)).toString("utf8"));
    validateLingPluginPackageManifest(manifest);
    const artifactId = `${pluginId}-${version}-${platform}-${arch}`;
    if (manifest.id !== pluginId || manifest.version !== version || manifest.artifactId !== artifactId
      || manifest.sourceKind !== "official-remote" || manifest.platform !== platform || manifest.arch !== arch
      || provenance.schemaVersion !== 1 || provenance.artifactId !== artifactId || provenance.sourceSha !== pin.sourceSha) {
      throw new Error(`Manifest or source identity does not match ${name}.`);
    }
    const releaseArtifact = {
      artifactId, pluginId, version, platform, arch,
      url: `https://github.com/${repository}/releases/download/${pin.tag}/${name}`,
      sizeBytes: bytes.length,
      sha256: digest,
      minLingVersion: manifest.minLingVersion,
      maxLingVersion: manifest.maxLingVersion,
      rollbackAllowed: manifest.rollbackAllowed,
    };
    await verifyOfficialReleaseSidecar(`${path}.json`, releaseArtifact);
    const tier = await verifyRuntimeMembers(archive, JSON.parse(checksums.toString("utf8")), pluginId, platform, sourceProvider);
    if (tier) cuaTiers.add(tier);
    artifacts.push({
      ...releaseArtifact,
      channel: "stable",
      signature: signature(bytes),
      runtimeChecksumSignature: signature(Buffer.concat([Buffer.from(runtimeSignatureContext), checksums])),
    });
    metadata ??= manifest;
  }
  return { artifacts, metadata, cuaTiers };
}

async function readMember(zip, path) {
  const entry = zip.file(path);
  if (!entry) throw new Error(`Missing plugin file ${path}.`);
  return entry.async("nodebuffer");
}

/**
 * @param {string} directory
 * @param {readonly { name: string, state: string, size: number, digest: string | null }[]} assets
 * @param {string} name
 * @param {number} maxBytes
 * @param {string} [reviewedDigest]
 */
export async function readVerifiedReleaseAsset(directory, assets, name, maxBytes, reviewedDigest) {
  const matches = assets.filter((asset) => asset.name === name);
  const [published] = matches;
  if (matches.length !== 1 || published.state !== "uploaded"
    || !Number.isSafeInteger(published.size) || published.size < 1 || published.size > maxBytes
    || typeof published.digest !== "string" || !/^sha256:[a-f0-9]{64}$/u.test(published.digest)
    || (reviewedDigest !== undefined && published.digest !== `sha256:${reviewedDigest}`)) {
    throw new Error(`GitHub release asset metadata does not match ${name}.`);
  }
  const path = join(directory, name);
  const info = await lstat(path);
  if (!info.isFile() || info.size !== published.size) throw new Error(`Unexpected release asset size or type for ${name}.`);
  const bytes = await readFile(path);
  if (bytes.length !== published.size || published.digest !== `sha256:${sha256(bytes)}`) {
    throw new Error(`Downloaded release asset digest does not match ${name}.`);
  }
  return bytes;
}

/** @param {string} repository @param {ReleasePin} pin @returns {ReviewedCuaProvider} */
function readReviewedCuaProvider(repository, pin) {
  const revision = pin.provider?.revision ?? CUA_DRIVER_PACKAGE_REVISION;
  const path = `provider/${revision}/provider-lock.json`;
  const file = github(["api", `repos/${repository}/contents/${path}?ref=${pin.sourceSha}`]);
  if (file.type !== "file" || file.path !== path || file.encoding !== "base64"
    || typeof file.content !== "string" || !Number.isSafeInteger(file.size)
    || file.size < 1 || file.size > 256 * 1024) {
    throw new Error("The reviewed Cua Driver source commit must contain a regular provider lock.");
  }
  const bytes = Buffer.from(file.content, "base64");
  if (bytes.length !== file.size) throw new Error("The reviewed Cua Driver provider lock size does not match.");
  const lockSha256 = sha256(bytes);
  if (pin.provider && lockSha256 !== pin.provider.lockSha256) {
    throw new Error("The Cua Driver lock at the reviewed source commit differs from the release pin.");
  }
  return { revision, lockSha256 };
}

/**
 * @param {{ file: (path: string) => { async: (type: "nodebuffer") => Promise<Buffer> } | null,
 *   files: Readonly<Record<string, {
 *     name: string, dir: boolean, unsafeOriginalName?: string, unixPermissions?: string | number | null,
 *   }>> }} zip
 * @param {{ algorithm: string, files: Readonly<Record<string, string>> }} index
 * @param {string} pluginId
 * @param {"darwin" | "win32"} platform
 * @param {ReviewedCuaProvider} [sourceProvider]
 */
export async function verifyRuntimeMembers(zip, index, pluginId, platform, sourceProvider) {
  if (index?.algorithm !== "sha256" || !index.files || typeof index.files !== "object"
    || Array.isArray(index.files) || !Object.hasOwn(index.files, manifestPath)) {
    throw new Error("Plugin checksums do not cover the manifest.");
  }
  const names = Object.keys(index.files);
  const isWindows = platform === "win32";
  const historicalCuaLock = sourceProvider?.revision === historicalCuaProviderRevision
    && sourceProvider.lockSha256 === CUA_DRIVER_LEGACY_CATALOG_LOCK_SHA256;
  if (pluginId === "official:cua-driver"
    && sourceProvider?.revision !== CUA_DRIVER_PACKAGE_REVISION && !historicalCuaLock) {
    throw new Error("An allowed Cua Driver provider and reviewed source lock are required.");
  }
  const cuaRoot = `runtime/providers/cua-driver/${sourceProvider?.revision ?? CUA_DRIVER_PACKAGE_REVISION}`;
  const cuaLayout = cuaDriverArtifactLayoutFor(cuaDriverArtifactPlatformForRuntime(platform));
  const required = pluginId === "official:chrome-browser"
    ? ["runtime/ling-for-chrome.zip", `runtime/ling-browser-host${isWindows ? ".exe" : ""}`]
    : pluginId === "official:office-documents"
      ? isWindows ? ["runtime/office-driver/win32-x64/ling-office-driver.exe"] : [
        "runtime/office-driver/darwin-arm64/OfficeDriver.app/Contents/MacOS/ling-office-driver",
        "runtime/office-driver/darwin-arm64/OfficeDriver.app/Contents/Info.plist",
        "runtime/office-driver/darwin-arm64/OfficeDriver.app/Contents/_CodeSignature/CodeResources",
      ]
      : [
          `${cuaRoot}/provider-lock.json`, `${cuaRoot}/LICENSE.md`, `${cuaRoot}/THIRD_PARTY_NOTICES.md`,
          `${cuaRoot}/${cuaLayout.packagedExecutableRelativePath}`, `${cuaRoot}/${cuaLayout.providerSealRelativePath}`,
        ];
  if (required.length === 0 || required.some((path) => !Object.hasOwn(index.files, path))) {
    throw new Error(`Plugin runtime is incomplete for ${pluginId} on ${platform}.`);
  }
  for (const path of names) {
    if (!path.split("/").every((part) => /^[A-Za-z0-9_. -]+$/u.test(part) && part !== "." && part !== "..")
      || sha256(await readMember(zip, path)) !== index.files[path]) {
      throw new Error(`Plugin checksum mismatch for ${path}.`);
    }
  }
  for (const entry of Object.values(zip.files)) {
    if (entry.dir) continue;
    const type = typeof entry.unixPermissions === "number" ? (entry.unixPermissions & 0o170000) : 0;
    if ((entry.unsafeOriginalName ?? entry.name) !== entry.name || (type !== 0 && type !== 0o100000)
      || (!Object.hasOwn(index.files, entry.name) && entry.name !== checksumsPath && entry.name !== provenancePath)) {
      throw new Error(`Plugin archive contains an unexpected member ${entry.name}.`);
    }
  }
  if (pluginId === "official:cua-driver") {
    const lockPath = `${cuaRoot}/provider-lock.json`;
    const lockDigest = index.files[lockPath];
    if (sourceProvider?.lockSha256 !== lockDigest) {
      throw new Error("Cua Driver provider lock differs from the reviewed source commit.");
    }
    const lockDocument = JSON.parse((await readMember(zip, lockPath)).toString("utf8"));
    // Historical collection accepts only the exact lock reviewed under the 0.8.3 contract.
    const lock = historicalCuaLock ? lockDocument : validateCuaDriverProviderLockContract(lockDocument, {
      platform, architecture: cuaLayout.architecture, requireReleaseEvidence: true,
    });
    const seal = JSON.parse((await readMember(zip, `${cuaRoot}/${cuaLayout.providerSealRelativePath}`)).toString("utf8"));
    const executableDigest = index.files[`${cuaRoot}/${cuaLayout.packagedExecutableRelativePath}`];
    if (lock.upstream.licenseSha256 !== index.files[`${cuaRoot}/LICENSE.md`]) {
      throw new Error("Cua Driver license differs from the reviewed source lock.");
    }
    const catalogPath = `${cuaRoot}/win32-x64/provider-integrity.cat`;
    const catalogSourceBuild = seal?.signingTier === "unsigned_dev";
    if (isWindows && !catalogSourceBuild && !Object.hasOwn(index.files, catalogPath)) {
      throw new Error("The production Windows provider requires an integrity catalog.");
    }
    const runtimeFiles = new Set(isWindows && !catalogSourceBuild ? [...required, catalogPath] : required);
    if (names.some((path) => path.toLowerCase().startsWith("runtime/") && !runtimeFiles.has(path))
      || Object.values(zip.files).some((entry) => entry.dir && entry.name.toLowerCase().startsWith("runtime/")
        && ![...runtimeFiles].some((path) => path.startsWith(entry.name)))) {
      throw new Error(`Unexpected Cua Driver runtime members for ${platform}.`);
    }
    if (catalogSourceBuild) {
      validateCuaDriverCatalogSourceSeal({ platform, lock, lockDigest, executableDigest, seal });
    } else if (seal?.platform !== platform || seal.signingTier !== "production_signed"
      || seal.distributionChannel !== "production" || seal.productionEligible !== true || seal.lockSha256 !== lockDigest
      || (isWindows ? seal.main?.sha256 : seal.executableSha256) !== executableDigest) {
      throw new Error(`Cua Driver production lock, seal and runtime tree do not agree for ${platform}.`);
    }
    return seal.signingTier;
  }
}

function github(args, json = true) {
  const output = execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  return json ? JSON.parse(output) : undefined;
}

function sha256(bytes) { return createHash("sha256").update(bytes).digest("hex"); }
