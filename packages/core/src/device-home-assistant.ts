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

type JsonRecord = Record<string, unknown>;
type HomeAssistantFetcher = (input: string, init?: RequestInit) => Promise<Response>;

const SAFE_SERVICE_DOMAINS = new Set(["fan", "input_boolean", "light", "media_player", "switch"]);
const MEDIA_PLAYER_ACTIVE_STATES = new Set(["on", "idle", "playing", "paused", "buffering"]);
const CAPABILITY_TIMEOUT_MS = 10_000;
const CAPABILITY_RESPONSE_LIMIT = 64 * 1024;
const HOME_ASSISTANT_RELOAD_CAPABILITY = "home_assistant.reload_integration";
const HOME_ASSISTANT_AUTOMATION_CAPABILITY = "home_assistant.re_enable_automation";

const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const stringValue = (value: unknown, field: string): string => {
  if (typeof value !== "string" || value.trim().length === 0 || value.length > 512) {
    throw new HomeAssistantAdapterError("invalid_request", `${field} must be a bounded string`);
  }
  return value.trim();
};

const hash = (value: string): string => createHash("sha256").update(value).digest("hex");

function serviceStateMatches(domain: string, service: "on" | "off", expected: string): boolean {
  if (domain === "automation") return service === "on" && expected === "on";
  if (domain === "media_player") {
    return service === "on" ? MEDIA_PLAYER_ACTIVE_STATES.has(expected) : expected === "off" || expected === "standby";
  }
  return SAFE_SERVICE_DOMAINS.has(domain) && expected === service;
}

const inputSchema = (fields: readonly string[]): JsonValue => ({
  type: "object",
  additionalProperties: false,
  required: fields,
  properties: Object.fromEntries(fields.map(field => [field, { type: "string", minLength: 1, maxLength: 256 }])),
} as JsonValue);

const readStateCapability = (): CapabilityDescriptorV1 => ({
  id: "home_assistant.read_state",
  schemaVersion: "1.0",
  semanticVerb: "read.device_state",
  inputSchema: inputSchema(["entityId"]),
  outputSchema: { type: "object", required: ["entityId", "state"] },
  sideEffect: "read_only",
  approvalClass: "allow",
  requiredPermissions: ["home_assistant.read"],
  prerequisites: ["home_assistant.entity_available"],
  timeoutMs: CAPABILITY_TIMEOUT_MS,
  responseBytesLimit: CAPABILITY_RESPONSE_LIMIT,
  idempotency: "request",
  supportedDeviceKinds: ["home_assistant"],
  supportedTransports: ["https"],
  displayMetadata: { label: "Read Home Assistant state", category: "diagnostics" },
});

const serviceCapability = (service: "turn_on" | "turn_off"): CapabilityDescriptorV1 => ({
  id: `home_assistant.${service}`,
  schemaVersion: "1.0",
  semanticVerb: service === "turn_on" ? "configure.enable" : "configure.disable",
  inputSchema: inputSchema(["domain", "entityId"]),
  outputSchema: { type: "object", required: ["service", "entityId"] },
  sideEffect: "reversible",
  approvalClass: "ask",
  requiredPermissions: ["home_assistant.write"],
  prerequisites: ["home_assistant.entity_available", "home_assistant.service_available"],
  timeoutMs: CAPABILITY_TIMEOUT_MS,
  responseBytesLimit: CAPABILITY_RESPONSE_LIMIT,
  idempotency: "target_revision",
  verificationCapabilityId: "home_assistant.read_state",
  supportedDeviceKinds: ["home_assistant"],
  supportedTransports: ["https"],
  displayMetadata: { label: `Home Assistant ${service.replace("_", " ")}`, category: "repair" },
});

const reloadIntegrationCapability = (): CapabilityDescriptorV1 => ({
  id: HOME_ASSISTANT_RELOAD_CAPABILITY,
  schemaVersion: "1.0",
  semanticVerb: "diagnose.reload_integration",
  inputSchema: inputSchema(["entityId"]),
  outputSchema: { type: "object", required: ["service", "entityId"] },
  sideEffect: "reversible",
  approvalClass: "ask",
  requiredPermissions: ["home_assistant.maintenance"],
  prerequisites: ["home_assistant.entity_available", "home_assistant.service_available"],
  timeoutMs: CAPABILITY_TIMEOUT_MS,
  responseBytesLimit: CAPABILITY_RESPONSE_LIMIT,
  idempotency: "target_revision",
  verificationCapabilityId: "home_assistant.read_state",
  supportedDeviceKinds: ["home_assistant"],
  supportedTransports: ["https"],
  displayMetadata: { label: "Reload Home Assistant integration", category: "diagnostics" },
});

const reEnableAutomationCapability = (): CapabilityDescriptorV1 => ({
  id: HOME_ASSISTANT_AUTOMATION_CAPABILITY,
  schemaVersion: "1.0",
  semanticVerb: "configure.enable",
  inputSchema: inputSchema(["entityId"]),
  outputSchema: { type: "object", required: ["service", "entityId"] },
  sideEffect: "reversible",
  approvalClass: "ask",
  requiredPermissions: ["home_assistant.maintenance"],
  prerequisites: ["home_assistant.entity_available", "home_assistant.service_available"],
  timeoutMs: CAPABILITY_TIMEOUT_MS,
  responseBytesLimit: CAPABILITY_RESPONSE_LIMIT,
  idempotency: "target_revision",
  verificationCapabilityId: "home_assistant.read_state",
  supportedDeviceKinds: ["home_assistant"],
  supportedTransports: ["https"],
  displayMetadata: { label: "Re-enable Home Assistant automation", category: "repair" },
});

export interface HomeAssistantAdapterOptions {
  readonly baseUrl: string;
  readonly token: string | ((context: { readonly targetDeviceId: string; readonly actionId: string; readonly now: string }) => string);
  readonly fetch?: HomeAssistantFetcher;
  readonly authorizeRequest?: (request: DeviceActionRequestV1, entityId: string, phase: "execute" | "verify") => void;
  readonly recordState?: (request: DeviceActionRequestV1, entityId: string, state: string, phase: "read" | "verification") => string;
  readonly now?: () => string;
}

export class HomeAssistantAdapterError extends Error {
  constructor(readonly code: DeviceErrorCodeV1, message: string, options?: ErrorOptions, readonly definitiveRejection = false) {
    super(message, options);
    this.name = "HomeAssistantAdapterError";
  }
}

export class HomeAssistantAdapter implements DeviceAdapter {
  readonly manifest: AdapterManifestV1 = {
    adapterId: "home-assistant",
    adapterVersion: "1.0.0",
    contractMajor: 1,
    supportedDeviceKinds: ["home_assistant"],
    supportedTransports: ["https"],
    transportDeployments: [{
      transport: "https",
      mode: "none",
      pairing: "credential_reference",
      removal: "revoke_credentials",
    }],
    requiredRuntime: "pc",
    authenticationMethods: ["bearer_token"],
    capabilities: [readStateCapability(), serviceCapability("turn_on"), serviceCapability("turn_off"), reloadIntegrationCapability(), reEnableAutomationCapability()],
    removalBehavior: "revoke_and_disconnect",
    displayMetadata: { label: "Home Assistant", category: "smart_home" },
  };

  readonly #baseUrl: string;
  readonly deviceId: string;
  readonly #token: HomeAssistantAdapterOptions["token"];
  readonly #fetch: HomeAssistantFetcher;
  readonly #authorizeRequest: HomeAssistantAdapterOptions["authorizeRequest"];
  readonly #recordState: HomeAssistantAdapterOptions["recordState"];
  readonly #now: () => string;

  constructor(options: HomeAssistantAdapterOptions) {
    const url = new URL(options.baseUrl);
    if (!(["http:", "https:"].includes(url.protocol)) || url.username || url.password || url.search || url.hash) {
      throw new HomeAssistantAdapterError("invalid_request", "Home Assistant URL must be an authenticated HTTP(S) endpoint without URL credentials");
    }
    if (typeof options.token !== "function" && !options.token.trim()) throw new HomeAssistantAdapterError("authentication_required", "Home Assistant token is required");
    this.#baseUrl = url.toString().replace(/\/$/, "");
    this.deviceId = `home-assistant:${hash(this.#baseUrl).slice(0, 24)}`;
    this.#token = options.token;
    this.#authorizeRequest = options.authorizeRequest;
    this.#recordState = options.recordState;
    this.#fetch = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.#now = options.now ?? (() => new Date().toISOString());
  }

  async discover(input: DeviceAdapterDiscoveryInput): Promise<DeviceProfileV1> {
    if (!URL.canParse(input.connectionRef) || new URL(input.connectionRef).toString().replace(/\/$/, "") !== this.#baseUrl) {
      throw new HomeAssistantAdapterError("target_changed", "The selected URL differs from the configured Home Assistant instance.");
    }
    const { version, location, revision } = await this.#instanceDetails("home-assistant:discover", input.signal);
    const now = this.#now();
    return {
      device: {
        id: this.deviceId,
        ownerScope: input.ownerId,
        displayName: location,
        kind: "home_assistant",
        vendor: "Home Assistant",
        model: "Core",
        firmwareVersion: version,
        lifecycleStatus: "healthy",
        profileRevision: revision,
        lastSeenAt: now,
      },
      adapterId: this.manifest.adapterId,
      adapterVersion: this.manifest.adapterVersion,
      transports: ["https"],
      connectionRefs: [this.#baseUrl],
      transportDeployments: this.manifest.transportDeployments,
      supportedFirmwareRanges: version === "unknown" ? undefined : [version],
      profileRevision: revision,
      source: "adapter",
    };
  }

  async getCapabilities(input: {
    readonly profile: DeviceProfileV1;
    readonly connectionRevision: string;
    readonly signal?: AbortSignal;
  }): Promise<DeviceCapabilitySnapshotV1> {
    this.#assertTarget(input.profile);
    await this.#checkRevision(input.profile, "home-assistant:catalog", input.signal);
    const [states, services] = await Promise.all([
      this.#json("/api/states", "home-assistant:catalog", input.signal),
      this.#json("/api/services", "home-assistant:catalog", input.signal),
    ]);
    if (!Array.isArray(states) || !Array.isArray(services)) {
      throw new HomeAssistantAdapterError("service_unavailable", "Home Assistant catalog response is not an array");
    }
    const serviceEntries = services.filter(isRecord);
    const hasService = (domain: string, service: string): boolean => serviceEntries.some(entry => {
      const serviceMap = entry.services;
      return entry.domain === domain && isRecord(serviceMap) && Object.prototype.hasOwnProperty.call(serviceMap, service);
    });
    const capabilities = [readStateCapability()];
    if (serviceEntries.some(entry => typeof entry.domain === "string" && SAFE_SERVICE_DOMAINS.has(entry.domain) && hasService(entry.domain, "turn_on"))) capabilities.push(serviceCapability("turn_on"));
    if (serviceEntries.some(entry => typeof entry.domain === "string" && SAFE_SERVICE_DOMAINS.has(entry.domain) && hasService(entry.domain, "turn_off"))) capabilities.push(serviceCapability("turn_off"));
    if (hasService("homeassistant", "reload_config_entry")) capabilities.push(reloadIntegrationCapability());
    if (hasService("automation", "turn_on")) capabilities.push(reEnableAutomationCapability());
    const observedAt = this.#now();
    return {
      snapshotId: `ha-snapshot:${hash(JSON.stringify({ connection: input.connectionRevision, observedAt, count: states.length })).slice(0, 24)}`,
      deviceId: input.profile.device.id,
      adapterId: this.manifest.adapterId,
      adapterVersion: this.manifest.adapterVersion,
      contractMajor: 1,
      connectionRevision: input.connectionRevision,
      capabilities,
      observedAt,
      freshnessUntil: new Date(Date.parse(observedAt) + 30_000).toISOString(),
    };
  }

  async execute(input: {
    readonly profile: DeviceProfileV1;
    readonly capability: CapabilityDescriptorV1;
    readonly request: DeviceActionRequestV1;
    readonly signal?: AbortSignal;
  }): Promise<DeviceActionResultV1> {
    const startedAt = this.#now();
    let serviceSubmitted = false;
    try {
      this.#assertTarget(input.profile, input.request.targetDeviceId);
      if (input.capability.id !== input.request.capabilityId) throw new HomeAssistantAdapterError("unsupported_capability", "The request and selected capability differ.");
      const args = input.request.normalizedInput;
      if (!isRecord(args)) throw new HomeAssistantAdapterError("invalid_request", "Home Assistant action input must be an object");
      const entityId = stringValue(args.entityId, "entityId");
      if (!/^[a-z0-9_]+\.[a-z0-9_]+$/.test(entityId)) throw new HomeAssistantAdapterError("invalid_request", "Select one Home Assistant entity.");
      if (input.capability.id === "home_assistant.read_state") {
        this.#authorizeRequest?.(input.request, entityId, "execute");
        await this.#checkRevision(input.profile, input.request.actionId, input.signal);
        this.#authorizeRequest?.(input.request, entityId, "execute");
        const state = await this.#readState(entityId, input.request.actionId, input.signal);
        const id = this.#recordState?.(input.request, entityId, state, "read") ?? entityObservationId(entityId, state);
        return this.#completed(input.request.actionId, startedAt, id);
      }
      if (!["home_assistant.turn_on", "home_assistant.turn_off", HOME_ASSISTANT_RELOAD_CAPABILITY, HOME_ASSISTANT_AUTOMATION_CAPABILITY].includes(input.capability.id)) {
        throw new HomeAssistantAdapterError("unsupported_capability", "Unknown Home Assistant service capability.");
      }
      const reload = input.capability.id === HOME_ASSISTANT_RELOAD_CAPABILITY;
      const automation = input.capability.id === HOME_ASSISTANT_AUTOMATION_CAPABILITY;
      const domain = reload ? "homeassistant" : automation ? "automation" : stringValue(args.domain, "domain");
      if ((!reload && !automation && (!SAFE_SERVICE_DOMAINS.has(domain) || !entityId.startsWith(domain + ".")))
        || (automation && !entityId.startsWith("automation."))) {
        throw new HomeAssistantAdapterError("permission_denied", "Home Assistant service domain is not enabled");
      }
      const service = reload ? "reload_config_entry" : automation ? "turn_on" : input.capability.id === "home_assistant.turn_on" ? "turn_on" : "turn_off";
      const verification = input.request.expectedVerification;
      if (verification !== undefined && (!isRecord(verification) || verification.entityId !== entityId
        || typeof verification.state !== "string"
        || (reload ? verification.state !== "available" : !serviceStateMatches(domain, service === "turn_on" ? "on" : "off", verification.state)))) {
        throw new HomeAssistantAdapterError("invalid_request", "Service readback must identify the selected entity and expected state.");
      }
      this.#authorizeRequest?.(input.request, entityId, "execute");
      await this.#checkRevision(input.profile, input.request.actionId, input.signal);
      input.signal?.throwIfAborted();
      this.#authorizeRequest?.(input.request, entityId, "execute");
      serviceSubmitted = true;
      await this.#json(`/api/services/${encodeURIComponent(domain)}/${service}`, input.request.actionId, input.signal, {
        method: "POST",
        body: JSON.stringify({ entity_id: entityId }),
      });
      return this.#completed(input.request.actionId, startedAt, entityObservationId(entityId, `${service}:${this.#now()}`));
    } catch (error) {
      // A lost service response cannot establish whether Home Assistant applied the change.
      const uncertain = serviceSubmitted && !(error instanceof HomeAssistantAdapterError && error.definitiveRejection);
      const adapterError = error instanceof HomeAssistantAdapterError ? error : new HomeAssistantAdapterError("service_unavailable", "Home Assistant request failed", { cause: error });
      return {
        actionId: input.request.actionId,
        status: uncertain ? "uncertain" : "rejected",
        errorCode: uncertain ? "unknown_outcome" : adapterError.code,
        redactedDetails: adapterError.message.slice(0, 4096),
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
    const args = input.request.normalizedInput;
    const service = input.capability.id === "home_assistant.turn_on" ? "on"
      : input.capability.id === "home_assistant.turn_off" ? "off"
        : input.capability.id === HOME_ASSISTANT_AUTOMATION_CAPABILITY ? "on"
          : input.capability.id === HOME_ASSISTANT_RELOAD_CAPABILITY ? "available" : undefined;
    const expected = input.request.expectedVerification ?? (service && isRecord(args) ? { entityId: args.entityId, state: service } : null);
    if (!isRecord(args) || !isRecord(expected) || expected.entityId !== args.entityId || typeof expected.state !== "string"
      || !expected.state.trim() || (service && service !== "available" && (input.capability.id === HOME_ASSISTANT_AUTOMATION_CAPABILITY
        ? !String(args.entityId).startsWith("automation.") || expected.state !== service
        : (typeof args.domain !== "string" || !serviceStateMatches(args.domain, service, expected.state))))
      || input.action.status !== "completed" || input.action.actionId !== input.request.actionId
      || input.request.capabilityId !== input.capability.id) {
      return { actionId: input.request.actionId, status: "not_evaluable", rule: input.request.expectedVerification ?? null,
        observationIds: [], checkedAt, reason: "Readback requires the same action, entity and a declared state." };
    }
    const entityId = stringValue(expected.entityId, "expectedVerification.entityId");
    const expectedState = stringValue(expected.state, "expectedVerification.state");
    try {
      this.#assertTarget(input.profile, input.request.targetDeviceId);
      this.#authorizeRequest?.(input.request, entityId, "verify");
      await this.#checkRevision(input.profile, input.request.actionId, input.signal);
      this.#authorizeRequest?.(input.request, entityId, "verify");
      const state = await this.#readState(entityId, input.request.actionId, input.signal);
      const observationId = this.#recordState?.(input.request, entityId, state, "verification") ?? entityObservationId(entityId, state);
      if (service && (state === "unknown" || state === "unavailable")) {
        return { actionId: input.request.actionId, status: "not_evaluable", rule: { entityId, state: expectedState },
          observationIds: [observationId], checkedAt, reason: "Home Assistant has no current state for the submitted service." };
      }
      if (service === "available") {
        return { actionId: input.request.actionId, status: "verified", rule: { entityId, state: expectedState },
          observationIds: [observationId], checkedAt };
      }
      return {
        actionId: input.request.actionId,
        status: state === expectedState ? "verified" : "failed",
        rule: { entityId, state: expectedState },
        observationIds: [observationId],
        checkedAt,
        reason: state === expectedState ? undefined : `expected ${expectedState}, observed ${state}`,
      };
    } catch (error) {
      const reason = error instanceof HomeAssistantAdapterError ? error.message : "Home Assistant verification failed";
      return { actionId: input.request.actionId, status: "not_evaluable", rule: { entityId, state: expectedState }, observationIds: [], checkedAt, reason: reason.slice(0, 4096) };
    }
  }

  #assertTarget(profile: DeviceProfileV1, requestedId = profile.device.id): void {
    if (requestedId !== this.deviceId || profile.device.id !== this.deviceId
      || profile.adapterId !== this.manifest.adapterId || profile.connectionRefs.length !== 1 || profile.connectionRefs[0] !== this.#baseUrl) {
      throw new HomeAssistantAdapterError("target_changed", "The selected Home Assistant instance changed.");
    }
  }

  async #instanceDetails(actionId: string, signal?: AbortSignal) {
    const config = await this.#json("/api/config", actionId, signal);
    if (!isRecord(config) || typeof config.version !== "string" || typeof config.location_name !== "string") {
      throw new HomeAssistantAdapterError("service_unavailable", "Home Assistant configuration response is invalid.");
    }
    const version = config.version;
    const location = config.location_name;
    return { version, location, revision: `ha:${hash(JSON.stringify({ version, location })).slice(0, 24)}` };
  }

  async #checkRevision(profile: DeviceProfileV1, actionId: string, signal?: AbortSignal): Promise<void> {
    if ((await this.#instanceDetails(actionId, signal)).revision !== profile.profileRevision) {
      throw new HomeAssistantAdapterError("target_changed", "The Home Assistant configuration revision changed.");
    }
  }

  async #readState(entityId: string, actionId: string, signal?: AbortSignal): Promise<string> {
    const state = await this.#json(`/api/states/${encodeURIComponent(entityId)}`, actionId, signal);
    if (!isRecord(state) || state.entity_id !== entityId || typeof state.state !== "string") throw new HomeAssistantAdapterError("service_unavailable", "Home Assistant state response is invalid");
    return state.state;
  }

  async #json(path: string, actionId: string, signal?: AbortSignal, init?: RequestInit): Promise<unknown> {
    let token: string;
    try {
      token = typeof this.#token === "function" ? this.#token({ targetDeviceId: this.deviceId, actionId, now: this.#now() }) : this.#token;
      if (!token || /\s/u.test(token)) throw new Error("Invalid bearer token");
    } catch (cause) {
      throw new HomeAssistantAdapterError("authentication_required", "Home Assistant credential is unavailable.", { cause }, true);
    }
    const response = await this.#fetch(`${this.#baseUrl}${path}`, {
      ...init,
      redirect: "error",
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(CAPABILITY_TIMEOUT_MS)]) : AbortSignal.timeout(CAPABILITY_TIMEOUT_MS),
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        ...(init?.headers ?? {}),
      },
    });
    if (!response.ok) {
      const code: DeviceErrorCodeV1 = response.status === 401 ? "authentication_required"
        : response.status === 403 ? "permission_denied"
          : response.status === 404 ? "missing_target" : "service_unavailable";
      // A service handler can report validation errors after it starts handling a call.
      throw new HomeAssistantAdapterError(code, `Home Assistant returned HTTP ${response.status}`, undefined, [401, 403, 404, 405].includes(response.status));
    }
    return response.json();
  }

  #completed(actionId: string, startedAt: string, observationId: string): DeviceActionResultV1 {
    return { actionId, status: "completed", startedAt, finishedAt: this.#now(), observationIds: [observationId] };
  }
}

function entityObservationId(entityId: string, value: string): string {
  return `ha-observation:${hash(`${entityId}:${value}`).slice(0, 24)}`;
}
