import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import test from "node:test";
import { verifyProviderInputs } from "../scripts/cua-driver-source-build-lib.mjs";
import { mergeEnvironment, parseWindowsEnvironment } from "../scripts/cua-driver-source-build-toolchain.mjs";
import { verifyObservedToolchain } from "../scripts/verify-cua-driver-source-build.mjs";

test("Windows developer-shell environment replaces case-insensitive PATH aliases", () => {
  const parsed: Record<string, string> = parseWindowsEnvironment("Path=C:\\VS\\bin;C:\\Windows\r\nVCToolsVersion=14.44.35207\r\n");
  assert.equal(parsed.Path, "C:\\VS\\bin;C:\\Windows");
  const merged = mergeEnvironment({ PATH: "stale", HOME: "home" }, parsed, true);
  assert.equal(merged.Path, parsed.Path);
  assert.equal("PATH" in merged, false);
  assert.equal(merged.HOME, "home");
});

test("Windows build attestation binds the selected compiler product version independently of its toolset directory", async () => {
  const { lock } = await verifyProviderInputs();
  const installationPath = resolve("BuildTools");
  const toolBin = join(installationPath, "VC", "Tools", "MSVC", "14.44.35207", "bin", "Hostx64", "x64");
  const evidence = {
    visualStudioVersion: "17.14.37502.11",
    msvcToolsetVersion: "14.44.35207",
    windowsSdkVersion: "10.0.26100.0",
    installationPath,
    clPath: join(toolBin, "cl.exe"),
    linkPath: join(toolBin, "link.exe"),
    rcPath: resolve("Windows Kits", "10", "bin", "10.0.26100.0", "x64", "rc.exe"),
  };
  verifyObservedToolchain("win32-x64", { ...evidence, msvcCompilerProductVersion: "14.44.35228.0" }, lock);
  assert.throws(() => verifyObservedToolchain("win32-x64", evidence, lock), /observed Windows toolchain/);
  assert.throws(() => verifyObservedToolchain("win32-x64", {
    ...evidence, msvcCompilerProductVersion: evidence.msvcToolsetVersion,
  }, lock), /observed Windows toolchain/);
});
