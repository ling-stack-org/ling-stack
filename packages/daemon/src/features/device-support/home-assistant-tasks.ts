import { createHash } from "node:crypto";
import {
  type DeviceSecretBrokerV1, DeviceCapabilityBroker, HomeAssistantAdapter, HomeAssistantAdapterError,
  devicePlaybookEvidenceExpiry, HOME_ASSISTANT_OFFLINE_PLAYBOOK_V1,
} from "@ling-stack/core";
import { diagnoseLocalDevice } from "./local-device-playbook.js";
import { HttpError } from "../../errors.js";
import { LocalOperatorDeviceTasks } from "./local-operator-device-tasks.js";
import { readHomeAssistantConfiguration } from "./home-assistant-config.js";

const scope = "home-assistant:local-operator";
const actions = {
  read: "home_assistant.read_state",
  turn_on: "home_assistant.turn_on",
  turn_off: "home_assistant.turn_off",
  reload_integration: "home_assistant.reload_integration",
  re_enable_automation: "home_assistant.re_enable_automation",
} as const;
function fields(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).length !== keys.length ||
    !keys.every((k) => Object.hasOwn(value, k))
  )
    throw new HttpError(400, "invalid_request", "Invalid Home Assistant request fields.");
  return value as Record<string, unknown>;
}

export class HomeAssistantTasks {
  private readonly tasks: LocalOperatorDeviceTasks;
  private readonly adapter: HomeAssistantAdapter;
  private readonly config: ReturnType<typeof readHomeAssistantConfiguration>;

  constructor(
    path: string,
    private readonly broker: DeviceCapabilityBroker,
    secretBroker?: DeviceSecretBrokerV1,
  ) {
    this.config = readHomeAssistantConfiguration(path, secretBroker);
    this.tasks = new LocalOperatorDeviceTasks(broker, scope, "ha", "Home Assistant");
    const store = broker.store;
    this.adapter = new HomeAssistantAdapter({
      baseUrl: this.config.baseUrl,
      token: this.config.token,
      now: broker.now,
      authorizeRequest: (request, entity, phase) => {
        if (
          request.targetDeviceId !== this.adapter.deviceId ||
          !this.config.entities.has(entity) ||
          (request.capabilityId === actions.turn_on || request.capabilityId === actions.turn_off
            ? !entity.startsWith("input_boolean.")
            : request.capabilityId === actions.reload_integration
              ? !this.config.reloadEntities.has(entity)
              : request.capabilityId === actions.re_enable_automation
                ? !this.config.automationEntities.has(entity)
                : false) ||
          !this.tasks.permits(request, phase)
        ) {
          throw new HomeAssistantAdapterError(
            "permission_denied",
            "Home Assistant action is outside the current local authorization.",
          );
        }
      },
      recordState: (request, entity, state, phase) => {
        const at = broker.now();
        const id =
          "ha-state:" +
          createHash("sha256")
            .update(JSON.stringify([request.taskId, request.actionId, phase]))
            .digest("hex");
        store.appendObservation(
          request.taskId,
          {
            id,
            subjectId: request.targetDeviceId,
            source: actions.read,
            value: { entityId: entity, state },
            observedAt: at,
            receivedAt: at,
            freshnessUntil: devicePlaybookEvidenceExpiry(actions.read, at, request.approval?.expiresAt ?? at),
            quality: "good",
            provenance: [request.capabilitySnapshotId, request.actionId, phase],
            redactionClass: "sensitive",
          },
          at,
        );
        return id;
      },
    });
    broker.registerAdapter(this.adapter);
  }

  diagnose(input: unknown) {
    return diagnoseLocalDevice(this.broker, scope, HOME_ASSISTANT_OFFLINE_PLAYBOOK_V1, input, { deviceId: this.adapter.deviceId, entities: this.config.entities });
  }

  async discover() {
    const { profile, snapshot } = await this.tasks.discover(this.adapter, this.config.baseUrl);
    return {
      deviceId: profile.device.id,
      label: profile.device.displayName,
      version: profile.device.firmwareVersion,
      connectionRevision: snapshot.connectionRevision,
      snapshotId: snapshot.snapshotId,
      expiresAt: snapshot.freshnessUntil,
      entities: [...this.config.entities],
      capabilities: snapshot.capabilities.map((c) => c.id),
    };
  }

  prepare(body: unknown) {
    const { requestId, entityId, action, connectionRevision } = fields(body, [
      "requestId",
      "entityId",
      "action",
      "connectionRevision",
    ]);
    if (
      typeof connectionRevision !== "string" ||
      connectionRevision.length > 128 ||
      typeof requestId !== "string" ||
      !/^[a-zA-Z0-9_-]{1,96}$/.test(requestId) ||
      typeof entityId !== "string" ||
      !this.config.entities.has(entityId) ||
      typeof action !== "string" ||
      !Object.hasOwn(actions, action) ||
      (action === "turn_on" || action === "turn_off") && !entityId.startsWith("input_boolean.")
      || action === "reload_integration" && !this.config.reloadEntities.has(entityId)
      || action === "re_enable_automation" && !this.config.automationEntities.has(entityId)
    ) {
      throw new HttpError(400, "invalid_request", "Select an enrolled entity and an allowed Home Assistant action.");
    }
    return this.tasks.prepare({
      requestId,
      deviceId: this.adapter.deviceId,
      connectionRevision,
      capabilityId: actions[action as keyof typeof actions],
      normalizedInput: action === "read" ? { entityId }
        : action === "reload_integration" || action === "re_enable_automation" ? { entityId }
          : { domain: "input_boolean", entityId },
      ...(action !== "read" && { expectedVerification: { entityId, state: action === "turn_on" ? "on" : action === "turn_off" ? "off" : action === "reload_integration" ? "available" : "on" } }),
      readOnly: action === "read",
    });
  }

  get(taskId: string) {
    return this.tasks.get(taskId, this.adapter.deviceId);
  }

  approve(taskId: string, body: unknown) {
    return this.tasks.approve(taskId, body, this.adapter.deviceId);
  }
}
