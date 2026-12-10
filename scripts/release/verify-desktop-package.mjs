import { execFileSync, spawnSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { fileRecord, readCandidate, targetAssets } from "./desktop-release.mjs";
import { extractCuaDriverFinalArtifact } from "../../apps/desktop/scripts/cua-driver-signing/final-artifact-extractor.mjs";
import { extractedApplicationPath, inventoryApplicationTree } from "./desktop-payload.mjs";
import { smokeWindowsInstaller } from "./windows-installer-smoke.mjs";
import { createVerifiedDistributionArchive, inventoryDistribution } from "./distribution-archive.mjs";
import { verifyNsisPlugins } from "./verify-nsis-plugins.mjs";
import { prepareNsisExtractor } from "./nsis-extractor.mjs";
import { CUA_DRIVER_PACKAGE_AUTHORITY_METADATA_KEY, validateCuaDriverPackageAuthority } from "../../apps/desktop/shared/cua-driver-package-authority-contract.mjs";
import { CUA_DRIVER_PACKAGED_CAPABILITIES_FILENAME, CUA_DRIVER_RUNTIME_TRUST_POLICY_FILENAME } from "../../apps/desktop/scripts/cua-driver-package-runtime-policy.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const desktopRoot = join(root, "apps/desktop");
const requireDesktop = createRequire(join(desktopRoot, "package.json"));
const asar = requireDesktop("@electron/asar");

export function assertNativeBinary(bytes, target, label) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 512) throw new Error(`Truncated native file: ${label}`);
  if (target === "macos-arm64") {
    if (bytes.readUInt32LE(0) !== 0xfeedfacf || bytes.readUInt32LE(4) !== 0x0100000c) throw new Error(`Expected arm64 Mach-O: ${label}`);
  } else if (target === "windows-x64") {
    const pe = bytes.readUInt32LE(0x3c);
    if (bytes.toString("ascii", 0, 2) !== "MZ" || pe > bytes.length - 6
      || bytes.readUInt32LE(pe) !== 0x00004550 || bytes.readUInt16LE(pe + 4) !== 0x8664) throw new Error(`Expected x64 PE: ${label}`);
  } else throw new Error("Unsupported native target");
}

function describePayloadDifference(actual, expected, limit = 20) {
  const actualByName = new Map(actual.map(entry => [entry.name, entry]));
  const expectedByName = new Map(expected.map(entry => [entry.name, entry]));
  const missing = expected.filter(entry => !actualByName.has(entry.name)).map(entry => entry.name).slice(0, limit);
  const extra = actual.filter(entry => !expectedByName.has(entry.name)).map(entry => entry.name).slice(0, limit);
  const changed = expected.filter(entry => {
    const observed = actualByName.get(entry.name);
    return observed && !isDeepStrictEqual(observed, entry);
  }).map(entry => ({
    name: entry.name,
    expected: expectedByName.get(entry.name),
    actual: actualByName.get(entry.name),
  })).slice(0, limit);
  return { expectedCount: expected.length, actualCount: actual.length, missing, extra, changed };
}

export async function verifyCandidateCuaDriverAuthority(metadata, resources, platform, catalogManaged, expectedSigningTier) {
  const authority = validateCuaDriverPackageAuthority(metadata[CUA_DRIVER_PACKAGE_AUTHORITY_METADATA_KEY]);
  if (!catalogManaged && !authority.providerExpected) return { cuaDriverProviderSource: "external-only" };
  if (!catalogManaged || authority.providerSource !== "official-cache" || authority.platform !== platform) {
    throw new Error("Packaged Cua Driver authority does not match the requested build");
  }
  if (expectedSigningTier && authority.signingTier !== expectedSigningTier) {
    throw new Error("Packaged Cua Driver signing tier does not match the requested build");
  }
  const policyRoot = join(resources, "providers", "cua-driver");
  const [capabilities, policy] = await Promise.all([
    fileRecord(join(policyRoot, CUA_DRIVER_PACKAGED_CAPABILITIES_FILENAME)),
    fileRecord(join(policyRoot, CUA_DRIVER_RUNTIME_TRUST_POLICY_FILENAME)),
  ]);
  if (capabilities.sha256 !== authority.capabilitiesSha256 || policy.sha256 !== authority.runtimeTrustPolicySha256) {
    throw new Error("Packaged Cua Driver catalog policy does not match app.asar");
  }
  return { cuaDriverProviderSource: authority.providerSource, cuaDriverProviderSigningTier: authority.signingTier };
}

async function inspectApplication(app, candidate, target, expectedDistribution) {
  const mac = target === "macos-arm64";
  const resources = mac ? join(app, "Contents/Resources") : join(app, "resources");
  const exe = mac ? join(app, "Contents/MacOS/Ling Stack") : join(app, "Ling Stack.exe");
  const archive = join(resources, "app.asar");
  const metadata = JSON.parse(asar.extractFile(archive, "package.json").toString("utf8"));
  if (metadata.version !== candidate.version) throw new Error("Packaged version is unexpected");
  if (Object.hasOwn(metadata, "lingPackagedGstack")) throw new Error("Unexpected Desktop gstack package identity");
  const distribution = await inventoryDistribution(join(resources, "distribution"));
  if (distribution.length === 0 || !isDeepStrictEqual(distribution, expectedDistribution)) throw new Error("Packaged distribution materials differ from this build");
  const pluginMode = metadata.lingPluginResourceMode ?? "bundled";
  if (pluginMode !== "bundled" && pluginMode !== "on-demand") throw new Error("Unknown Desktop plugin resource mode");
  const expectedPluginMode = process.env.LING_PLUGIN_EXTERNAL_ONLY === "1" ? "on-demand" : "bundled";
  if (pluginMode !== expectedPluginMode) throw new Error("Packaged plugin resource mode does not match the requested build");
  const cuaDriver = await verifyCandidateCuaDriverAuthority(
    metadata, resources, mac ? "darwin" : "win32", process.env.LING_CUA_DRIVER_CATALOG_MANAGED === "1",
    process.env.LING_CUA_SIGNING_TIER || "unsigned_dev",
  );
  execFileSync(process.execPath, [join(desktopRoot, "scripts/distribution/materials.mjs"), "verify", "--platform", mac ? "darwin-arm64" : "win32-x64",
    "--plugin-mode", pluginMode, "--resources", resources], { cwd: root, encoding: "utf8", timeout: 120_000, maxBuffer: 4 * 1024 * 1024 });
  const pluginResources = pluginMode === "bundled"
    ? [
        join(resources, "browser-extension/ling-for-chrome.zip"),
        join(resources, "browser-host", mac ? "ling-browser-host" : "ling-browser-host.exe"),
        mac ? join(resources, "office-driver/darwin-arm64/OfficeDriver.app/Contents/MacOS/ling-office-driver")
          : join(resources, "office-driver/win32-x64/ling-office-driver.exe"),
      ]
    : [];
  const required = [exe, archive, join(resources, "web/index.html"), ...pluginResources,
    join(resources, "image-sanitizer", mac ? "ling-image-sanitizer" : "ling-image-sanitizer.exe"),
    ...(mac ? [join(resources, "office-local/office-local.node"), join(resources, "restricted-command/ling-sandbox-runner")]
      : [join(resources, "engine-supervisor/ling-engine-supervisor.exe")])];
  const files = [];
  for (const path of required) files.push({ ...await fileRecord(path), name: path.slice(app.length + 1).replaceAll("\\", "/") });
  for (const path of required.filter(path => path.endsWith(".exe") || mac && !path.endsWith(".asar") && !path.endsWith(".html") && !path.endsWith(".zip"))) {
    assertNativeBinary(await readFile(path), target, path);
  }
  if (mac) {
    execFileSync("/usr/bin/codesign", ["--verify", "--deep", "--strict", app], { timeout: 60_000, stdio: "pipe" });
    const details = spawnSync("/usr/bin/codesign", ["-d", "--verbose=4", app], { timeout: 30_000, encoding: "utf8" });
    if (details.error || details.status !== 0 || !/^Signature=adhoc$/mu.test(details.stderr)
      || /^Authority=/mu.test(details.stderr)) throw new Error("Expected ad-hoc development signing without publisher identity");
  } else {
    const env = { ...process.env, LING_DESKTOP_VERIFY_FILE: exe };
    const state = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "(Get-AuthenticodeSignature -LiteralPath $env:LING_DESKTOP_VERIFY_FILE).Status.ToString()"],
      { env, timeout: 30_000, encoding: "utf8" }).trim();
    if (state !== "NotSigned") throw new Error("Expected a Windows development executable without publisher signing");
  }
  const payload = await inventoryApplicationTree(app, { allowLinks: mac });
  const prefix = mac ? "Contents/Resources/" : "resources/";
  if (payload.some(entry => entry.name.startsWith(prefix)
    && /^(?:gstack|gstack-browser)(?:\/|$)/u.test(entry.name.slice(prefix.length)))) {
    throw new Error("Unexpected gstack runtime in the default Desktop payload");
  }
  const bundledPluginPath = /^(?:(?:bundled|browser-extension|browser-host|office-driver)(?:\/|$)|providers\/cua-driver\/(?!packaged-provider-capabilities\.json$|runtime-trust-policy\.json$))/u;
  if (pluginMode === "on-demand" && (payload.some(entry => entry.name.startsWith(prefix)
    && bundledPluginPath.test(entry.name.slice(prefix.length)))
    || asar.listPackage(archive).some(name => /(?:^|[/\\])dist[/\\](?:office-driver|daemon[/\\]bundled)(?:[/\\]|$)/u.test(name)))) {
    throw new Error("Unexpected bundled plugin resource in the on-demand Desktop payload");
  }
  return { files, payload, pluginMode, ...cuaDriver, installedPayloadBytes: payload.reduce((sum, file) => sum + (file.sizeBytes ?? 0), 0),
    distributionFileCount: distribution.length };
}

/** Archive verification is intentionally distinct from installed-user acceptance. */
export async function verifyDesktopPackage() {
  const candidate = await readCandidate({ sha: process.env.DESKTOP_SOURCE_SHA, tag: process.env.DESKTOP_RELEASE_TAG });
  const target = process.env.DESKTOP_TARGET, mac = target === "macos-arm64";
  if ((mac ? "darwin:arm64" : "win32:x64") !== `${process.platform}:${process.arch}`) throw new Error("Use the native target host");
  const evidenceRoot = join(root, ".codex-artifacts/desktop-release");
  await mkdir(evidenceRoot, { recursive: true });
  const distribution = await inventoryDistribution(join(desktopRoot, "dist/distribution"));
  const releaseRoot = join(desktopRoot, "release");
  const unpacked = mac ? join(releaseRoot, "mac-arm64/Ling Stack.app") : join(releaseRoot, "win-unpacked");
  const baseline = await inspectApplication(unpacked, candidate, target, distribution);
  const archives = [];
  let installerPlugins;
  for (const name of targetAssets(candidate, target)) {
    const path = join(releaseRoot, name), original = await fileRecord(path);
    const nsisExtractor = mac ? undefined : await prepareNsisExtractor();
    try {
      if (!mac) {
        const state = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
          "(Get-AuthenticodeSignature -LiteralPath $env:LING_DESKTOP_VERIFY_FILE).Status.ToString()"],
        { env: { ...process.env, LING_DESKTOP_VERIFY_FILE: path }, timeout: 30_000, encoding: "utf8" }).trim();
        if (state !== "NotSigned") throw new Error("Expected an unsigned Windows development installer");
        installerPlugins = await verifyNsisPlugins({ installer: path,
          sevenZipPath: nsisExtractor.path });
      }
      const extracted = await extractCuaDriverFinalArtifact(path, {
        platform: mac ? "darwin" : "win32",
        artifactRole: mac ? (name.endsWith(".zip") ? "outer-zip" : "outer-dmg") : "outer-nsis",
      }, nsisExtractor ? { getPath7za: async () => nsisExtractor.path } : {});
      try {
        const app = await extractedApplicationPath(extracted.artifactRoot, target);
        const actual = await inspectApplication(app, candidate, target, distribution);
        if (!isDeepStrictEqual(actual, baseline)) {
          throw new Error(`Final archive payload differs from the unpacked application: ${JSON.stringify(describePayloadDifference(actual.payload, baseline.payload))}`);
        }
      } finally { await extracted.cleanup(); }
      if (!isDeepStrictEqual(await fileRecord(path), original)) throw new Error("Final archive changed during verification");
      archives.push(original);
    } finally { await nsisExtractor?.cleanup(); }
  }
  const executable = mac ? join(unpacked, "Contents/MacOS/Ling Stack") : join(unpacked, "Ling Stack.exe");
  const probe = execFileSync(executable, ["-e", 'console.log("LING_DESKTOP_RUNTIME="+JSON.stringify(process.versions))'],
    { env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, encoding: "utf8", timeout: 30_000, maxBuffer: 1024 * 1024 });
  const runtime = JSON.parse(probe.split(/\r?\n/u).find(line => line.startsWith("LING_DESKTOP_RUNTIME="))?.slice(21) ?? "null");
  const expectedElectron = JSON.parse(await readFile(join(desktopRoot, "package.json"), "utf8")).devDependencies.electron;
  if (runtime?.electron !== expectedElectron) throw new Error("Packaged Electron runtime did not start with the pinned version");
  const officialCuaEvidencePath = process.env.DESKTOP_WINDOWS_CATALOG_SMOKE === "1"
    ? join(evidenceRoot, "windows-official-cua-smoke.json") : undefined;
  if (!mac && officialCuaEvidencePath
    && (baseline.cuaDriverProviderSource !== "official-cache" || baseline.cuaDriverProviderSigningTier !== "unsigned_dev")) {
    throw new Error("Windows official Cua Driver smoke requires a catalog-managed unsigned candidate");
  }
  const runnerInstallerSmoke = mac ? { status: "not_run" }
    : await smokeWindowsInstaller({
      installer: join(releaseRoot, targetAssets(candidate, target)[0]), unpacked, candidate, officialCuaEvidencePath,
    });
  await writeFile(join(evidenceRoot, "runner-installer-smoke.json"),
    JSON.stringify({ ...candidate, target, ...runnerInstallerSmoke }, null, 2) + "\n", { flag: "wx" });
  for (const record of archives) {
    if (!isDeepStrictEqual(await fileRecord(join(releaseRoot, record.name)), record)) throw new Error("Final archive changed during installer smoke");
  }
  const distributionArchive = await createVerifiedDistributionArchive({ directory: join(desktopRoot, "dist/distribution"),
    archivePath: join(evidenceRoot, "distribution.tar.gz"), expected: distribution });
  const report = { ...candidate, target, status: "passed", acceptance: "archive_contents_and_unsigned_structure_only",
    archives, distributionArchive, ...(installerPlugins ? { installerPlugins } : {}), ...baseline,
    electronRuntime: runtime, runnerInstallerSmoke, runtimeAcceptance: "not_run", installedUserAcceptance: "not_run" };
  await writeFile(join(evidenceRoot, "package-verification.json"), JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
  return report;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) console.log(JSON.stringify(await verifyDesktopPackage(), null, 2));
