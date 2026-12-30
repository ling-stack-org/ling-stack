import { createHash } from "node:crypto";

import {
  type AdapterManifestV1,
  type CapabilityDescriptorV1,
  type DeviceActionRequestV1,
  type DeviceActionResultV1,
  type DeviceCapabilitySnapshotV1,
  type DeviceErrorCodeV1,
  type DeviceProfileV1,
  type JsonValue,
} from "@ling-stack/contracts";

import type {
  DeviceAdapter,
  DeviceAdapterDiscoveryInput,
} from "./device-support.js";

const CAPABILITY_TIMEOUT_MS = 10_000;
const CAPABILITY_RESPONSE_LIMIT = 128 * 1024;
const SNAPSHOT_TTL_MS = 30_000;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const boundedString = (value: unknown, field: string, max = 256): string => {
  if (typeof value !== "string" || value.trim().length === 0 || value.length > max) {
    throw new LinuxSshAdapterError("invalid_request", `${field} is invalid`);
  }
  return value.trim();
};

const hash = (value: string): string => createHash("sha256").update(value).digest("hex");

const emptyInputSchema = (): JsonValue => ({
  type: "object",
  additionalProperties: false,
  properties: {},
});

const reachabilityInputSchema = (): JsonValue => ({
  type: "object",
  additionalProperties: false,
  properties: {
    host: { type: "string", minLength: 1, maxLength: 256 },
    port: { type: "integer", minimum: 1, maximum: 65_535 },
    timeoutMs: { type: "integer", minimum: 100, maximum: 10_000 },
  },
  required: ["host"],
});

const networkCapability = (): CapabilityDescriptorV1 => ({
  id: "linux.observe.network",
  schemaVersion: "1.0",
  semanticVerb: "inspect.network",
  inputSchema: emptyInputSchema(),
  outputSchema: { type: "object" },
  sideEffect: "read_only",
  approvalClass: "allow",
  requiredPermissions: ["linux.read_network"],
  prerequisites: ["linux.ssh_reachable"],
  timeoutMs: CAPABILITY_TIMEOUT_MS,
  responseBytesLimit: CAPABILITY_RESPONSE_LIMIT,
  idempotency: "request",
  supportedDeviceKinds: ["linux"],
  supportedTransports: ["ssh"],
  displayMetadata: { label: "Read Linux network state", category: "diagnostics" },
});

const reachabilityCapability = (): CapabilityDescriptorV1 => ({
  id: "linux.observe.reachability",
  schemaVersion: "1.0",
  semanticVerb: "diagnose.network_reachability",
  inputSchema: reachabilityInputSchema(),
  outputSchema: { type: "object" },
  sideEffect: "read_only",
  approvalClass: "allow",
  requiredPermissions: ["linux.probe_network"],
  prerequisites: ["linux.ssh_reachable"],
  timeoutMs: CAPABILITY_TIMEOUT_MS,
  responseBytesLimit: CAPABILITY_RESPONSE_LIMIT,
  idempotency: "request",
  supportedDeviceKinds: ["linux"],
  supportedTransports: ["ssh"],
  displayMetadata: { label: "Probe Linux network reachability", category: "diagnostics" },
});

const capabilities = (): readonly CapabilityDescriptorV1[] => [
  networkCapability(),
  reachabilityCapability(),
];

export interface LinuxSshTargetDescription {
  readonly stableId?: string;
  readonly displayName: string;
  readonly hostname: string;
  readonly architecture?: string;
  readonly osVersion?: string;
  readonly kernelVersion?: string;
}

/** Typed observations supplied by an authorized SSH transport implementation. */
export interface LinuxSshTargetExecutor {
  describe(signal?: AbortSignal): Promise<LinuxSshTargetDescription>;
  readNetwork(signal?: AbortSignal): Promise<JsonValue>;
  probeReachability(input: {
    readonly host: string;
    readonly port?: number;
    readonly timeoutMs?: number;
    readonly signal?: AbortSignal;
  }): Promise<JsonValue>;
}

export type LinuxSshExecutorFailureCode = Extract<
  DeviceErrorCodeV1,
  "authentication_required" | "permission_denied" | "connection_failed" | "device_offline" | "timeout" | "service_unavailable"
>;

export class LinuxSshTargetExecutorError extends Error {
  constructor(readonly code: LinuxSshExecutorFailureCode, message = "Linux SSH target executor request failed") {
    super(message);
    this.name = "LinuxSshTargetExecutorError";
  }
}

export class LinuxSshAdapterError extends Error {
  constructor(readonly code: DeviceErrorCodeV1, message: string) {
    super(message);
    this.name = "LinuxSshAdapterError";
  }
}

export interface LinuxSshAdapterOptions {
  readonly executor: LinuxSshTargetExecutor;
  readonly allowReachability?: boolean;
  readonly authorizeRequest?: (request: DeviceActionRequestV1) => void;
  readonly recordObservation?: (request: DeviceActionRequestV1, value: JsonValue) => string;
  readonly now?: () => string;
}

export class LinuxSshAdapter implements DeviceAdapter {
  readonly manifest: AdapterManifestV1 = {
    adapterId: "linux-ssh-network",
    adapterVersion: "1.0.0",
    contractMajor: 1,
    supportedDeviceKinds: ["linux"],
    supportedTransports: ["ssh"],
    transportDeployments: [
      { transport: "ssh", mode: "none", pairing: "credential_reference", removal: "revoke_credentials" },
    ],
    requiredRuntime: "pc",
    authenticationMethods: ["ssh_key", "credential_reference"],
    capabilities: capabilities(),
    removalBehavior: "revoke_and_disconnect",
    displayMetadata: { label: "Linux SSH network diagnostics", category: "computer" },
  };

  readonly #executor: LinuxSshTargetExecutor;
  readonly #now: () => string;

  constructor(private readonly options: LinuxSshAdapterOptions) {
    this.#executor = options.executor;
    this.#now = options.now ?? (() => new Date().toISOString());
    if (options.allowReachability === false) {
      this.manifest = { ...this.manifest, capabilities: [networkCapability()] };
    }
  }

  async discover(input: DeviceAdapterDiscoveryInput): Promise<DeviceProfileV1> {
    if (!input.connectionRef.startsWith("ssh://")) {
      throw new LinuxSshAdapterError("invalid_request", "Linux SSH connection reference must use ssh://");
    }
    const description = await this.#executor.describe(input.signal);
    const stableId = description.stableId ?? `ssh:${input.connectionRef}`;
    const profileRevision = `linux:${hash(JSON.stringify([description, input.ownerId])).slice(0, 24)}`;
    const now = this.#now();
    return {
      device: {
        id: `linux:${hash(stableId).slice(0, 24)}`,
        ownerScope: input.ownerId,
        displayName: boundedString(description.displayName, "displayName"),
        kind: "linux",
        vendor: "linux",
        model: description.architecture,
        firmwareVersion: description.osVersion,
        lifecycleStatus: "healthy",
        profileRevision,
        runtimeOwnerId: input.ownerId,
        lastSeenAt: now,
      },
      adapterId: this.manifest.adapterId,
      adapterVersion: this.manifest.adapterVersion,
      transports: ["ssh"],
      connectionRefs: [input.connectionRef],
      transportDeployments: [this.manifest.transportDeployments[0]!],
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
      snapshotId: `linux-snapshot:${hash(`${input.profile.device.id}:${input.connectionRevision}:${observedAt}`).slice(0, 24)}`,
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
    const deadline = AbortSignal.timeout(CAPABILITY_TIMEOUT_MS);
    const signal = input.signal ? AbortSignal.any([input.signal, deadline]) : deadline;
    try {
      signal.throwIfAborted();
      const args = objectInput(input.request.normalizedInput);
      if (input.request.capabilityId !== input.capability.id ||
        !this.manifest.capabilities.some(capability => capability.id === input.capability.id)) {
        throw new LinuxSshAdapterError("unsupported_capability", "Linux SSH capability is not supported");
      }
      if (this.options.authorizeRequest) {
        this.options.authorizeRequest(input.request);
        const current = await this.discover({
          ownerId: input.profile.device.ownerScope, connectionRef: input.profile.connectionRefs[0]!, signal,
        });
        signal.throwIfAborted();
        if (current.device.id !== input.request.targetDeviceId || current.profileRevision !== input.profile.profileRevision) {
          throw new LinuxSshAdapterError("target_changed", "The enrolled Linux SSH target changed");
        }
        this.options.authorizeRequest(input.request);
      }
      const value = input.capability.id === "linux.observe.network"
        ? await this.#readNetwork(args, signal)
        : await this.#probeReachability(args, signal);
      signal.throwIfAborted();
      this.options.authorizeRequest?.(input.request);
      const observationId = this.options.recordObservation?.(input.request, value)
        ?? `linux-observation:${hash(`${input.capability.id}:${JSON.stringify(value)}`).slice(0, 24)}`;
      return {
        actionId: input.request.actionId,
        status: "completed",
        startedAt,
        finishedAt: this.#now(),
        observationIds: [observationId],
      };
    } catch (error) {
      const code = deadline.aborted ? "timeout"
        : error instanceof LinuxSshAdapterError || error instanceof LinuxSshTargetExecutorError
          ? error.code : "service_unavailable";
      return {
        actionId: input.request.actionId,
        status: "rejected",
        errorCode: code,
        redactedDetails: redactedFailure(code),
        startedAt,
        finishedAt: this.#now(),
        observationIds: [],
      };
    }
  }

  async #readNetwork(args: Record<string, unknown>, signal?: AbortSignal): Promise<JsonValue> {
    assertNoUnexpectedKeys(args, []);
    return this.#executor.readNetwork(signal);
  }

  async #probeReachability(args: Record<string, unknown>, signal?: AbortSignal): Promise<JsonValue> {
    assertNoUnexpectedKeys(args, ["host", "port", "timeoutMs"]);
    const host = endpointHost(args.host);
    const port = args.port === undefined ? undefined : boundedInteger(args.port, "port", 1, 65_535);
    const timeoutMs = args.timeoutMs === undefined ? undefined : boundedInteger(args.timeoutMs, "timeoutMs", 100, 10_000);
    return this.#executor.probeReachability({ host, port, timeoutMs, signal });
  }
}

function objectInput(value: JsonValue): Record<string, unknown> {
  if (!isRecord(value)) throw new LinuxSshAdapterError("invalid_request", "Linux action input must be an object");
  return value;
}

function assertNoUnexpectedKeys(value: Record<string, unknown>, allowed: readonly string[]): void {
  const allowedSet = new Set(allowed);
  if (Object.keys(value).some(key => !allowedSet.has(key))) {
    throw new LinuxSshAdapterError("invalid_request", "Linux action input contains an unsupported field");
  }
}

function boundedInteger(value: unknown, field: string, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw new LinuxSshAdapterError("invalid_request", `${field} is invalid`);
  }
  return value;
}

function endpointHost(value: unknown): string {
  const host = boundedString(value, "host");
  if (!/^[A-Za-z0-9.:%-]+$/u.test(host)) {
    throw new LinuxSshAdapterError("invalid_request", "host is invalid");
  }
  return host;
}

function redactedFailure(code: DeviceErrorCodeV1): string {
  switch (code) {
    case "target_changed": return "The selected Linux SSH target changed";
    case "permission_denied": return "Linux SSH target executor denied the requested operation";
    case "authentication_required": return "Linux SSH target executor requires authentication";
    case "connection_failed": return "Linux SSH target executor connection failed";
    case "device_offline": return "Linux target is offline";
    case "timeout": return "Linux SSH target executor timed out";
    case "invalid_request": return "Linux action request is invalid";
    case "unsupported_capability": return "Linux SSH capability is not supported";
    default: return "Linux SSH target executor request failed";
  }
}
