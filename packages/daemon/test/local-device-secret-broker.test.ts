import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { chmod, mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";

import { launchDeviceSupportDaemon } from "./fixtures/device-support-daemon.ts";

test("default Daemon resolves only current target credentials for an authenticated HTTPS read", { skip: !process.getuid }, async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-device-secret-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const workspace = join(root, "workspace");
  await mkdir(workspace);
  const cert = join(root, "ca.pem"), key = join(root, "key.pem"), opensslConfig = join(root, "test.cnf");
  await writeFile(opensslConfig, [
    "[req]", "prompt=no", "distinguished_name=dn", "x509_extensions=extensions", "[dn]", "CN=localhost",
    "[extensions]", "subjectAltName=IP:127.0.0.1", "basicConstraints=critical,CA:TRUE", "extendedKeyUsage=serverAuth",
  ].join("\n"));
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
    "-config", opensslConfig, "-keyout", key, "-out", cert], { stdio: "ignore" });
  const material = randomBytes(20).toString("hex"), entity = "input_boolean.test";
  const requests: string[] = [];
  let authorized = 0;
  const server = createServer({ key: await readFile(key), cert: await readFile(cert) }, (req, res) => {
    requests.push(req.url!);
    if (req.headers.authorization !== "Bearer " + material) { res.writeHead(401); res.end(); return; }
    authorized++;
    const bodies: Record<string, unknown> = {
      "/api/config": { version: "2026.12", location_name: "Local fixture" },
      "/api/states": [{ entity_id: entity, state: "off" }], "/api/services": [],
      ["/api/states/" + entity]: { entity_id: entity, state: "off" },
    };
    res.writeHead(Object.hasOwn(bodies, req.url!) ? 200 : 404, { "Content-Type": "application/json" });
    res.end(JSON.stringify(bodies[req.url!]));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); return new Promise<void>(resolve => server.close(() => resolve())); });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const baseUrl = "https://127.0.0.1:" + address.port;
  const reference = {
    ref: "broker:ha/api", purpose: "home-assistant-api", revision: "r1",
    targetDeviceId: "home-assistant:" + createHash("sha256").update(baseUrl).digest("hex").slice(0, 24),
    expiresAt: new Date(Date.now() + 120_000).toISOString(),
  };
  const source = "env:LING_TEST_HA_MATERIAL", bindings = join(root, "bindings"), config = join(root, "ha.json");
  const bind = (entries: unknown[]) => writeFile(bindings, JSON.stringify(entries), { mode: 0o600 });
  await bind([{ reference, source }]);
  await writeFile(config, JSON.stringify({ baseUrl, tokenRef: reference, entities: [entity] }), { mode: 0o600 });
  const auth = randomBytes(20).toString("hex");
  const daemon = launchDeviceSupportDaemon(root, workspace, auth, {
    NODE_EXTRA_CA_CERTS: cert, LING_TEST_HA_MATERIAL: material, LING_STACK_HOME_ASSISTANT_CONFIG: config,
    LING_STACK_DEVICE_SECRET_CONFIG: bindings,
  });
  t.after(() => daemon.kill());
  const origin = (await daemon.endpoint()) + "/home-assistant";
  const call = async (path: string, body?: unknown, expected = 200) => {
    const response = await fetch(origin + path, { headers: { authorization: "Bearer " + auth, "content-type": "application/json" },
      method: body === undefined ? "GET" : "POST", body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await response.text();
    assert.ok(!text.includes(material) && !text.includes(source) && !text.includes(bindings));
    assert.equal(response.status, expected, text);
    return JSON.parse(text);
  };
  const profile = await call("/discover", {});
  assert.equal(profile.deviceId, reference.targetDeviceId);
  const task = await call("/tasks", { requestId: "isolated-read", action: "read", entityId: entity,
    connectionRevision: profile.connectionRevision }, 202);
  let result = await call("/tasks/" + task.taskId);
  for (let i = 0; result.status !== "succeeded" && i < 100; i++) {
    await delay(20);
    result = await call("/tasks/" + task.taskId);
  }
  assert.equal(result.status, "succeeded");
  assert.deepEqual(result.observations[0].value, { entityId: entity, state: "off" });
  assert.equal(requests.length, authorized);
  assert.ok(requests.includes("/api/states/" + entity));
  const successfulRequests = requests.length;
  const rejected = async () => {
    assert.equal((await call("/discover", {}, 409)).error, "authentication_required");
    assert.equal(requests.length, successfulRequests);
  };
  for (const extra of [{ targetDeviceId: "other" }, { purpose: "other" }, { revision: "r2" }, { expiresAt: new Date(0).toISOString() }]) {
    await bind([{ reference: { ...reference, ...extra }, source }]);
    await rejected();
  }
  await bind([]);
  await rejected();
  await bind([{ reference, source: "env:LING_TEST_MISSING_MATERIAL" }]);
  await rejected();
  await bind([{ reference, source }]);
  await chmod(bindings, 0o644);
  await rejected();
  await chmod(bindings, 0o600);
  assert.equal((await call("/discover", {})).deviceId, profile.deviceId);
  t.diagnostic(JSON.stringify({ successfulRequests, taskStatus: result.status, rejectedBindings: 7, rejectedUpstreamRequests: 0 }));
});
