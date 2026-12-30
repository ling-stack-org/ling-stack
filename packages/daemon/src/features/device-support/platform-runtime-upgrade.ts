import type {
  DeviceLifecycleHealthRecordV1,
  DeviceResourceDeliveryRecordV1,
  DeviceRuntimeUpgradeRecordV1,
} from "@ling-stack/contracts";
import {
  DeviceResourceDeliveryError,
  DeviceResourceDeliveryManager,
  DeviceRuntimeUpgradeError,
  type DeviceResourceChannelExecutorV1,
  type DeviceRuntimeUpgradeTarget,
} from "@ling-stack/core";

/**
 * Platform-owned broker for a runtime package. The broker is responsible for
 * the native installation and health observation, while Core owns the signed
 * delivery journal and lifecycle compare-and-swap.
 */
export interface DevicePlatformRuntimeBrokerV1 {
  readonly runtimeId: string;
  readonly runtimeKind: "mobile" | "pc" | "edge" | "target";
  readonly platform: "any" | "pc" | "mobile" | "edge" | "target" | "ios" | "android" | "macos" | "windows" | "linux";
  readonly channel: "mobile_app" | "pc_runtime" | "edge_runtime" | "target_maintenance";
  readonly executor: DeviceResourceChannelExecutorV1;
  /** Read the running native package after a channel operation. */
  readHealth(input: {
    readonly phase: "target" | "source";
    readonly upgrade: DeviceRuntimeUpgradeRecordV1;
    readonly delivery: DeviceResourceDeliveryRecordV1;
  }): DeviceLifecycleHealthRecordV1 | Promise<DeviceLifecycleHealthRecordV1>;
}

export interface DevicePlatformRuntimeUpgradeTargetOptionsV1 {
  readonly deliveries: DeviceResourceDeliveryManager;
  readonly broker: DevicePlatformRuntimeBrokerV1;
}

/**
 * Binds a signed resource delivery to a platform runtime upgrade. No package
 * installation or lifecycle mutation is performed until the channel returns a
 * matching readback receipt and the broker reports the expected health.
 */
export function createPlatformRuntimeUpgradeTarget(
  options: DevicePlatformRuntimeUpgradeTargetOptionsV1,
): DeviceRuntimeUpgradeTarget {
  const { deliveries, broker } = options;

  return {
    async apply({ upgrade }) {
      const delivery = requireTargetDelivery(upgrade);
      await deliveries.verifyActiveThroughChannel(delivery.deliveryId, broker.executor);
      await broker.readHealth({ phase: "target", upgrade, delivery });
    },

    async verify({ upgrade }) {
      const delivery = requireTargetDelivery(upgrade);
      await deliveries.verifyActiveThroughChannel(delivery.deliveryId, broker.executor);
      return broker.readHealth({ phase: "target", upgrade, delivery });
    },

    async rollback({ upgrade }) {
      const delivery = requireTargetDelivery(upgrade, ["active", "rolled_back"]);
      // The channel may have committed before the lifecycle journal received the final health report.
      if (delivery.state === "active") {
        try {
          await deliveries.rollbackThroughChannel(delivery.deliveryId, broker.executor);
        } catch (error) {
          if (error instanceof DeviceResourceDeliveryError && error.code === "invalid_transition") {
            throw new DeviceRuntimeUpgradeError("rollback_failed", error.message, "not_applied", { cause: error });
          }
          throw new DeviceRuntimeUpgradeError("rollback_failed", errorMessage(error), "unknown", { cause: error });
        }
      }
      const source = findSourceDelivery(upgrade, deliveries.list(), broker);
      if (!source) {
        throw new DeviceRuntimeUpgradeError(
          "rollback_failed",
          "native runtime rollback committed without an active signed source delivery",
          "unknown",
        );
      }
      await verifySourceReadback(upgrade, source);
    },
  };

  async function verifySourceReadback(
    upgrade: DeviceRuntimeUpgradeRecordV1,
    source: DeviceResourceDeliveryRecordV1,
  ): Promise<void> {
    try {
      const activeBefore = deliveries.readActive(source.deliveryId);
      if (!activeBefore || activeBefore.artifactDigest !== source.artifactDigest
        || activeBefore.revision !== source.revision) {
        throw new Error("native runtime rollback source is no longer the current trusted active delivery");
      }
      await deliveries.verifyActiveThroughChannel(activeBefore.deliveryId, broker.executor);
      const health = await broker.readHealth({ phase: "source", upgrade, delivery: activeBefore });
      const activeAfter = deliveries.readActive(source.deliveryId);
      if (!activeAfter || activeAfter.artifactDigest !== activeBefore.artifactDigest
        || activeAfter.revision !== activeBefore.revision) {
        throw new Error("native runtime rollback source changed during health readback");
      }
      if (health.runtimeVersion !== upgrade.sourceHealth.runtimeVersion
        || health.adapterVersion !== upgrade.sourceProfile.adapterVersion
        || health.state !== "healthy"
        || health.quality !== "good") {
        throw new Error("native runtime rollback readback did not match the source health");
      }
    } catch (error) {
      if (error instanceof DeviceRuntimeUpgradeError && error.outcome === "unknown") throw error;
      throw new DeviceRuntimeUpgradeError(
        "rollback_failed",
        `native runtime rollback final readback failed: ${errorMessage(error)}`,
        "unknown",
        { cause: error },
      );
    }
  }

  function requireTargetDelivery(
    upgrade: DeviceRuntimeUpgradeRecordV1,
    allowedStates: readonly DeviceResourceDeliveryRecordV1["state"][] = ["active"],
  ): DeviceResourceDeliveryRecordV1 {
    const deliveryId = upgrade.resourceDeliveryId;
    if (!deliveryId) {
      throw new DeviceRuntimeUpgradeError("invalid_plan", "native runtime upgrade requires a signed resource delivery");
    }
    const delivery = deliveries.read(deliveryId);
    if (!delivery || !allowedStates.includes(delivery.state)) {
      throw new DeviceRuntimeUpgradeError("invalid_plan", "native runtime upgrade resource is not active");
    }
    if (delivery.binding.runtimeId !== broker.runtimeId
      || delivery.binding.runtimeKind !== broker.runtimeKind
      || delivery.binding.platform !== broker.platform
      || delivery.binding.channel !== broker.channel
      || (delivery.binding.targetId !== undefined && delivery.binding.targetId !== upgrade.deviceId)
      || upgrade.binding.runtimeId !== broker.runtimeId
      || upgrade.binding.runtimeKind !== broker.runtimeKind
      || upgrade.binding.routeRevision !== delivery.artifactDigest
      || delivery.resourceId !== upgrade.targetProfile.profileId
      || delivery.revision !== upgrade.targetProfile.revision
      || !["adapter", "transport", "codec", "edge_package"].includes(delivery.manifest.kind)) {
      throw new DeviceRuntimeUpgradeError("invalid_plan", "native runtime delivery does not match the broker and target profile");
    }
    return delivery;
  }
}

function errorMessage(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, 1024);
}

function findSourceDelivery(
  upgrade: DeviceRuntimeUpgradeRecordV1,
  deliveries: readonly DeviceResourceDeliveryRecordV1[],
  broker: DevicePlatformRuntimeBrokerV1,
): DeviceResourceDeliveryRecordV1 | undefined {
  return deliveries.find(delivery => delivery.state === "active"
    && delivery.resourceId === upgrade.sourceProfile.profileId
    && delivery.revision === upgrade.sourceProfile.revision
    && delivery.binding.runtimeId === broker.runtimeId
    && delivery.binding.runtimeKind === broker.runtimeKind
    && delivery.binding.platform === broker.platform
    && delivery.binding.channel === broker.channel
    && (delivery.binding.targetId === undefined || delivery.binding.targetId === upgrade.deviceId));
}
