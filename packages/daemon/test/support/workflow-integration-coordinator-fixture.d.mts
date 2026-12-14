import type { TestContext, TestOptions } from "node:test";
import type { WorkflowAdmissionFixture } from "../../../core/test/support/workflow-step-admission-fixture.mjs";
import type { coordinateWorkflowIntegration } from "../../dist/features/channels/workflow-integration-coordinator.js";

export const nativeGit: TestOptions;
export function now(): string;

export function workflowIntegrationCoordinatorFixture(
  t: TestContext,
  options?: {
    readonly stage?: "running" | "terminal" | "captured" | "succeeded";
    readonly mode?: "candidate_only" | "apply_to_target";
    readonly isolatedProfile?: boolean;
  },
): Promise<WorkflowAdmissionFixture & {
  readonly runId: string;
  readonly roundId: string;
  coordinate(): ReturnType<typeof coordinateWorkflowIntegration>;
}>;
