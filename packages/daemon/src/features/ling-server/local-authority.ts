import { createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, randomUUID, sign, type KeyObject } from "node:crypto";
import { closeSync, constants, existsSync, fstatSync, fsyncSync, linkSync, lstatSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { LingServerIdentityV1, RemoteP256PublicJwkV1 } from "@ling-stack/contracts";
import {
  LingServerConnectivityManager, SqliteLingServerConnectivityStore,
} from "@ling-stack/core";
import {
  domainSeparatedCanonicalBytes, fingerprintPublicJwkSync, LING_SERVER_SIGNING_DOMAINS_V1, lingServerEnrollmentGrantSigningBytes, lingServerPeerEnrollmentSigningBytes,
  validateLingServerEnrollmentGrantV1, validateLingServerIdentityV1, validateReceiptSharingConfiguration, verifyLingServerEs256,
} from "@ling-stack/remote-protocol";

interface ServerAuthority { readonly identity: LingServerIdentityV1; readonly key: KeyObject }

const domains = {
  peer_enrollment: LING_SERVER_SIGNING_DOMAINS_V1.peerEnrollment,
  route_lease: LING_SERVER_SIGNING_DOMAINS_V1.routeLease,
  peer_revocation: LING_SERVER_SIGNING_DOMAINS_V1.peerRevocation,
  resume_receipt: LING_SERVER_SIGNING_DOMAINS_V1.resumeReceipt,
};

function checkPrivate(path: string, directory: boolean) {
  const stat = lstatSync(path);
  if ((directory ? !stat.isDirectory() : !stat.isFile()) || (process.platform !== "win32" && (stat.mode & 0o077) !== 0)) {
    throw new Error(directory ? "The server state directory must be private (0700)" : "Server identity and database files must be private (0600)");
  }
}

/** Publish a complete file once. A competing local command cannot overwrite an existing output, even after a crash. */
export function writeNewJson(path: string, data: unknown): void {
  const temporary = join(dirname(path), ".ling-server-" + randomUUID());
  const fd = openSync(temporary, "wx", 0o600);
  try {
    writeFileSync(fd, JSON.stringify(data, null, 2) + "\n", "utf8");
    fsyncSync(fd);
    linkSync(temporary, path);
  } finally {
    closeSync(fd);
    unlinkSync(temporary);
  }
}

function publicKey(key: KeyObject): RemoteP256PublicJwkV1 {
  return createPublicKey(key).export({ format: "jwk" }) as RemoteP256PublicJwkV1;
}

export function readAuthority(dir: string): ServerAuthority {
  checkPrivate(dir, true);
  const path = join(dir, "authority.json");
  checkPrivate(path, false);
  const record = JSON.parse(readFileSync(path, "utf8"));
  const identity = validateLingServerIdentityV1(record.identity);
  const key = createPrivateKey(record.privateKeyPem);
  if (key.asymmetricKeyType !== "ec" || fingerprintPublicJwkSync(publicKey(key)) !== identity.publicKeyFingerprint) {
    throw new Error("Server signing key and public identity differ");
  }
  return { identity, key };
}

export function initializeAuthority(dir: string, origin: string): LingServerIdentityV1 {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  checkPrivate(dir, true);
  const path = join(dir, "authority.json");
  if (!existsSync(path)) {
    if (existsSync(join(dir, "control.sqlite"))) throw new Error("The existing control database requires its original server identity");
    const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const publicKeyJwk = publicKey(privateKey);
    const identity = validateLingServerIdentityV1({ version: 1, serverId: "server_" + randomUUID(), origin, algorithm: "ES256",
      publicKeyJwk, publicKeyFingerprint: fingerprintPublicJwkSync(publicKeyJwk), identityEpoch: 1 });
    try {
      writeNewJson(path, { identity, privateKeyPem: privateKey.export({ type: "pkcs8", format: "pem" }).toString() });
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code !== "EEXIST") throw cause;
    }
  }
  const { identity } = readAuthority(dir);
  if (origin.replace(/\/$/, "") !== identity.origin) throw new Error("This state directory belongs to a different server origin");
  return identity;
}

function signature(key: KeyObject, bytes: Uint8Array): string {
  return sign("sha256", bytes, { key, dsaEncoding: "ieee-p1363" }).toString("base64url");
}

export function issueGrant(dir: string, installationId: string) {
  const { key, identity } = readAuthority(dir);
  const at = Date.now();
  const unsigned = { version: 1 as const, grantId: "grant_" + randomUUID(), serverId: identity.serverId, installationId,
    issuedAt: new Date(at).toISOString(), expiresAt: new Date(at + 5 * 60_000).toISOString(), grantNonce: randomBytes(32).toString("base64url") };
  return validateLingServerEnrollmentGrantV1({ ...unsigned, serverSignature: signature(key, lingServerEnrollmentGrantSigningBytes(unsigned)) });
}

export function openControlState(dir: string, authority: ServerAuthority) {
  const path = join(dir, "control.sqlite");
  const fd = openSync(path, constants.O_RDWR | constants.O_CREAT | (constants.O_NOFOLLOW ?? 0), 0o600);
  try {
    if (!fstatSync(fd).isFile()) throw new Error("The control database must be a regular file");
    checkPrivate(path, false);
  } finally { closeSync(fd); }
  const store = new SqliteLingServerConnectivityStore({ databasePath: path });
  try {
    store.database.exec("CREATE TABLE IF NOT EXISTS server_identity_pin(id INTEGER PRIMARY KEY CHECK(id=1),fingerprint TEXT NOT NULL,server_id TEXT NOT NULL)");
    store.database.prepare("INSERT OR IGNORE INTO server_identity_pin VALUES(1,?,?)").run(authority.identity.publicKeyFingerprint, authority.identity.serverId);
    const pin = store.database.prepare("SELECT * FROM server_identity_pin WHERE id=1").get();
    if (pin?.fingerprint !== authority.identity.publicKeyFingerprint || pin?.server_id !== authority.identity.serverId) throw new Error("Control database belongs to another server identity");
    const manager = new LingServerConnectivityManager({
      identity: authority.identity, store,
      signer: { sign: (kind, value) => signature(authority.key, domainSeparatedCanonicalBytes(domains[kind], value)) },
      relayCredentialIssuer: { issue: () => randomBytes(32).toString("base64url") },
    });
    return { store, manager };
  } catch (error) {
    store.close();
    throw error;
  }
}

export async function exportEnrollments(dir: string, pcId: string, mobileId: string) {
  const { store, manager } = openControlState(dir, readAuthority(dir));
  try {
    const current = (id: string) => {
      const peer = store.readPeer(id);
      if (peer?.status !== "active" || peer.enrollment.peerId !== id || manager.getRevocation(id)) {
        throw new Error("The requested enrollment must belong to an active peer");
      }
      return peer.enrollment;
    };
    const selection = validateReceiptSharingConfiguration({ server: manager.identity, pcEnrollment: current(pcId), mobileEnrollment: current(mobileId) });
    for (const { serverSignature, ...unsigned } of [selection.pcEnrollment, selection.mobileEnrollment]) {
      if (!await verifyLingServerEs256(manager.identity.publicKeyJwk, lingServerPeerEnrollmentSigningBytes(unsigned), serverSignature)) {
        throw new Error("Enrollment signature does not match this server identity");
      }
    }
    return selection;
  } finally { store.close(); }
}
