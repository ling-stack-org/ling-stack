# Ling Device Contract Baseline

Status: approved wire and validation baseline for D1 implementation
Owner: Ling platform maintainers
Last verified: 2026-11-28
Document type: versioned device contract and adapter conformance design

Related designs:
[Ling Device Support Platform](integrations/ling-device-support-platform.md) ·
[Runtime Contract](integrations/ling-device-support-platform-runtime-contract.md) ·
[Implementation Plan](integrations/plans/ling-device-support-platform-implementation-plan.md) ·
[Hardware Protocol Workbench](integrations/ling-hardware-protocol-workbench.md)

This document freezes the portable D1 boundary. It describes the records that cross a
client, daemon, Mobile, Edge Runtime, adapter process, or bridge. A platform package may
use a different in-memory representation, but it must validate and project these records
without changing their meaning.

## 1. Contract family and compatibility

The first shared contract is `ling.device` major `1`. The current TypeScript domain
implementation exports `DEVICE_CONTRACT_MAJOR_V1 = 1` and
`DEVICE_CONTRACT_VERSION_V1 = "1.0"`. `AdapterManifestV1` and
`DeviceCapabilitySnapshotV1` carry the major explicitly; capability records carry their
own schema version.

| Field | Rule |
| --- | --- |
| `contract` | Exact string `ling.device` on every wire record. |
| `contractMajor` | Integer `1`; a peer with another major is incompatible. |
| `schemaVersion` | `1.x`; a minor revision may add optional fields only. |
| `recordType` | Closed enum for the record being exchanged. |
| `requestId` | Stable UUID for one request or projection. A retry reuses it. |
| `createdAt` | RFC 3339 UTC timestamp. It is metadata and never proves device state. |
| `redaction` | Declares whether the record is `public`, `scoped`, or `secret_ref_only`. |

Security-sensitive records (`AdapterManifest`, `ActionRequest`, `ApprovalBinding`,
`DeviceTask`, and transport identity) reject unknown fields. Display metadata may use the
`display` object and older clients may ignore fields they do not understand within major
1. Unknown capability IDs are ignored for discovery but cannot be dispatched. A peer must
return `contract_incompatible` when it cannot validate a required field or major.

The compatibility decision is made before registration or dispatch and is recorded with
the selected adapter and capability revisions. It is not inferred from a successful TCP,
BLE, MQTT, or controller connection.

The `ContractHeader` below is the cross-host transport projection used by the future
Gateway and Ling Server envelopes. The D1 package currently keeps that envelope outside
the domain records so the same `*V1` records can be stored in SQLite and used by PC,
Mobile, and Edge. D6 and D12 must map the envelope to these records without weakening
the validators.

## 2. Shared identifiers and bounds

Identifiers are opaque strings scoped by their owning installation. They are not network
addresses and must remain stable when an endpoint, IP address, BLE address, or transport
handle changes.

| Value | Bound |
| --- | --- |
| Identifier | 1–128 UTF-8 bytes; no whitespace or control characters. |
| User/display text | 0–4 KiB after UTF-8 encoding. |
| Capability arguments | 64 KiB encoded JSON per action. |
| One observation set | 1 MiB encoded JSON, with field-level redaction. |
| Adapter response | 1 MiB unless a capability declares a smaller limit. |
| Task budget | Declared by the task; the broker enforces a finite deadline and operation count. |
| Secret material | Never serialized in a contract record; use a scoped secret reference and version. |

Adapters may impose smaller limits. A limit violation is `response_limit_exceeded` or
`invalid_request`; it must not be truncated into a successful observation.

## 3. Core records

The following TypeScript-like definitions describe the normative cross-host projection.
`Exact<T>` means the wire validator rejects unknown keys for that record; optional fields
are omitted rather than sent as `null`.

```ts
type ContractHeader = Exact<{
  contract: "ling.device";
  contractMajor: 1;
  schemaVersion: `1.${number}`;
  recordType: string;
  requestId: string;
  createdAt: string;
  redaction: "public" | "scoped" | "secret_ref_only";
}>;

type DeviceIdentity = ContractHeader & Exact<{
  recordType: "device_identity";
  deviceId: string;
  ownerScope: string;
  kind: "pc" | "mobile" | "edge" | "home_assistant" | "router" |
    "printer" | "android" | "vehicle" | "hardware" | "other";
  displayName?: string;
  vendor?: string;
  model?: string;
  serialHint?: string;
  firmwareVersion?: string;
  adapterId: string;
  adapterVersion: string;
  transportRefs: Array<Exact<{
    transport: "lan" | "wifi" | "hotspot" | "usb" | "ble" | "rfcomm" |
      "ssh" | "adb" | "can" | "mqtt" | "coap" | "controller" | "other";
    reference: string;
    connectionRevision: string;
  }>>;
  status: "online" | "offline" | "degraded" | "unknown" | "revoked";
  lastSeenAt?: string;
  capabilitySnapshotId?: string;
}>;

type CapabilityDescriptor = ContractHeader & Exact<{
  recordType: "capability";
  capabilityId: string;
  capabilitySchema: `1.${number}`;
  inputSchema: object;
  outputSchema: object;
  sideEffect: "read_only" | "reversible" | "mutating" | "irreversible";
  approvalClass: "allow" | "ask" | "deny_by_default" | "critical";
  requiredPermissions: string[];
  prerequisites: string[];
  idempotency: "read_only" | "keyed" | "conditional" | "none";
  timeoutMs: number;
  responseLimitBytes: number;
  verification?: Exact<{
    capabilityId: string;
    input: object;
    deadlineMs: number;
    expected: object;
  }>;
  rollback?: Exact<{
    capabilityId: string;
    inputSchema: object;
    requiresApproval: boolean;
  }>;
  support: Exact<{
    deviceKinds: string[];
    models?: string[];
    firmwareRanges?: string[];
    adapterVersions: string[];
  }>;
  display?: Exact<{ label?: string; description?: string }>;
}>;

type AdapterManifest = ContractHeader & Exact<{
  recordType: "adapter_manifest";
  adapterId: string;
  adapterVersion: string;
  contractMajors: number[];
  supportedDeviceKinds: string[];
  supportedTransports: string[];
  runtime: Exact<{ platform: string; minimumVersion?: string }>;
  deployment: "none" | "target_executor" | "hardware_bridge";
  authentication: string[];
  configurationSchema: object;
  capabilities: string[];
  permissions: string[];
  healthCheck: Exact<{ timeoutMs: number; responseLimitBytes: number }>;
  removal: Exact<{ revoke: boolean; uninstall: boolean; evidenceRetention: string }>;
  publisher: Exact<{ keyId: string; digest: string; signature: string }>;
}>;

type ActionRequest = ContractHeader & Exact<{
  recordType: "action_request";
  taskId: string;
  attemptId: string;
  deviceId: string;
  capabilityId: string;
  capabilitySchema: `1.${number}`;
  adapterId: string;
  adapterVersion: string;
  connectionRevision: string;
  arguments: object;
  idempotencyKey: string;
  deadlineAt: string;
  approval: Exact<{
    approvalId: string;
    policyRevision: string;
    actionDigest: string;
    expiresAt: string;
  }>;
  secretRefs?: Array<Exact<{ id: string; version: string; purpose: string }>>;
  expectedVerification?: string;
}>;

type Observation = ContractHeader & Exact<{
  recordType: "observation";
  observationId: string;
  taskId?: string;
  deviceId: string;
  capabilityId?: string;
  source: "device" | "adapter" | "controller" | "user" | "model" | "replay";
  observedAt: string;
  receivedAt: string;
  freshnessMs: number;
  quality: "confirmed" | "stale" | "partial" | "conflicting" | "unknown";
  value: object;
  provenance: Exact<{ adapterId?: string; adapterVersion?: string; captureId?: string }>;
}>;

type DeviceTask = ContractHeader & Exact<{
  recordType: "device_task";
  taskId: string;
  ownerHost: "pc" | "mobile" | "edge";
  deviceId: string;
  state: "planned" | "approved" | "dispatching" | "pending" | "verified" |
    "failed" | "unknown" | "cancelled" | "revoked";
  capabilitySnapshotId: string;
  policyRevision: string;
  attemptIds: string[];
  evidenceIds: string[];
  taskDeadlineAt: string;
}>;
```

The implemented D1 domain mapping is explicit:

| Projection field | Current V1 record |
| --- | --- |
| `DeviceIdentity.deviceId` | `DeviceIdentityV1.id` |
| `DeviceIdentity.status` | `DeviceIdentityV1.lifecycleStatus` |
| `DeviceIdentity.transportRefs` | `DeviceProfileV1.connectionRefs` plus `transportDeployments` |
| `CapabilityDescriptor.capabilitySchema` | `CapabilityDescriptorV1.schemaVersion` |
| `ActionRequest.arguments` | `DeviceActionRequestV1.normalizedInput` |
| `ActionRequest.approval.actionDigest` | `DeviceApprovalBindingV1.normalizedInputDigest` |
| `Observation.freshnessMs` | `DeviceObservationV1.freshnessUntil` evaluated against `receivedAt` |
| `DeviceTask.taskId` and `state` | `DeviceTaskV1.id` and `status` |

The package validators reject unknown fields, incompatible contract majors, invalid JSON,
invalid timestamps, expired capability snapshots, and unbounded response text. They are
the D1 source for the domain records; the transport projection remains a separate
cross-host implementation boundary.

A minimal read-only domain action request is shown below. `normalizedInput` contains only
fields validated by the capability's `inputSchema`; a mutating request additionally
includes an exact `DeviceApprovalBindingV1`.

```json
{
  "actionId": "action_01",
  "taskId": "task_01",
  "targetDeviceId": "device_modbus_bench",
  "capabilityId": "modbus.read_registers",
  "capabilitySchemaVersion": "1.0",
  "capabilitySnapshotId": "snapshot_04",
  "normalizedInput": { "unitId": 1, "address": 100, "quantity": 2 },
  "idempotencyKey": "task_01/action_01",
  "expectedVerification": { "observation": "modbus.read_registers" }
}
```

Changing `unitId` to a string, adding an undeclared `shell` field, replacing
`targetDeviceId`, or reusing the `idempotencyKey` with different `normalizedInput` must return
`invalid_request` or `stale_snapshot` without opening the device connection or sending a
protocol frame. A successful action response still needs a fresh readback observation
from the same device before it can become `verified`.

`ActionResult` and `VerificationResult` are separate records. An adapter acknowledgment
cannot set `DeviceTask.state = verified`; the owner must append a fresh `Observation`
that satisfies the declared verification rule. A connection loss after dispatch intent
sets the attempt to `unknown` until the owner reconciles it.

## 4. Error and deployment contracts

Adapters normalize failures to these stable categories:

The D1 domain code set is `unsupported_contract`, `unsupported_capability`,
`missing_target`, `invalid_request`, `authentication_required`, `permission_denied`,
`stale_snapshot`, `device_offline`, `service_unavailable`, `timeout`,
`connection_failed`, `target_busy`, `target_changed`, and `unknown_outcome`.
Transport-specific details such as a refused socket, route loss, or protocol exception
remain redacted adapter details until a later adapter contract adds a stable projection.

The normalized category and action outcome are recorded separately. Raw credentials,
private keys, full broker payloads, and unbounded device logs stay outside the model,
audit, and evidence surfaces.

Each manifest declares one deployment mode:

| Mode | Meaning | Removal requirement |
| --- | --- | --- |
| `none` | Ling opens an existing API, socket, BLE profile, or controller path. | Revoke credentials and remove the pairing/configuration. |
| `target_executor` | A signed executor runs on the target and owns local observations. | Revoke the runtime key, stop dispatch, uninstall, and retain task evidence. |
| `hardware_bridge` | A bridge supplies a physical USB, bus, BLE, or vehicle path. | Revoke the bridge, invalidate connection revisions, and record bridge firmware. |

The deployment mode does not grant permissions. The current target authorization, policy
revision, user approval, and execution owner are checked for every action.

## 5. Conformance fixtures

Every adapter package supplies fixtures for:

1. a valid manifest, identity, capability and read-only observation;
2. an additive `display` field accepted by a major-1 peer;
3. unknown security-sensitive fields, incompatible major, missing approval, stale
   snapshot, and mismatched target rejection;
4. response-limit, timeout, disconnect-after-dispatch, and duplicate idempotency cases;
5. a verified readback and an unresolved `unknown_outcome` that is reconciled later;
6. deployment installation, revoke, and removal evidence for its declared mode.

The conformance runner compares normalized records and result categories, not adapter
implementation details. A simulator or replay can establish contract behavior; it cannot
close the physical-device acceptance gate for the adapter.
