import readline from 'node:readline';
const mode = process.env.ADAPTER_CHILD_MODE ?? 'success';
const manifest = JSON.parse(process.env.ADAPTER_MANIFEST);
const profile = JSON.parse(process.env.ADAPTER_PROFILE);
const snapshot = JSON.parse(process.env.ADAPTER_SNAPSHOT);
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', line => {
  const request = JSON.parse(line);
  let result;
  if (mode === 'malformed') { process.stdout.write('{bad-json}\n'); return; }
  if (mode === 'wrong-id') {
    process.stdout.write(JSON.stringify({ protocol: 'ling.device.adapter', protocolVersion: 1, requestId: 'stale-request', ok: true, result: manifest }) + '\n');
    return;
  }
  if (mode === 'timeout') return;
  if (mode === 'exit') { process.exit(7); }
  if (request.operation === 'health') result = manifest;
  else if (request.operation === 'discover' || request.operation === 'getProfile') result = profile;
  else if (request.operation === 'getCapabilities') result = snapshot;
  else if (request.operation === 'armTargetRecoveryTimer') {
    result = {
      schemaVersion: '1.0',
      timerId: 'timer-fixture-1',
      targetDeviceId: request.payload.request.targetDeviceId,
      actionId: request.payload.request.actionId,
      requestDigest: request.payload.requestDigest,
      connectionRevision: request.payload.connectionRevision,
      timerCapabilityId: request.payload.timer.timerCapabilityId,
      rollbackCapabilityId: request.payload.timer.rollbackCapabilityId,
      deadlineAt: request.payload.timer.deadlineAt ?? '2026-12-29T00:01:00.000Z',
      baselineObservationDigest: request.payload.timer.baselineObservationDigest,
      armedAt: '2026-12-29T00:00:00.000Z',
      status: 'armed',
      evidenceRefs: ['timer:armed'],
    };
  }
  else if (request.operation === 'readTargetRecoveryTimer') result = mode === 'timer-malformed'
    ? { status: 'fired', evidenceRefs: [] }
    : { status: 'fired', evidenceRefs: ['timer:fired'] };
  else if (request.operation === 'disconnect') result = { disconnected: true };
  else if (request.operation === 'cancel') result = { cancelled: true };
  else { result = manifest; }
  process.stdout.write(JSON.stringify({ protocol: 'ling.device.adapter', protocolVersion: 1, requestId: request.requestId, ok: true, result }) + '\n');
});
