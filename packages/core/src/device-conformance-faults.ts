import {
  isDeviceConformanceFaultPlanV1,
  type DeviceConformanceFaultPhaseV1,
  type DeviceConformanceFaultPlanV1,
} from "@ling-stack/contracts";

export class DeviceConformanceFaultError extends Error {
  readonly code = "fault_injected" as const;

  constructor(readonly plan: DeviceConformanceFaultPlanV1) {
    super(plan.reason ?? `conformance fault injected: ${plan.fault} at ${plan.phase}`);
    this.name = "DeviceConformanceFaultError";
  }
}

/**
 * Supplies a deterministic, one-shot interruption point to a simulator or
 * native executor. The controller never produces a random fault and never
 * stores operation payloads; the executor remains responsible for releasing
 * its own resources before propagating the typed error.
 */
export class DeviceConformanceFaultController {
  readonly #plan: DeviceConformanceFaultPlanV1 | undefined;
  #triggered = false;

  constructor(plan?: DeviceConformanceFaultPlanV1) {
    if (plan !== undefined && !isDeviceConformanceFaultPlanV1(plan)) {
      throw new TypeError("conformance fault plan is invalid");
    }
    this.#plan = plan;
  }

  get plan(): DeviceConformanceFaultPlanV1 | undefined { return this.#plan; }
  get triggered(): boolean { return this.#triggered; }

  checkpoint(phase: DeviceConformanceFaultPhaseV1): void {
    if (this.#plan?.phase !== phase || this.#triggered) return;
    this.#triggered = true;
    throw new DeviceConformanceFaultError(this.#plan);
  }
}
