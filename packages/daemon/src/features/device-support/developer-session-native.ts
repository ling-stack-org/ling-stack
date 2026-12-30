import type { DeveloperArtifactPinV1, DeveloperDeviceSessionV1 } from "@ling-stack/contracts";
import {
  runDeveloperAndroidAdbProject,
  runDeveloperIosSimulatorProject,
  type DeveloperAndroidAdbProject,
  type DeveloperDeviceSessionManager,
  type DeveloperIosSimulatorProject,
} from "@ling-stack/core";

import { HttpError } from "../../errors.js";
import type { DeveloperSessionNativeExecutorRegistry } from "./developer-session-routes.js";

interface NativeTool<Project> {
  /** Check the host's trusted project path, owner, workspace and target before reading or compiling files. */
  readonly authorizeProject: (project: Project) => Promise<boolean>;
  /** Obtain approval for the exact digest produced by Core before installation. */
  readonly approveArtifact: (project: Project, artifact: DeveloperArtifactPinV1) => Promise<boolean>;
  /** Only the host can replace Core's fixed native tool. */
  readonly tool?: (args: readonly string[], directory: string) => Promise<string>;
}

export interface DeveloperSessionNativeTools {
  readonly androidAdb?: NativeTool<DeveloperAndroidAdbProject>;
  readonly iosSimulator?: NativeTool<DeveloperIosSimulatorProject>;
}

function compose<Project extends DeveloperAndroidAdbProject | DeveloperIosSimulatorProject>(
  selected: NativeTool<Project> | undefined,
  run: (manager: DeveloperDeviceSessionManager, project: Project, approve: NativeTool<Project>["approveArtifact"],
    tool?: NativeTool<Project>["tool"]) => Promise<DeveloperDeviceSessionV1>,
) {
  if (!selected) return undefined;
  const { authorizeProject, approveArtifact, tool } = selected;
  if (typeof authorizeProject !== "function" || typeof approveArtifact !== "function"
    || (tool !== undefined && typeof tool !== "function")) return undefined;

  return async (manager: DeveloperDeviceSessionManager, request: Project) => {
    const project = structuredClone(request);
    if (!(Date.parse(project.expiresAt) > Date.now()) || await authorizeProject(structuredClone(project)) !== true) {
      throw new HttpError(403, "authorization_expired", "The host did not authorize this developer project.");
    }
    return run(manager, project, approveArtifact, tool);
  };
}

export function createDeveloperSessionNativeExecutors(
  tools?: DeveloperSessionNativeTools,
): DeveloperSessionNativeExecutorRegistry | undefined {
  const androidAdb = compose(tools?.androidAdb, runDeveloperAndroidAdbProject);
  const iosSimulator = compose(tools?.iosSimulator, runDeveloperIosSimulatorProject);
  return androidAdb || iosSimulator ? { androidAdb, iosSimulator } : undefined;
}
