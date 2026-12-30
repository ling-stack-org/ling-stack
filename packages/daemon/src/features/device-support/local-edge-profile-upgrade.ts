import type {
  DeviceLifecycleHealthRecordV1,
  DeviceProfileV1,
  DeviceResourceDeliveryRecordV1,
  DeviceRuntimeProfileV1,
  DeviceRuntimeUpgradeRecordV1,
  EdgeRuntimeRecordV1,
} from "@ling-stack/contracts";
import {
  DeviceRuntimeUpgradeError,
  type DeviceLifecycleManager,
  type DeviceResourceChannelExecutorV1,
  type DeviceResourceDeliveryManager,
  type DeviceRuntimeUpgradeTarget,
} from "@ling-stack/core";

interface InstalledProfiles {
  readonly executor: DeviceResourceChannelExecutorV1;
  readActive(delivery: DeviceResourceDeliveryRecordV1): Promise<DeviceProfileV1>;
  readPrevious(delivery: DeviceResourceDeliveryRecordV1): Promise<{ deliveryId: string; profile: DeviceProfileV1 }>;
  enrolled(): EdgeRuntimeRecordV1;
}

/** Adopts data profiles already installed on the enrolled local Edge. */
export function createLocalEdgeProfileUpgrade(
  deliveryManager: DeviceResourceDeliveryManager, lifecycle: DeviceLifecycleManager, installed: InstalledProfiles,
): DeviceRuntimeUpgradeTarget {
  function deliveryFor(upgrade: DeviceRuntimeUpgradeRecordV1) {
    const { identity } = installed.enrolled();
    const device = lifecycle.assertDispatchable(upgrade.deviceId);
    const delivery = upgrade.resourceDeliveryId && deliveryManager.read(upgrade.resourceDeliveryId);
    if (!delivery || delivery.binding.runtimeId !== identity.runtimeId || delivery.binding.channel !== "edge_runtime"
      || identity.ownerScope !== upgrade.ownerScope || identity.runtimeId !== upgrade.deviceId
      || upgrade.binding.routeRevision !== delivery.artifactDigest || identity.publicKeyFingerprint !== device.credential.fingerprint
      || upgrade.targetRuntimeVersion !== identity.runtimeVersion || delivery.manifest.kind !== "profile"
      || delivery.resourceId !== upgrade.targetProfile.profileId || delivery.revision !== upgrade.targetProfile.revision
      || upgrade.sourceProfile.profileId !== delivery.resourceId) {
      throw new DeviceRuntimeUpgradeError("invalid_plan", "Upgrade does not match the enrolled Edge, its active credential and signed profile route.");
    }
    return delivery;
  }

  function checkProfile(profile: DeviceProfileV1, expected: DeviceRuntimeProfileV1) {
    if (expected.revision !== profile.profileRevision || expected.adapterId !== profile.adapterId
      || expected.adapterVersion !== profile.adapterVersion || expected.protocolProfileId !== undefined
      || (expected.firmwareRange !== undefined && !profile.supportedFirmwareRanges?.includes(expected.firmwareRange))) {
      throw new DeviceRuntimeUpgradeError("verification_failed", "Installed Edge profile differs from the selected lifecycle revision.");
    }
  }

  async function readSource(upgrade: DeviceRuntimeUpgradeRecordV1, id: string) {
    const active = deliveryManager.readActive(id);
    if (!active || active.binding.runtimeId !== upgrade.binding.runtimeId || active.resourceId !== upgrade.sourceProfile.profileId) {
      throw new DeviceRuntimeUpgradeError("rollback_failed", "Edge source profile is not the current verified resource.");
    }
    checkProfile(await installed.readActive(active), upgrade.sourceProfile);
  }

  return {
    async apply({ upgrade }) {
      const delivery = deliveryFor(upgrade);
      const previous = await installed.readPrevious(delivery);
      checkProfile(previous.profile, upgrade.sourceProfile);
      checkProfile(await installed.readActive(delivery), upgrade.targetProfile);
    },
    async verify({ upgrade }): Promise<DeviceLifecycleHealthRecordV1> {
      const delivery = deliveryFor(upgrade);
      const profile = await installed.readActive(delivery);
      checkProfile(profile, upgrade.targetProfile);
      const { identity, health } = installed.enrolled();
      if (health.status !== "enrolled" && health.status !== "online") {
        throw new DeviceRuntimeUpgradeError("verification_failed", "Edge health does not confirm a healthy profile.");
      }
      return { state: "healthy", observedAt: new Date().toISOString(), quality: "good",
        runtimeVersion: identity.runtimeVersion, adapterVersion: profile.adapterVersion,
        compatibilityKey: JSON.stringify([identity.kind, identity.contractMajor, profile.adapterId]),
        ...(profile.device.firmwareVersion !== undefined && { firmwareVersion: profile.device.firmwareVersion }) };
    },
    async rollback({ upgrade }) {
      const delivery = deliveryFor(upgrade);
      // A process can stop after the channel committed and before the lifecycle journal observed its receipt.
      if (delivery.state === "rolled_back") {
        const source = deliveryManager.list().find(item => item.resourceId === upgrade.sourceProfile.profileId
          && item.revision === upgrade.sourceProfile.revision && item.binding.runtimeId === upgrade.binding.runtimeId
          && deliveryManager.readActive(item.deliveryId));
        if (!source) throw new DeviceRuntimeUpgradeError("rollback_failed", "Rolled-back Edge profile has no verified active predecessor.");
        await readSource(upgrade, source.deliveryId);
        return;
      }
      const previous = await installed.readPrevious(delivery);
      checkProfile(previous.profile, upgrade.sourceProfile);
      deliveryFor(upgrade);
      await deliveryManager.rollbackThroughChannel(delivery.deliveryId, installed.executor);
      try {
        await readSource(upgrade, previous.deliveryId);
      } catch (cause) {
        throw new DeviceRuntimeUpgradeError("rollback_failed", "Edge profile rollback committed without a verified final readback.", "unknown", { cause });
      }
    },
  };
}
