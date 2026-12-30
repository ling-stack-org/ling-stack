export const deviceTestPackages = [
  "@ling-stack/contracts", "@ling-stack/core", "@ling-stack/daemon", "@ling-stack/mobile",
  "@ling-stack/remote-client", "@ling-stack/remote-protocol",
];

export const deviceSuiteFiles = {
  core: [
    "test/developer-device-session.test.ts",
    "test/device-conformance.test.ts",
    "test/device-fabric-durable.test.ts",
    "test/device-fabric-runtime.test.ts",
    "test/device-modbus-tcp-adapter.test.ts",
    "test/device-recovery-runtime.test.ts",
    "test/device-support.test.ts",
    "test/device-task-graph-coordinator.test.ts",
    "test/device-task-graph-runtime.test.ts",
    "test/mobile-device-execution.test.ts",
    "test/remote-device-task-projection.test.ts",
  ],
  "daemon-linux": [
    "test/developer-session-routes.test.ts",
    "test/device-adapter-binding.test.ts",
    "test/device-conformance-cli.test.ts",
    "test/device-fabric-routes.test.ts",
    "test/device-lifecycle-routes.test.ts",
    "test/device-recovery-attempt.test.ts",
    "test/device-recovery-routes.test.ts",
    "test/device-task-dispatch-worker.test.ts",
    "test/device-task-graph-receipt-routes.test.ts",
    "test/edge-runtime-native-release.test.ts",
    "test/home-assistant-tasks.test.ts",
    "test/linux-ssh-tasks.test.ts",
    "test/modbus-readback-recovery.test.ts",
    "test/modbus-tcp-runtime.test.ts",
    "test/register-read-graphs.test.ts",
    "test/remote-client-gateway-reconnect.test.ts",
    "test/remote-device-task-session.test.ts",
    "test/remote-pairing-migration.test.ts",
    "test/sqlite-device-task-facade.test.ts",
  ],
};

// Recovery contracts are consumed by the Core, Daemon, and Mobile owners.
// Only changes confined to the recovery path can use a Linux-only test plan.
const sharedSources = new Set([
  "packages/contracts/src/device-recovery.ts",
  "packages/contracts/src/device-recovery-runtime.ts",
  "packages/contracts/src/device-recovery-timer.ts",
  "packages/core/src/device-recovery-runtime.ts",
]);

export const devicePackageTests = [
  "apps/mobile/test/mobile-device-execution.test.ts",
  "packages/contracts/test/device.test.ts",
  "packages/contracts/test/device-recovery-runtime.test.ts",
];

const devicePaths = new Set([
  ...sharedSources,
  ...devicePackageTests,
  ...deviceSuiteFiles.core.map(file => `packages/core/${file}`),
  ...deviceSuiteFiles["daemon-linux"].map(file => `packages/daemon/${file}`),
]);

export function matchesDeviceTestProfile(files) {
  return files.some(file => sharedSources.has(file)) && files.every(file => devicePaths.has(file));
}
