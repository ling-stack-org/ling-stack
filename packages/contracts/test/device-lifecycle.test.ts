import assert from "node:assert/strict";
import test from "node:test";
import { isDeviceAccessGrantV1, isDeviceLifecycleRecordV1, isDeviceLifecycleDispatchableV1, projectDeviceLifecycleCompatibilityV1 } from "../dist/device-lifecycle.js";
const record = { schemaVersion:"1.0" as const, deviceId:"dev-1", kind:"linux" as const, lifecycleState:"active" as const, lifecycleRevision:"1", ownership:{ownerScope:"user:u1",revision:"o1",changedAt:"2026-11-29T12:00:00Z",changedBy:"u1"}, accessGrants:[{principalId:"u2",scope:"read" as const,readOnly:true,revision:"a1"}], credential:{credentialId:"cred-1",revision:"c1",fingerprint:"fp",issuedAt:"2026-11-29T12:00:00Z"}, profile:{profileId:"p1",revision:"p1",adapterId:"linux.ssh",adapterVersion:"1.0"}, health:{state:"healthy" as const,observedAt:"2026-11-29T12:00:00Z",quality:"good" as const,runtimeVersion:"1.0",adapterVersion:"1.0",compatibilityKey:"linux:1"}, enrolledAt:"2026-11-29T12:00:00Z" };
test("lifecycle record validates dispatch and compatibility",()=>{ assert.equal(isDeviceLifecycleRecordV1(record),true); assert.equal(isDeviceLifecycleDispatchableV1(record,"2026-11-29T12:01:00Z"),true); assert.deepEqual(projectDeviceLifecycleCompatibilityV1(record,{runtimeVersion:"1.0",adapterId:"linux.ssh",adapterVersion:"1.0"}),{compatible:true,reasons:[]}); assert.equal(projectDeviceLifecycleCompatibilityV1(record,{runtimeVersion:"2.0",adapterId:"linux.ssh",adapterVersion:"1.0"}).compatible,false); });
test("read grants cannot silently carry developer privileges",()=>{ assert.equal(isDeviceAccessGrantV1({principalId:"u2",scope:"read",readOnly:true,revision:"a1"}),true); assert.equal(isDeviceAccessGrantV1({principalId:"u2",scope:"read",readOnly:false,revision:"a1"}),false); });

test("a retirement timestamp fences dispatch even when an old health report changed the state", () => {
  const now = "2026-11-29T12:02:00Z";
  const stored = { ...record, retiredAt: "2026-11-29T12:01:00Z", lifecycleState: "degraded" as const };
  assert.equal(isDeviceLifecycleRecordV1(stored), true);
  assert.equal(isDeviceLifecycleDispatchableV1(stored, now), false);
  assert.equal(isDeviceLifecycleDispatchableV1({ ...record, lifecycleState: "retired" }, now), false);
});
