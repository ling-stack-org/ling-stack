import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);

test("Apple BLE readiness, service-scoped characteristics, and GATT waiters handle interruption", {
  skip: process.platform !== "darwin" && "Apple CoreBluetooth requires macOS",
}, async t => {
  const build = await mkdtemp(join(tmpdir(), "ling-ble-callbacks-"));
  t.after(() => rm(build, { recursive: true, force: true }));
  const binary = join(build, "BleGattCallbacks");
  await run("xcrun", [
    "swiftc", "-swift-version", "5",
    fileURLToPath(new URL("../modules/ling-device-ble/ios/LingDeviceBleModule.swift", import.meta.url)),
    fileURLToPath(new URL("./fixtures/BleGattCallbacks.swift", import.meta.url)),
    "-o", binary,
  ], { timeout: 120_000 });
  await run(binary, [], { timeout: 10_000 });
});
