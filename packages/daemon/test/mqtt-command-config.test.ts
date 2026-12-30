import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { createDaemonMqttDeviceCommandRuntime, readMqttCommandConfiguration } from "../dist/index.js";

const binding = {
  schemaVersion: "1.0",
  bindingId: "mqtt-binding-config",
  targetDeviceId: "mqtt-device-config",
  capabilityId: "mqtt.light.set",
  commandTopic: "devices/light/set",
  stateTopic: "devices/light/state",
  commandValuePath: "state",
  stateValuePath: "state",
  connectionRevision: "revision-1",
  freshnessTtlMs: 30_000,
};

function withConfig(value: unknown, callback: (path: string) => void): void {
  const directory = mkdtempSync(join(tmpdir(), "ling-mqtt-config-"));
  const path = join(directory, "targets.json");
  writeFileSync(path, JSON.stringify(value), { mode: 0o600 });
  chmodSync(path, 0o600);
  try { callback(path); } finally { rmSync(directory, { recursive: true, force: true }); }
}

test("MQTT command config composes a daemon-owned target without connecting until execution", () => {
  withConfig({ targets: [{ ownerId: "owner-config", binding, source: { url: "mqtt://127.0.0.1:1", clientId: "config-client" } }] }, path => {
    const parsed = readMqttCommandConfiguration(path);
    assert.equal(parsed.targets[0]?.binding.targetDeviceId, binding.targetDeviceId);
    const runtime = createDaemonMqttDeviceCommandRuntime(path);
    assert.deepEqual(runtime.listTargets(), [{
      targetDeviceId: binding.targetDeviceId,
      ownerId: "owner-config",
      bindingId: binding.bindingId,
      capabilityId: binding.capabilityId,
      commandTopic: binding.commandTopic,
      stateTopic: binding.stateTopic,
      connectionRevision: binding.connectionRevision,
      freshnessTtlMs: binding.freshnessTtlMs,
    }]);
    runtime.close();
  });
});

test("MQTT command config rejects duplicate devices and wildcards", () => {
  withConfig({ targets: [
    { ownerId: "owner-config", binding, source: { url: "mqtt://127.0.0.1:1" } },
    { ownerId: "owner-config", binding: { ...binding, bindingId: "mqtt-binding-config-2" }, source: { url: "mqtt://127.0.0.1:1" } },
  ] }, path => assert.throws(() => readMqttCommandConfiguration(path), /Duplicate MQTT target/));
  withConfig({ targets: [{ ownerId: "owner-config", binding: { ...binding, commandTopic: "devices/#" }, source: { url: "mqtt://127.0.0.1:1" } }] }, path => assert.throws(() => readMqttCommandConfiguration(path), /binding is invalid/));
});
