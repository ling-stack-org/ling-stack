import {
  deviceResourceArtifactDigestV1,
  type DeviceResourceChannelActivationInputV1,
  type DeviceResourceChannelExecutorV1,
  type DeviceResourceChannelVerificationV1,
} from "@ling-stack/core";
import type {
  DeviceResourceDeliveryChannelV1,
  DeviceResourceDeliveryRecordV1,
  DeviceResourceDeliveryRuntimeKindV1,
} from "@ling-stack/contracts";
import type { DeviceResourcePlatformV1 } from "@ling-stack/contracts";

import type { DeviceResourceChannelExecutorRegistry } from "./device-resource-routes.js";

/**
 * Minimal public input exposed to a platform package driver.
 *
 * The projection deliberately contains no endpoint, credential, token, or
 * private-key fields. The driver owns the native install/verification action.
 */
export interface InjectedPlatformResourceChannelRequestV1 {
  readonly deliveryId: string;
  readonly runtimeId: string;
  readonly runtimeKind: Extract<DeviceResourceDeliveryRuntimeKindV1, "mobile" | "pc">;
  readonly platform: DeviceResourcePlatformV1;
  readonly channel: Extract<DeviceResourceDeliveryChannelV1, "mobile_app" | "pc_runtime">;
  readonly resourceId: string;
  readonly revision: string;
  readonly artifactDigest: string;
  readonly targetId?: string;
  readonly artifactBytes: Uint8Array;
}

export interface InjectedPlatformResourceChannelDriverV1 {
  install(request: InjectedPlatformResourceChannelRequestV1): void | Promise<void>;
  verify(request: InjectedPlatformResourceChannelRequestV1): void | Promise<void>;
  rollback(request: InjectedPlatformResourceChannelRequestV1): void | Promise<void>;
  abort?(request: InjectedPlatformResourceChannelRequestV1): void | Promise<void>;
}

export interface InjectedPlatformResourceChannelConfigV1 {
  readonly runtimeId: string;
  readonly runtimeKind: Extract<DeviceResourceDeliveryRuntimeKindV1, "mobile" | "pc">;
  readonly platform: DeviceResourcePlatformV1;
  readonly channel: Extract<DeviceResourceDeliveryChannelV1, "mobile_app" | "pc_runtime">;
  readonly targetId?: string;
  readonly driver: InjectedPlatformResourceChannelDriverV1;
}

/**
 * Compose a platform-owned resource channel while keeping native execution
 * injected. This proves the binding and delivery boundary only. It is not a
 * native Mobile or PC implementation and must be replaced by the owning
 * packaged runtime before release acceptance.
 */
export function createInjectedPlatformResourceChannel(
  config: unknown,
): DeviceResourceChannelExecutorRegistry {
  const binding = parseConfig(config);
  const executor: DeviceResourceChannelExecutorV1 = {
    activate: input => binding.driver.install(toRequest(input)),
    verify: async input => {
      const request = toRequest(input);
      await binding.driver.verify(request);
      return verificationFor(input.delivery);
    },
    rollback: input => binding.driver.rollback(toRequest(input)),
    abortActivation: input => binding.driver.abort?.(toRequest(input)),
  };
  return {
    get: (runtimeId, runtimeKind) => runtimeId === binding.runtimeId && runtimeKind === binding.runtimeKind
      ? executor
      : undefined,
  };

  function toRequest(input: DeviceResourceChannelActivationInputV1): InjectedPlatformResourceChannelRequestV1 {
    const delivery = input.delivery;
    assertDeliveryBinding(delivery, binding);
    const artifactBytes = input.artifactBytes.slice();
    if (deviceResourceArtifactDigestV1(artifactBytes) !== delivery.artifactDigest) {
      throw new Error("platform resource artifact digest does not match the delivery");
    }
    return {
      deliveryId: delivery.deliveryId,
      runtimeId: delivery.binding.runtimeId,
      runtimeKind: binding.runtimeKind,
      platform: binding.platform,
      channel: binding.channel,
      resourceId: delivery.resourceId,
      revision: delivery.revision,
      artifactDigest: delivery.artifactDigest,
      ...(delivery.binding.targetId === undefined ? {} : { targetId: delivery.binding.targetId }),
      artifactBytes,
    };
  }
}

type ParsedConfig = InjectedPlatformResourceChannelConfigV1;

function parseConfig(value: unknown): ParsedConfig {
  if (!isRecord(value) || !hasOnlyKeys(value, ["runtimeId", "runtimeKind", "platform", "channel", "targetId", "driver"])) {
    throw new Error("Invalid injected platform resource channel binding");
  }
  const runtimeId = value.runtimeId;
  const runtimeKind = value.runtimeKind;
  const platform = value.platform;
  const channel = value.channel;
  const driver = value.driver;
  if (!isBoundedString(runtimeId, 256)
    || (runtimeKind !== "mobile" && runtimeKind !== "pc")
    || !isPlatform(platform)
    || (channel !== "mobile_app" && channel !== "pc_runtime")
    || !isRecord(driver)
    || !hasOnlyKeys(driver, ["install", "verify", "rollback", "abort"])
    || typeof driver.install !== "function"
    || typeof driver.verify !== "function"
    || typeof driver.rollback !== "function"
    || (driver.abort !== undefined && typeof driver.abort !== "function")
    || (value.targetId !== undefined && !isBoundedString(value.targetId, 256))) {
    throw new Error("Injected platform resource channel binding is invalid");
  }
  if ((channel === "mobile_app" && runtimeKind !== "mobile") || (channel === "pc_runtime" && runtimeKind !== "pc")) {
    throw new Error("Injected platform resource channel does not match the runtime kind");
  }
  if (!platformMatchesRuntime(platform, runtimeKind)) {
    throw new Error("Injected platform resource channel does not match the runtime platform");
  }
  return {
    runtimeId,
    runtimeKind,
    platform,
    channel,
    ...(value.targetId === undefined ? {} : { targetId: value.targetId }),
    driver: driver as unknown as InjectedPlatformResourceChannelDriverV1,
  };
}

function assertDeliveryBinding(
  delivery: DeviceResourceDeliveryRecordV1,
  binding: ParsedConfig,
): void {
  if (delivery.binding.runtimeId !== binding.runtimeId
    || delivery.binding.runtimeKind !== binding.runtimeKind
    || delivery.binding.platform !== binding.platform
    || delivery.binding.channel !== binding.channel
    || delivery.binding.targetId !== binding.targetId) {
    throw new Error("platform resource delivery binding does not match the channel");
  }
}

function verificationFor(delivery: DeviceResourceDeliveryRecordV1): DeviceResourceChannelVerificationV1 {
  return {
    verified: true,
    runtimeId: delivery.binding.runtimeId,
    runtimeKind: delivery.binding.runtimeKind,
    resourceId: delivery.resourceId,
    revision: delivery.revision,
    artifactDigest: delivery.artifactDigest,
  };
}

function platformMatchesRuntime(
  platform: DeviceResourcePlatformV1,
  runtimeKind: ParsedConfig["runtimeKind"],
): boolean {
  if (platform === "any") return true;
  if (runtimeKind === "mobile") return platform === "mobile" || platform === "ios" || platform === "android";
  return platform === "pc" || platform === "macos" || platform === "windows" || platform === "linux";
}

function isPlatform(value: unknown): value is DeviceResourcePlatformV1 {
  return value === "any" || value === "pc" || value === "mobile" || value === "edge" || value === "target"
    || value === "ios" || value === "android" || value === "macos" || value === "windows" || value === "linux";
}

function isBoundedString(value: unknown, maxLength: number): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= maxLength;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  const keys = new Set(allowed);
  return Object.keys(value).every(key => keys.has(key));
}
