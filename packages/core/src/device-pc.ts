import { createHash } from "node:crypto";

import {
  type AdapterManifestV1,
  type CapabilityDescriptorV1,
  type DeviceActionRequestV1,
  type DeviceActionResultV1,
  type DeviceCapabilitySnapshotV1,
  type DeviceErrorCodeV1,
  type DeviceProfileV1,
  type DeviceVerificationResultV1,
  type JsonValue,
} from "@ling-stack/contracts";

import type {
  DeviceAdapter,
  DeviceAdapterDiscoveryInput,
} from "./device-support.js";

const CAPABILITY_TIMEOUT_MS = 10_000;
const CAPABILITY_RESPONSE_LIMIT = 128 * 1024;
const SNAPSHOT_TTL_MS = 30_000;
const DEFAULT_ALLOWED_SERVICE_NAMES = ["ling-device-executor"] as const;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const boundedString = (value: unknown, field: string, max = 256): string => {
  if (typeof value !== "string" || value.trim().length === 0 || value.length > max) {
    throw new PcAdapterError("invalid_request", `${field} is invalid`);
  }
  return value.trim();
};

const hash = (value: string): string => createHash("sha256").update(value).digest("hex");

const emptyInputSchema = (): JsonValue => ({
  type: "object",
  additionalProperties: false,
  properties: {},
});

const objectInputSchema = (properties: JsonValue, required: readonly string[] = []): JsonValue => ({
  type: "object",
  additionalProperties: false,
  properties,
  ...(required.length > 0 ? { required } : {}),
});

const stringProperty = (): JsonValue => ({ type: "string", minLength: 1, maxLength: 256 });

const inventoryCapability = (): CapabilityDescriptorV1 => ({
  id: "pc.observe.inventory",
  schemaVersion: "1.0",
  semanticVerb: "inspect.inventory",
  inputSchema: emptyInputSchema(),
  outputSchema: { type: "object" },
  sideEffect: "read_only",
  approvalClass: "allow",
  requiredPermissions: ["pc.read_inventory"],
  prerequisites: ["pc.executor_reachable"],
  timeoutMs: CAPABILITY_TIMEOUT_MS,
  responseBytesLimit: CAPABILITY_RESPONSE_LIMIT,
  idempotency: "request",
  supportedDeviceKinds: ["pc"],
  supportedTransports: ["local_process", "ssh", "winrm"],
  displayMetadata: { label: "Read PC inventory", category: "diagnostics" },
});

const processServiceCapability = (): CapabilityDescriptorV1 => ({
  id: "pc.observe.process_service",
  schemaVersion: "1.0",
  semanticVerb: "inspect.process_service",
  inputSchema: objectInputSchema({ serviceName: stringProperty() }),
  outputSchema: { type: "object" },
  sideEffect: "read_only",
  approvalClass: "allow",
  requiredPermissions: ["pc.read_process"],
  prerequisites: ["pc.executor_reachable"],
  timeoutMs: CAPABILITY_TIMEOUT_MS,
  responseBytesLimit: CAPABILITY_RESPONSE_LIMIT,
  idempotency: "request",
  supportedDeviceKinds: ["pc"],
  supportedTransports: ["local_process", "ssh", "winrm"],
  displayMetadata: { label: "Read PC process or service", category: "diagnostics" },
});

const networkCapability = (): CapabilityDescriptorV1 => ({
  id: "pc.observe.network",
  schemaVersion: "1.0",
  semanticVerb: "inspect.network",
  inputSchema: emptyInputSchema(),
  outputSchema: { type: "object" },
  sideEffect: "read_only",
  approvalClass: "allow",
  requiredPermissions: ["pc.read_network"],
  prerequisites: ["pc.executor_reachable"],
  timeoutMs: CAPABILITY_TIMEOUT_MS,
  responseBytesLimit: CAPABILITY_RESPONSE_LIMIT,
  idempotency: "request",
  supportedDeviceKinds: ["pc"],
  supportedTransports: ["local_process", "ssh", "winrm"],
  displayMetadata: { label: "Read PC network", category: "diagnostics" },
});

const logsCapability = (): CapabilityDescriptorV1 => ({
  id: "pc.observe.logs",
  schemaVersion: "1.0",
  semanticVerb: "inspect.logs",
  inputSchema: objectInputSchema({ source: stringProperty(), tail: { type: "integer", minimum: 1, maximum: 200 } }),
  outputSchema: { type: "object" },
  sideEffect: "read_only",
  approvalClass: "allow",
  requiredPermissions: ["pc.read_logs"],
  prerequisites: ["pc.executor_reachable"],
  timeoutMs: CAPABILITY_TIMEOUT_MS,
  responseBytesLimit: CAPABILITY_RESPONSE_LIMIT,
  idempotency: "request",
  supportedDeviceKinds: ["pc"],
  supportedTransports: ["local_process", "ssh", "winrm"],
  displayMetadata: { label: "Read PC logs", category: "diagnostics" },
});

const softwareVersionCapability = (): CapabilityDescriptorV1 => ({
  id: "pc.observe.software_version",
  schemaVersion: "1.0",
  semanticVerb: "inspect.software_version",
  inputSchema: objectInputSchema({ productId: stringProperty() }, ["productId"]),
  outputSchema: { type: "object" },
  sideEffect: "read_only",
  approvalClass: "allow",
  requiredPermissions: ["pc.read_software"],
  prerequisites: ["pc.executor_reachable"],
  timeoutMs: CAPABILITY_TIMEOUT_MS,
  responseBytesLimit: CAPABILITY_RESPONSE_LIMIT,
  idempotency: "request",
  supportedDeviceKinds: ["pc"],
  supportedTransports: ["local_process", "ssh", "winrm"],
  displayMetadata: { label: "Read PC software version", category: "diagnostics" },
});

const restartServiceCapability = (): CapabilityDescriptorV1 => ({
  id: "pc.repair.restart_service",
  schemaVersion: "1.0",
  semanticVerb: "repair.restart_service",
  inputSchema: objectInputSchema({ serviceName: stringProperty() }, ["serviceName"]),
  outputSchema: { type: "object", required: ["serviceName", "status"] },
  sideEffect: "reversible",
  approvalClass: "ask",
  requiredPermissions: ["pc.restart_service"],
  prerequisites: ["pc.executor_reachable", "pc.service_allowlisted"],
  timeoutMs: CAPABILITY_TIMEOUT_MS,
  responseBytesLimit: CAPABILITY_RESPONSE_LIMIT,
  idempotency: "target_revision",
  verificationCapabilityId: "pc.observe.process_service",
  supportedDeviceKinds: ["pc"],
  supportedTransports: ["local_process", "ssh", "winrm"],
  displayMetadata: { label: "Restart an approved PC service", category: "repair" },
});

const capabilities = (): readonly CapabilityDescriptorV1[] => [
  inventoryCapability(),
  processServiceCapability(),
  networkCapability(),
  logsCapability(),
  softwareVersionCapability(),
  restartServiceCapability(),
];

export type PcPlatformV1 = "windows" | "linux" | "macos";

export interface PcTargetDescription {
  /** Stable identity established by this executor for the connected host. Required for repairs. */
  readonly stableId?: string;
  readonly displayName: string;
  readonly hostname: string;
  readonly platform: PcPlatformV1;
  readonly architecture?: string;
  readonly osVersion?: string;
}

export interface PcTargetExecutor {
  describe(signal?: AbortSignal): Promise<PcTargetDescription>;
  readInventory(signal?: AbortSignal): Promise<JsonValue>;
  readProcessService(input: { readonly serviceName?: string; readonly signal?: AbortSignal }): Promise<JsonValue>;
  readNetwork(signal?: AbortSignal): Promise<JsonValue>;
  readLogs(input: { readonly source: string; readonly tail?: number; readonly signal?: AbortSignal }): Promise<JsonValue>;
  readSoftwareVersion(input: { readonly productId: string; readonly signal?: AbortSignal }): Promise<JsonValue>;
  restartService(input: { readonly serviceName: string; readonly signal?: AbortSignal }): Promise<void>;
}

export type PcExecutorFailureCode = Extract<
  DeviceErrorCodeV1,
  "authentication_required" | "permission_denied" | "connection_failed" | "device_offline" | "timeout" | "service_unavailable"
>;

export class PcTargetExecutorError extends Error {
  constructor(readonly code: PcExecutorFailureCode, message = "PC target executor request failed") {
    super(message);
    this.name = "PcTargetExecutorError";
  }
}

export class PcAdapterError extends Error {
  constructor(readonly code: DeviceErrorCodeV1, message: string) {
    super(message);
    this.name = "PcAdapterError";
  }
}

export interface PcAdapterOptions {
  readonly executor: PcTargetExecutor;
  readonly authorizeRequest?: (request: DeviceActionRequestV1, phase: "execute" | "verify") => void;
  readonly recordObservation?: (request: DeviceActionRequestV1, source: string, value: JsonValue, phase: "execute" | "verify") => string;
  readonly allowedServiceNames?: readonly string[];
  readonly now?: () => string;
}

export class PcAdapter implements DeviceAdapter {
  readonly manifest: AdapterManifestV1 = {
    adapterId: "pc-target-executor",
    adapterVersion: "1.0.0",
    contractMajor: 1,
    supportedDeviceKinds: ["pc"],
    supportedTransports: ["local_process", "ssh", "winrm"],
    transportDeployments: [
      { transport: "local_process", mode: "target_executor", pairing: "os_permission", removal: "remove_target_executor" },
      { transport: "ssh", mode: "none", pairing: "credential_reference", removal: "revoke_credentials" },
      { transport: "winrm", mode: "none", pairing: "credential_reference", removal: "revoke_credentials" },
    ],
    requiredRuntime: "pc",
    authenticationMethods: ["os_identity", "ssh_key", "winrm_credential_reference"],
    capabilities: capabilities(),
    removalBehavior: "revoke_and_disconnect",
    displayMetadata: { label: "PC target executor", category: "computer" },
  };

  readonly #executor: PcTargetExecutor;
  readonly #allowedServiceNames: ReadonlySet<string>;
  readonly #now: () => string;

  constructor(private readonly options: PcAdapterOptions) {
    this.#executor = options.executor;
    const names = options.allowedServiceNames ?? DEFAULT_ALLOWED_SERVICE_NAMES;
    if (names.some(name => typeof name !== "string" || !/^[A-Za-z0-9_.:-]{1,128}$/u.test(name))) {
      throw new PcAdapterError("invalid_request", "allowed service names are invalid");
    }
    this.#allowedServiceNames = new Set(names);
    if (names.length === 0) {
      this.manifest = { ...this.manifest, capabilities: this.manifest.capabilities.filter(item => item.sideEffect === "read_only") };
    }
    this.#now = options.now ?? (() => new Date().toISOString());
  }

  async discover(input: DeviceAdapterDiscoveryInput): Promise<DeviceProfileV1> {
    const transport = transportForConnectionRef(input.connectionRef);
    const signal = executorDeadline(input.signal);
    const description = await callExecutor(signal, () => this.#executor.describe(signal));
    return this.#profile(input, transport, description);
  }

  #profile(input: DeviceAdapterDiscoveryInput, transport: DeviceProfileV1["transports"][number], description: PcTargetDescription): DeviceProfileV1 {
    const stableId = description.stableId ?? `${transport}:${input.connectionRef}`;
    const profileRevision = `pc:${hash(JSON.stringify(description)).slice(0, 24)}`;
    const now = this.#now();
    return {
      device: {
        id: `pc:${hash(stableId).slice(0, 24)}`,
        ownerScope: input.ownerId,
        displayName: boundedString(description.displayName, "displayName"),
        kind: "pc",
        vendor: description.platform,
        model: description.architecture,
        firmwareVersion: description.osVersion,
        lifecycleStatus: "healthy",
        profileRevision,
        runtimeOwnerId: input.ownerId,
        lastSeenAt: now,
      },
      adapterId: this.manifest.adapterId,
      adapterVersion: this.manifest.adapterVersion,
      transports: [transport],
      connectionRefs: [input.connectionRef],
      transportDeployments: [this.manifest.transportDeployments.find(item => item.transport === transport)!],
      profileRevision,
      source: "adapter",
    };
  }

  async getCapabilities(input: {
    readonly profile: DeviceProfileV1;
    readonly connectionRevision: string;
    readonly signal?: AbortSignal;
  }): Promise<DeviceCapabilitySnapshotV1> {
    const observedAt = this.#now();
    return {
      snapshotId: `pc-snapshot:${hash(`${input.profile.device.id}:${input.connectionRevision}:${observedAt}`).slice(0, 24)}`,
      deviceId: input.profile.device.id,
      adapterId: this.manifest.adapterId,
      adapterVersion: this.manifest.adapterVersion,
      contractMajor: 1,
      connectionRevision: input.connectionRevision,
      capabilities: this.manifest.capabilities,
      observedAt,
      freshnessUntil: new Date(Date.parse(observedAt) + SNAPSHOT_TTL_MS).toISOString(),
    };
  }

  async execute(input: {
    readonly profile: DeviceProfileV1;
    readonly capability: CapabilityDescriptorV1;
    readonly request: DeviceActionRequestV1;
    readonly signal?: AbortSignal;
  }): Promise<DeviceActionResultV1> {
    const startedAt = this.#now();
    const signal = executorDeadline(input.signal);
    let submittedRestart = false;
    try {
      const args = objectInput(input.request.normalizedInput);
      if (input.request.capabilityId !== input.capability.id || input.request.targetDeviceId !== input.profile.device.id) {
        throw new PcAdapterError("target_changed", "The requested PC or capability differs from the selection");
      }
      const operation = this.#operation(input.capability.id, args, signal, input.request.expectedVerification);
      await this.#assertCurrentTarget(input.profile, signal, input.capability.id === "pc.repair.restart_service");
      const value = await callExecutor(signal, () => {
        this.options.authorizeRequest?.(input.request, "execute");
        submittedRestart = input.capability.id === "pc.repair.restart_service";
        return operation();
      });
      return {
        actionId: input.request.actionId,
        status: "completed",
        startedAt,
        finishedAt: this.#now(),
        observationIds: [this.options.recordObservation?.(input.request, input.capability.id, value, "execute") ?? observationId(input.capability.id, value)],
      };
    } catch (error) {
      const denied = error instanceof PcTargetExecutorError && ["permission_denied", "authentication_required"].includes(error.code);
      const code = submittedRestart && !denied ? "unknown_outcome" : executorFailureCode(error);
      return {
        actionId: input.request.actionId,
        status: code === "unknown_outcome" ? "uncertain" : "rejected",
        errorCode: code,
        redactedDetails: redactedFailure(code),
        startedAt,
        finishedAt: this.#now(),
        observationIds: [],
      };
    }
  }

  async verify(input: {
    readonly profile: DeviceProfileV1;
    readonly capability: CapabilityDescriptorV1;
    readonly request: DeviceActionRequestV1;
    readonly action: DeviceActionResultV1;
    readonly signal?: AbortSignal;
  }): Promise<DeviceVerificationResultV1> {
    const checkedAt = this.#now();
    const expected = input.request.expectedVerification;
    const selected = input.request.normalizedInput;
    if (!isRecord(expected) || !isRecord(selected) || expected.serviceName !== selected.serviceName
      || input.request.capabilityId !== input.capability.id || input.request.targetDeviceId !== input.profile.device.id
      || input.action.status !== "completed" || input.action.actionId !== input.request.actionId
      || !["pc.repair.restart_service", "pc.observe.process_service"].includes(input.capability.id)
      || (input.capability.id === "pc.repair.restart_service" && expected.state !== "running")) {
      return {
        actionId: input.request.actionId,
        status: "not_evaluable",
        rule: expected ?? null,
        observationIds: input.action.observationIds,
        checkedAt,
        reason: "Verification requires the completed action and its selected service",
      };
    }
    try {
      const serviceName = boundedString(expected.serviceName, "expectedVerification.serviceName");
      const expectedState = boundedString(expected.state, "expectedVerification.state");
      if (input.capability.id === "pc.repair.restart_service") this.assertAllowedService(serviceName);
      const signal = executorDeadline(input.signal);
      await this.#assertCurrentTarget(input.profile, signal, input.capability.id === "pc.repair.restart_service");
      this.options.authorizeRequest?.(input.request, "verify");
      const observed = await callExecutor(signal, () => this.#executor.readProcessService({ serviceName, signal }));
      const state = isRecord(observed) && observed.serviceName === serviceName ? processState(observed) : undefined;
      const id = this.options.recordObservation?.(input.request, "pc.observe.process_service", observed, "verify")
        ?? observationId("pc.observe.process_service", observed);
      if (!state || ["unknown", "unavailable"].includes(state)) {
        return { actionId: input.request.actionId, status: "not_evaluable", rule: { serviceName, state: expectedState }, observationIds: [id], checkedAt, reason: "service state is unavailable" };
      }
      return {
        actionId: input.request.actionId,
        status: state === expectedState ? "verified" : "failed",
        rule: { serviceName, state: expectedState },
        observationIds: [id],
        checkedAt,
        ...(state === expectedState ? {} : { reason: "The selected service did not reach the expected state" }),
      };
    } catch (error) {
      const code = executorFailureCode(error);
      return {
        actionId: input.request.actionId,
        status: "not_evaluable",
        rule: expected,
        observationIds: [],
        checkedAt,
        reason: redactedFailure(code),
      };
    }
  }

  #operation(capabilityId: string, args: Record<string, unknown>, signal: AbortSignal | undefined, expectedVerification: JsonValue | undefined): () => Promise<JsonValue> {
    switch (capabilityId) {
      case "pc.observe.inventory":
        assertNoUnexpectedKeys(args, []);
        return () => this.#executor.readInventory(signal);
      case "pc.observe.process_service": {
        assertNoUnexpectedKeys(args, ["serviceName"]);
        const serviceName = optionalString(args.serviceName, "serviceName");
        return () => this.#executor.readProcessService({ serviceName, signal });
      }
      case "pc.observe.network":
        assertNoUnexpectedKeys(args, []);
        return () => this.#executor.readNetwork(signal);
      case "pc.observe.logs": {
        assertNoUnexpectedKeys(args, ["source", "tail"]);
        const source = boundedString(args.source, "source");
        const tail = args.tail === undefined ? undefined : boundedInteger(args.tail, "tail", 1, 200);
        return () => this.#executor.readLogs({ source, tail, signal });
      }
      case "pc.observe.software_version": {
        assertNoUnexpectedKeys(args, ["productId"]);
        const productId = boundedString(args.productId, "productId");
        return () => this.#executor.readSoftwareVersion({ productId, signal });
      }
      case "pc.repair.restart_service": {
        assertNoUnexpectedKeys(args, ["serviceName"]);
        const serviceName = boundedString(args.serviceName, "serviceName");
        this.assertAllowedService(serviceName);
        if (!isRecord(expectedVerification) || expectedVerification.serviceName !== serviceName || expectedVerification.state !== "running") {
          throw new PcAdapterError("invalid_request", "restart_service requires a running-state verification rule");
        }
        return async () => {
          await this.#executor.restartService({ serviceName, signal });
          return { serviceName, status: "restart_requested" };
        };
      }
      default:
        throw new PcAdapterError("unsupported_capability", "PC capability is not supported");
    }
  }

  async #assertCurrentTarget(profile: DeviceProfileV1, signal: AbortSignal, requireStableId: boolean): Promise<void> {
    if (profile.adapterId !== this.manifest.adapterId || profile.connectionRefs.length !== 1) {
      throw new PcAdapterError("target_changed", "The selected executor binding is invalid");
    }
    const connectionRef = profile.connectionRefs[0];
    const transport = transportForConnectionRef(connectionRef);
    const description = await callExecutor(signal, () => this.#executor.describe(signal));
    if (requireStableId && !description.stableId?.trim()) {
      throw new PcAdapterError("target_changed", "A service restart requires a stable PC identity");
    }
    const current = this.#profile({ connectionRef, ownerId: profile.device.ownerScope }, transport, description);
    if (current.device.id !== profile.device.id || current.profileRevision !== profile.profileRevision) {
      throw new PcAdapterError("target_changed", "PC identity or profile revision changed");
    }
    signal?.throwIfAborted();
  }

  private assertAllowedService(serviceName: string): void {
    if (!this.#allowedServiceNames.has(serviceName)) throw new PcAdapterError("permission_denied", "PC service is not allowlisted");
  }
}

function executorDeadline(caller?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(CAPABILITY_TIMEOUT_MS);
  return caller ? AbortSignal.any([caller, timeout]) : timeout;
}

async function callExecutor<T>(signal: AbortSignal, operation: () => Promise<T>): Promise<T> {
  signal.throwIfAborted();
  let onAbort: () => void;
  const interrupted = new Promise<never>((_, reject) => {
    onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    return await Promise.race([interrupted, operation()]);
  } finally {
    signal.removeEventListener("abort", onAbort!);
  }
}

function executorFailureCode(error: unknown): DeviceErrorCodeV1 {
  if (error instanceof PcAdapterError || error instanceof PcTargetExecutorError) return error.code;
  if (error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError")) return "timeout";
  return "service_unavailable";
}

function transportForConnectionRef(connectionRef: string): "local_process" | "ssh" | "winrm" {
  if (connectionRef.startsWith("local://")) return "local_process";
  if (connectionRef.startsWith("ssh://")) return "ssh";
  if (connectionRef.startsWith("winrm://")) return "winrm";
  throw new PcAdapterError("invalid_request", "PC connection reference must use local://, ssh://, or winrm://");
}

function objectInput(value: JsonValue): Record<string, unknown> {
  if (!isRecord(value)) throw new PcAdapterError("invalid_request", "PC action input must be an object");
  return value;
}

function assertNoUnexpectedKeys(value: Record<string, unknown>, allowed: readonly string[]): void {
  const allowedSet = new Set(allowed);
  if (Object.keys(value).some(key => !allowedSet.has(key))) throw new PcAdapterError("invalid_request", "PC action input contains an unsupported field");
}

function optionalString(value: unknown, field: string): string | undefined {
  return value === undefined ? undefined : boundedString(value, field);
}

function boundedInteger(value: unknown, field: string, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) throw new PcAdapterError("invalid_request", `${field} is invalid`);
  return value;
}

function processState(value: JsonValue): string | undefined {
  if (!isRecord(value)) return undefined;
  if (typeof value.state === "string") return value.state;
  if (typeof value.status === "string") return value.status;
  return undefined;
}

function observationId(capabilityId: string, value: JsonValue): string {
  return `pc-observation:${hash(`${capabilityId}:${JSON.stringify(value)}`).slice(0, 24)}`;
}

function redactedFailure(code: DeviceErrorCodeV1): string {
  switch (code) {
    case "unknown_outcome": return "The PC service restart outcome is unknown";
    case "target_changed": return "The selected PC binding changed";
    case "permission_denied": return "PC target executor denied the requested operation";
    case "authentication_required": return "PC target executor requires authentication";
    case "connection_failed": return "PC target executor connection failed";
    case "device_offline": return "PC target is offline";
    case "timeout": return "PC target executor timed out";
    case "invalid_request": return "PC action request is invalid";
    case "unsupported_capability": return "PC capability is not supported";
    default: return "PC target executor request failed";
  }
}
