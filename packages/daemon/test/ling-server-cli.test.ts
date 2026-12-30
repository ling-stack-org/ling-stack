import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { once } from "node:events";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { request } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { connect } from "node:tls";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import test from "node:test";
import { WebSocket } from "ws";
import type { LingServerEnrollmentGrantV1, LingServerPeerKindV1, RemoteP256PublicJwkV1 } from "@ling-stack/contracts";
import {
  connectLingServerWebSocketV1, fingerprintPublicJwkSync, lingServerEnrollmentProofSigningBytes, lingServerPeerEnrollmentSigningBytes,
  validateLingServerIdentityV1, validateLingServerPeerEnrollmentV1, validateReceiptSharingConfiguration, verifyLingServerEs256,
} from "@ling-stack/remote-protocol";
import { createA11EphemeralTlsFixture } from "./support/a11-ephemeral-tls-fixture.mjs";

test("local CLI issues single-use grants, exports signed peer enrollments and resumes both identities after restart", async t => {
  const dir = mkdtempSync(join(tmpdir(), "ling-self-host-"));
  const state = join(dir, "state");
  const cli = fileURLToPath(new URL("../dist/ling-server-cli.js", import.meta.url));
  const env = { ...process.env };
  delete env.LING_SERVER_RELAY_WORKER_ID;
  delete env.LING_SERVER_RELAY_WORKERS;
  delete env.LING_SERVER_RELAY_DRAIN_TIMEOUT_MS;
  const worker = { LING_SERVER_RELAY_WORKER_ID: "worker-a", LING_SERVER_RELAY_WORKERS: "worker-a" };
  const runRaw = (command: string, ...args: string[]) => promisify(execFile)(process.execPath, [cli, command, ...args], { env });
  const run = (command: string, ...args: string[]) => runRaw(command, "--state-dir", state, ...args);
  const host = "self-host.a11.test";
  const origin = "https://" + host;
  const cert = createA11EphemeralTlsFixture();
  const certPath = join(dir, "tls.crt"), keyPath = join(dir, "tls.key");
  writeFileSync(certPath, cert.cert);
  writeFileSync(keyPath, cert.key.export({ format: "pem", type: "pkcs8" }), { mode: 0o600 });
  const mismatchedKeyPath = join(dir, "mismatched-tls.key");
  writeFileSync(mismatchedKeyPath, generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey.export({ format: "pem", type: "pkcs8" }), { mode: 0o600 });
  const serveArgs = ["--host", "127.0.0.1", "--port", "0", "--tls-cert", certPath, "--tls-key", keyPath];
  async function start(environment: Record<string, string> = {}) {
    const child = spawn(process.execPath, [cli, "serve", "--state-dir", state, ...serveArgs], {
      stdio: ["ignore", "pipe", "pipe"], env: { ...env, ...environment },
    });
    const exited = once(child, "exit");
    let errors = "";
    child.stderr.setEncoding("utf8").on("data", value => { errors += value; });
    const output = createInterface({ input: child.stdout });
    const nextLine = () => Promise.race([
      once(output, "line", { signal: AbortSignal.timeout(10_000) }).then(([line]) => JSON.parse(line)),
      exited.then(() => { throw new Error("Ling Server exited: " + errors); }),
    ]);
    const first = await nextLine();
    return { port: first.listening.port as number, identity: validateLingServerIdentityV1(first.identity),
      signal(signal: "SIGTERM" | "SIGINT") { assert.ok(child.kill(signal)); },
      async drain() {
        const response = nextLine();
        assert.ok(child.kill("SIGTERM"));
        const { draining } = await response;
        assert.deepEqual(draining, { workerId: "worker-a", activeRouteCount: 1, drainDeadlineAt: draining.drainDeadlineAt });
        assert.ok(Number.isFinite(Date.parse(draining.drainDeadlineAt)));
        return Date.parse(draining.drainDeadlineAt);
      },
      async waitForExit() {
        const timer = setTimeout(() => child.kill("SIGKILL"), 5_000);
        try { assert.deepEqual(await exited, [0, null], errors); } finally { clearTimeout(timer); }
      },
      async stop(signal: "SIGTERM" | "SIGINT" = "SIGTERM") {
        if (child.exitCode === null && child.signalCode === null) child.kill(signal);
        await exited;
        output.close();
      } };
  }
  const post = (port: number, body: unknown) => new Promise<{ status?: number; data: unknown }>((resolve, reject) => {
    const req = request({ hostname: "127.0.0.1", servername: host, port, ca: cert.cert, method: "POST", path: "/v1/enrollment",
      headers: { "Content-Type": "application/json" }, agent: false }, res => {
      let json = "";
      res.setEncoding("utf8").on("data", value => { json += value; });
      res.on("end", () => resolve({ status: res.statusCode, data: JSON.parse(json) }));
      res.on("error", reject);
    });
    req.on("error", reject);
    req.end(JSON.stringify(body));
  });
  let server: Awaited<ReturnType<typeof start>> | undefined;
  try {
    const both = await Promise.all([run("init", "--origin", origin), run("init", "--origin", origin)]);
    const identity = validateLingServerIdentityV1(JSON.parse(both[0].stdout));
    assert.deepEqual(JSON.parse(both[1].stdout), identity);
    await assert.rejects(run("init", "--origin", "https://other.a11.test"));
    const checked = JSON.parse((await run("check", "--tls-cert", certPath, "--tls-key", keyPath)).stdout);
    assert.equal(checked.ok, true);
    assert.equal(checked.serverId, identity.serverId);
    assert.equal(checked.tls.hostname, host);
    await assert.rejects(run("check", "--tls-cert", certPath, "--tls-key", mismatchedKeyPath), /do not match/);
    await assert.rejects(run("serve", ...serveArgs.slice(0, 6), "--tls-key", mismatchedKeyPath), /do not match/);
    await t.test("invalid relay configuration fails check and serve before opening SQLite", async () => {
      const invalid = (args: string[], vars: Record<string, string>) =>
        promisify(execFile)(process.execPath, [cli, ...args, "--state-dir", state], { env: { ...env, ...vars }, timeout: 10_000 });
      await assert.rejects(invalid(["serve", ...serveArgs], { LING_SERVER_RELAY_DRAIN_TIMEOUT_MS: "500" }), /requires relay worker affinity/);
      await assert.rejects(invalid(["serve", ...serveArgs], { ...worker, LING_SERVER_RELAY_DRAIN_TIMEOUT_MS: "0" }), /between 1 and 600000/);
      await assert.rejects(invalid(["check", "--tls-cert", certPath, "--tls-key", keyPath],
        { ...worker, LING_SERVER_RELAY_DRAIN_TIMEOUT_MS: "600001" }), /between 1 and 600000/);
      assert.throws(() => statSync(join(state, "control.sqlite")), { code: "ENOENT" });
      assert.throws(() => statSync(join(state, "listener.lock")), { code: "ENOENT" });
    });
    server = await start();
    assert.deepEqual(server.identity, identity);
    await assert.rejects(run("serve", ...serveArgs), /lock/i);
    const enroll = async (kind: LingServerPeerKindV1, port: number) => {
      const out = join(dir, kind + ".grant");
      const peerId = "local-" + kind;
      assert.equal((await run("grant", "--installation-id", peerId, "--out", out)).stdout, "");
      const grant = JSON.parse(readFileSync(out, "utf8")) as LingServerEnrollmentGrantV1;
      await assert.rejects(run("grant", "--installation-id", peerId, "--out", out), /EEXIST/);
      const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
      const publicKeyJwk = publicKey.export({ format: "jwk" }) as RemoteP256PublicJwkV1;
      const signer = { async sign(bytes: Uint8Array) { return sign("sha256", bytes, { key: privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url"); } };
      const unsigned = { version: 1 as const, grantId: grant.grantId, serverId: identity.serverId, installationId: peerId, peerId, peerKind: kind,
        publicKeyJwk, publicKeyFingerprint: fingerprintPublicJwkSync(publicKeyJwk), requestedAt: new Date().toISOString(), requestNonce: randomBytes(32).toString("base64url") };
      const body = { grant, proof: { ...unsigned, peerSignature: await signer.sign(lingServerEnrollmentProofSigningBytes(unsigned)) } };
      const attempts = await Promise.all([post(port, body), post(port, body)]);
      assert.deepEqual(attempts.map(result => result.status).sort(), [201, 409]);
      const enrollment = validateLingServerPeerEnrollmentV1(attempts.find(result => result.status === 201)?.data);
      return { enrollment, signer, body };
    };
    const [pc, mobile] = await Promise.all([enroll("pc", server.port), enroll("mobile", server.port)]);
    const out = join(dir, "public-enrollments.json");
    const exportArgs = ["--pc", pc.enrollment.peerId, "--mobile", mobile.enrollment.peerId, "--out", out];
    await run("export", ...exportArgs);
    const bundle = validateReceiptSharingConfiguration(JSON.parse(readFileSync(out, "utf8")));
    assert.deepEqual(bundle, { server: identity, pcEnrollment: pc.enrollment, mobileEnrollment: mobile.enrollment });
    for (const { serverSignature, ...unsigned } of [bundle.pcEnrollment, bundle.mobileEnrollment]) {
      assert.ok(await verifyLingServerEs256(identity.publicKeyJwk, lingServerPeerEnrollmentSigningBytes(unsigned), serverSignature));
    }
    if (process.platform !== "win32") {
      assert.equal(statSync(state).mode & 0o777, 0o700);
      for (const name of [join(state, "authority.json"), join(state, "control.sqlite"), join(dir, "pc.grant")]) assert.equal(statSync(name).mode & 0o777, 0o600);
    }
    await server.stop();
    const listener = await start({ ...worker, LING_SERVER_RELAY_DRAIN_TIMEOUT_MS: "500" });
    server = listener;
    assert.deepEqual(server.identity, identity);
    const health = JSON.parse((await runRaw("health", "--url", `https://127.0.0.1:${server.port}`, "--server-name", host,
      "--ca", certPath, "--server-fingerprint", identity.publicKeyFingerprint)).stdout);
    assert.equal(health.ok, true);
    assert.equal(health.serverId, identity.serverId);
    assert.equal(health.serverFingerprint, identity.publicKeyFingerprint);
    for (const prefix of ["-", "--"]) {
      const different = identity.publicKeyFingerprint[2] === "A" ? "B" : "A";
      const otherPin = prefix.padEnd(2, "A") + different + identity.publicKeyFingerprint.slice(3);
      await assert.rejects(runRaw("health", `--url=https://127.0.0.1:${server.port}`, "--server-name", host,
        "--ca", certPath, "--server-fingerprint", otherPin), /identity fingerprint does not match the pinned value/);
    }
    await assert.rejects(runRaw("health", "--url", `https://127.0.0.1:${server.port}`, "--server-name", host,
      "--ca", certPath, "--server-fingerprint=invalid-fingerprint"), /identity fingerprint does not match the pinned value/);
    assert.equal((await post(server.port, pc.body)).status, 409);
    const connectPc = (port: number) => connectLingServerWebSocketV1({ pinnedIdentity: identity, peerId: pc.enrollment.peerId, peerEpoch: pc.enrollment.peerEpoch,
      peerKind: "pc", signer: pc.signer, createSocket: url => new WebSocket(url, {
        createConnection: () => connect({ host: "127.0.0.1", servername: host, port, ca: cert.cert }),
      }) as unknown as globalThis.WebSocket });
    const client = await connectPc(server.port);
    const requestLease = { kind: "relay" as const, routeMetadataDigest: randomBytes(32).toString("base64url"), ttlMs: 60_000 };
    try {
      const lease = await client.requestRouteLease(requestLease);
      const relay = await client.openRelay({ routeId: lease.routeId, responderPeerId: mobile.enrollment.peerId });
      assert.equal(relay.responderPeerEpoch, mobile.enrollment.peerEpoch);
      await t.test("SIGTERM waits for the configured deadline with a live relay", { skip: process.platform === "win32" }, async () => {
        const deadline = await listener.drain();
        await listener.waitForExit();
        assert.ok(Date.now() >= deadline);
      });
      await server.stop();
      for (const mode of ["SIGTERM", "SIGINT", "close"] as const) {
        await t.test("a persisted relay drains early on " + (mode === "SIGTERM" ? "a second SIGTERM" : mode), {
          skip: process.platform === "win32",
        }, async () => {
          const restarted = await start(worker);
          server = restarted;
          const resumed = await connectPc(restarted.port);
          try {
            const deadline = await restarted.drain();
            if (mode === "close") {
              await assert.rejects(resumed.requestRouteLease(requestLease), /draining/);
              await assert.rejects(resumed.openRelay({ routeId: lease.routeId, responderPeerId: mobile.enrollment.peerId }), /draining/);
              const sent = await resumed.sendRelay({ relayId: relay.relayId, nonce: "draining", senderSequence: 1, payloadBase64Url: "AQID" });
              assert.deepEqual((await resumed.pollRelay(relay.relayId)).frames, [sent]);
              assert.equal((await resumed.closeRelay(relay.relayId)).state, "closed");
            } else {
              restarted.signal(mode);
            }
            await restarted.waitForExit();
            assert.ok(Date.now() < deadline);
          } finally {
            await resumed.close();
            await restarted.stop("SIGINT");
          }
        });
      }
    } finally { await client.close(); }
    server = undefined;
    const { serverSignature: _signature, ...unsigned } = bundle.mobileEnrollment;
    const other = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const otherSignature = sign("sha256", lingServerPeerEnrollmentSigningBytes(unsigned),
      { key: other.privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url");
    const db = new DatabaseSync(join(state, "control.sqlite"));
    try {
      db.prepare("UPDATE ling_server_peers SET enrollment_json=? WHERE peer_id=?")
        .run(JSON.stringify({ ...unsigned, serverSignature: otherSignature }), unsigned.peerId);
    } finally { db.close(); }
    const rejected = join(dir, "rejected.json");
    await assert.rejects(run("export", "--pc", pc.enrollment.peerId, "--mobile", mobile.enrollment.peerId, "--out", rejected), /signature/);
    assert.throws(() => statSync(rejected), { code: "ENOENT" });
  } finally {
    await server?.stop();
    rmSync(dir, { recursive: true, force: true });
  }
});
