import assert from "node:assert/strict";
import test from "node:test";

import { isLingServerDeploymentProfileV1 } from "../dist/index.js";

const base = {
  version: 1 as const,
  profileId: "ling-server-local",
  mode: "single_node" as const,
  stateBackend: "sqlite" as const,
  controlWorkers: { replicas: 1, stateless: true as const, sessionAffinity: "none" as const },
  relayWorkers: { replicas: 1, affinity: "route_id" as const, drainTimeoutMs: 30_000 },
  tls: { required: true as const, certificateRef: "secret://ling-server/tls" },
  turn: { enabled: false },
};

test("single-node deployment profile requires SQLite and one worker of each kind", () => {
  assert.equal(isLingServerDeploymentProfileV1(base), true);
  assert.equal(isLingServerDeploymentProfileV1({ ...base, stateBackend: "postgresql" }), false);
  assert.equal(isLingServerDeploymentProfileV1({ ...base, controlWorkers: { ...base.controlWorkers, replicas: 2 } }), false);
  assert.equal(isLingServerDeploymentProfileV1({ ...base, relayWorkers: { ...base.relayWorkers, replicas: 2 } }), false);
});

test("scaled deployment profile requires shared PostgreSQL state and worker fanout", () => {
  const scaled = {
    ...base,
    profileId: "ling-server-prod",
    mode: "scaled" as const,
    stateBackend: "postgresql" as const,
    controlWorkers: { replicas: 2, stateless: true as const, sessionAffinity: "none" as const },
    relayWorkers: { replicas: 2, affinity: "route_id" as const, drainTimeoutMs: 60_000 },
    turn: { enabled: true, credentialIssuerRef: "secret://ling-server/turn" },
  };
  assert.equal(isLingServerDeploymentProfileV1(scaled), true);
  assert.equal(isLingServerDeploymentProfileV1({ ...scaled, stateBackend: "sqlite" }), false);
  assert.equal(isLingServerDeploymentProfileV1({ ...scaled, relayWorkers: { ...scaled.relayWorkers, affinity: "none" } }), false);
  assert.equal(isLingServerDeploymentProfileV1({ ...scaled, turn: { enabled: true } }), false);
});

test("deployment profile rejects unknown fields and unsafe drain values", () => {
  assert.equal(isLingServerDeploymentProfileV1({ ...base, extra: true }), false);
  assert.equal(isLingServerDeploymentProfileV1({ ...base, relayWorkers: { ...base.relayWorkers, drainTimeoutMs: 0 } }), false);
  assert.equal(isLingServerDeploymentProfileV1({ ...base, tls: { required: false, certificateRef: "secret://tls" } }), false);
  assert.equal(isLingServerDeploymentProfileV1({ ...base, turn: { enabled: false, credentialIssuerRef: "secret://turn" } }), false);
});
