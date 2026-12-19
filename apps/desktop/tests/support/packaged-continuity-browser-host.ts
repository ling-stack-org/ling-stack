import { lstatSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { extractFile } from "@electron/asar";
import { sha256File } from "../macos-acceptance-common.mjs";

export async function inspectContinuityBrowserHost(appAsarPath: string, nativeBuild: string) {
  const manifest = JSON.parse(extractFile(appAsarPath, "package.json").toString("utf8"));
  const { lingPluginResourceMode: mode = "bundled" } = manifest;
  const hostRoot = join(dirname(appAsarPath), "browser-host");
  if (mode === "on-demand") {
    // Even an empty directory or a dangling link conflicts with the on-demand layout.
    if (lstatSync(hostRoot, { throwIfNoEntry: false })) throw new Error("browser_host_unexpected_on_demand");
    return { mode: "on-demand", bundledHostPresent: false } as const;
  }
  if (mode !== "bundled") throw new Error("browser_host_plugin_mode_invalid");

  const metadataPath = join(hostRoot, "build-metadata.json");
  const metadata = JSON.parse(await readFile(metadataPath, "utf8"));
  const executable = "ling-browser-host";
  if ((metadata.executable !== undefined && metadata.executable !== executable)
    || (metadata.schema !== undefined && metadata.schema !== "ling.browser-host.build.v1")
    || (metadata.platform !== undefined && metadata.platform !== "darwin-arm64")) {
    throw new Error("browser_host_macos_metadata_invalid");
  }
  const sourceExecutable = join(nativeBuild, executable);
  const packagedExecutable = join(hostRoot, executable);
  const sourceSha256 = await sha256File(sourceExecutable);
  if (metadata.hostSha256 !== sourceSha256) {
    throw new Error(`browser_host_source_hash_mismatch:${JSON.stringify({ expected: metadata.hostSha256, actual: sourceSha256 })}`);
  }
  // Signing may change the packaged bytes. The build metadata identifies the source binary.
  const packagedSha256 = await sha256File(packagedExecutable);
  return {
    mode: "bundled", metadataPath, metadata, sourceExecutable, packagedExecutable,
    sourceSha256, packagedSha256, packagingChangedBytes: sourceSha256 !== packagedSha256,
  } as const;
}
