import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  ExternalDeviceAdapterError,
  ExternalDeviceAdapterProcessBridge,
  type AdapterManifestV1,
  type CapabilityDescriptorV1,
  type DeviceActionRequestV1,
  type DeviceCapabilitySnapshotV1,
  type DeviceTargetRecoveryTimerV1,
  type DeviceProfileV1,
  type ExternalDeviceAdapterRequestV1,
} from '../dist/index.js';

const child = fileURLToPath(new URL('./adapter-child.mjs', import.meta.url));
const manifest: AdapterManifestV1 = {
  adapterId: 'fixture.adapter', adapterVersion: '1.0.0', contractMajor: 1,
  supportedDeviceKinds: ['pc'], supportedTransports: ['local_process'],
  transportDeployments: [{ transport: 'local_process', mode: 'target_executor', pairing: 'none', removal: 'disconnect_only' }],
  requiredRuntime: 'target', authenticationMethods: [], capabilities: [], removalBehavior: 'disable_only',
};
const profile: DeviceProfileV1 = {
  device: {
    id: 'fixture-device', ownerScope: 'fixture-owner', displayName: 'Fixture', kind: 'pc',
    lifecycleStatus: 'identified', profileRevision: 'profile-1',
  },
  adapterId: manifest.adapterId, adapterVersion: manifest.adapterVersion,
  transports: ['local_process'], connectionRefs: ['local://fixture'],
  transportDeployments: [{ transport: 'local_process', mode: 'target_executor', pairing: 'none', removal: 'disconnect_only' }],
  profileRevision: 'profile-1', source: 'adapter',
};
const snapshot: DeviceCapabilitySnapshotV1 = {
  snapshotId: 'snapshot-1', deviceId: profile.device.id, adapterId: manifest.adapterId,
  adapterVersion: manifest.adapterVersion, contractMajor: 1, connectionRevision: 'connection-1',
  capabilities: [], observedAt: '2026-12-29T00:00:00.000Z', freshnessUntil: '2026-12-29T00:05:00.000Z',
};
const capability: CapabilityDescriptorV1 = {
  id: 'fixture.write', schemaVersion: '1.0', semanticVerb: 'write', inputSchema: {}, outputSchema: {},
  sideEffect: 'reversible', approvalClass: 'ask', requiredPermissions: [], prerequisites: [], timeoutMs: 1_000,
  responseBytesLimit: 4_096, idempotency: 'request', rollbackCapabilityId: 'fixture.rollback',
  supportedDeviceKinds: ['pc'], supportedTransports: ['local_process'],
};
const actionRequest: DeviceActionRequestV1 = {
  actionId: 'action-1', taskId: 'task-1', targetDeviceId: profile.device.id, capabilityId: capability.id,
  capabilitySchemaVersion: capability.schemaVersion, capabilitySnapshotId: snapshot.snapshotId,
  normalizedInput: { value: 1 }, idempotencyKey: 'task-1:action-1',
};
const timer: DeviceTargetRecoveryTimerV1 = {
  schemaVersion: '1.0', timerCapabilityId: 'fixture.timer', rollbackCapabilityId: 'fixture.rollback',
  baselineObservationDigest: 'b'.repeat(64), deadlineAt: '2026-12-29T00:01:00.000Z',
};
function bridge(mode = 'success', extra: Record<string, unknown> = {}) {
  return new ExternalDeviceAdapterProcessBridge({
    command: process.execPath, args: [child], manifest, timeoutMs: 120, ...extra,
    env: {
      ...process.env, ADAPTER_CHILD_MODE: mode, ADAPTER_MANIFEST: JSON.stringify(manifest),
      ADAPTER_PROFILE: JSON.stringify(profile), ADAPTER_SNAPSHOT: JSON.stringify(snapshot),
    },
  });
}
function request(requestId: string, operation: 'health' = 'health'): ExternalDeviceAdapterRequestV1<'health'> {
  return { protocol: 'ling.device.adapter', protocolVersion: 1, requestId, operation, payload: {} };
}

test('health validates manifest and uses fixed argv process boundary', async () => {
  const adapter = bridge();
  assert.deepEqual(await adapter.health(), manifest);
  adapter.close();
});

test('profile and capability snapshot round-trip through the typed protocol', async () => {
  const adapter = bridge();
  assert.deepEqual(await adapter.discover({ connectionRef: 'local://fixture', ownerId: 'fixture-owner' }), profile);
  assert.deepEqual(await adapter.getProfile({ deviceId: profile.device.id }), profile);
  assert.deepEqual(await adapter.getCapabilities({ profile, connectionRevision: snapshot.connectionRevision }), snapshot);
  adapter.close();
});

test('same request id cannot be replayed or changed', async () => {
  const adapter = bridge();
  const first = request('fixed-request');
  assert.deepEqual(await adapter.dispatch(first), manifest);
  assert.throws(() => adapter.dispatch(first), (error: unknown) => error instanceof ExternalDeviceAdapterError && error.code === 'duplicate_request');
  assert.throws(() => adapter.dispatch({ ...first, payload: { changed: true } } as never), (error: unknown) => error instanceof ExternalDeviceAdapterError && error.code === 'duplicate_request');
  adapter.close();
});

test('malformed response makes process unavailable and pending request fails', async () => {
  const adapter = bridge('malformed');
  await assert.rejects(adapter.health(), (error: unknown) => error instanceof ExternalDeviceAdapterError && error.code === 'protocol_error');
  await assert.rejects(adapter.health(), (error: unknown) => error instanceof ExternalDeviceAdapterError && error.code === 'protocol_error');
});

test('stale response with a wrong request id cannot satisfy a pending request', async () => {
  const adapter = bridge('wrong-id');
  await assert.rejects(adapter.health(), (error: unknown) => error instanceof ExternalDeviceAdapterError && error.code === 'timeout');
});

test('timeout rejects and never implicitly replays after reconnect', async () => {
  const adapter = bridge('timeout');
  await assert.rejects(adapter.health(), (error: unknown) => error instanceof ExternalDeviceAdapterError && error.code === 'timeout');
  adapter.reconnect();
  await assert.rejects(adapter.dispatch(request('health-timeout-reused')), (error: unknown) => error instanceof ExternalDeviceAdapterError && error.code === 'timeout');
  adapter.close();
});

test('child exit rejects pending requests as process unavailable', async () => {
  const adapter = bridge('exit');
  await assert.rejects(adapter.health(), (error: unknown) => error instanceof ExternalDeviceAdapterError && error.code === 'process_unavailable');
});

test('explicit reconnect starts a fresh process for a fresh request id', async () => {
  const adapter = bridge();
  await adapter.health();
  adapter.close();
  adapter.reconnect();
  assert.deepEqual(await adapter.health(), manifest);
  adapter.close();
});

test('target recovery timer operations round-trip through the fixed-argv JSONL boundary', async () => {
  const adapter = bridge();
  const lease = await adapter.armTargetRecoveryTimer({
    profile, capability, request: actionRequest, timer, requestDigest: 'a'.repeat(64), connectionRevision: snapshot.connectionRevision,
  });
  assert.equal(lease.status, 'armed');
  assert.equal(lease.targetDeviceId, profile.device.id);
  const state = await adapter.readTargetRecoveryTimer({ profile, lease });
  assert.deepEqual(state, { status: 'fired', evidenceRefs: ['timer:fired'] });
  adapter.close();
});

test('target recovery timer operations reject malformed receipts and fail closed', async () => {
  const adapter = bridge('timer-malformed');
  const lease = await adapter.armTargetRecoveryTimer({
    profile, capability, request: actionRequest, timer, requestDigest: 'a'.repeat(64), connectionRevision: snapshot.connectionRevision,
  });
  await assert.rejects(adapter.readTargetRecoveryTimer({ profile, lease }), (error: unknown) => error instanceof ExternalDeviceAdapterError && error.code === 'protocol_error');
  adapter.close();
});
