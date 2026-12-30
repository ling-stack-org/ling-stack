import { resolve, relative } from "node:path";
import type {
  DeveloperArtifactPinV1,
  DeveloperSessionHostProjectV1,
} from "@ling-stack/contracts";
import type { DeveloperAndroidAdbProject, DeveloperIosSimulatorProject } from "@ling-stack/core";
import type { DeveloperSessionNativeTools } from "./developer-session-native.js";
import type { DeveloperSessionHostBridgeController } from "./developer-session-host-bridge-controller.js";

export function createDesktopDeveloperSessionNativeTools(input: {
  readonly workspaceRoot: string;
  readonly bridge: DeveloperSessionHostBridgeController;
}): DeveloperSessionNativeTools {
  const workspaceRoot = resolve(input.workspaceRoot);
  const authorize = async (project: DeveloperAndroidAdbProject | DeveloperIosSimulatorProject): Promise<boolean> => {
    assertWorkspace(project.workspaceId, workspaceRoot);
    if (project.sessionId.length === 0) return false;
    if ("artifactPath" in project) assertInside(workspaceRoot, project.artifactPath);
    if ("projectDirectory" in project) assertInside(workspaceRoot, project.projectDirectory);
    return await input.bridge.request({ operation: "authorize_project", project: toHostProject(project) });
  };
  const approve = async (project: DeveloperAndroidAdbProject | DeveloperIosSimulatorProject, artifact: DeveloperArtifactPinV1): Promise<boolean> => {
    assertWorkspace(project.workspaceId, workspaceRoot);
    if ("artifactPath" in project) assertInside(workspaceRoot, project.artifactPath);
    if ("projectDirectory" in project) assertInside(workspaceRoot, project.projectDirectory);
    return await input.bridge.request({ operation: "approve_artifact", project: toHostProject(project), artifact });
  };
  return {
    androidAdb: {
      authorizeProject: authorize,
      approveArtifact: approve,
    },
    iosSimulator: {
      authorizeProject: authorize,
      approveArtifact: approve,
    },
  };
}

function toHostProject(project: DeveloperAndroidAdbProject | DeveloperIosSimulatorProject): DeveloperSessionHostProjectV1 {
  if ("artifactPath" in project) {
    return {
      kind: "android-adb", sessionId: project.sessionId, ownerId: project.ownerId, workspaceId: project.workspaceId,
      target: project.target, expiresAt: project.expiresAt, expectedTestValue: project.expectedTestValue,
      packageIdentity: project.packageIdentity, artifactPath: project.artifactPath, launchActivity: project.launchActivity,
    };
  }
  return {
    kind: "ios-simulator", sessionId: project.sessionId, ownerId: project.ownerId, workspaceId: project.workspaceId,
    target: project.target, expiresAt: project.expiresAt, expectedTestValue: project.expectedTestValue,
    packageIdentity: project.packageIdentity, projectDirectory: project.projectDirectory, sourceSha256: project.sourceSha256,
  };
}

function assertWorkspace(value: string, expected: string): void {
  if (resolve(value) !== expected) throw new Error("developer_session_workspace_mismatch");
}
function assertInside(root: string, path: string): void {
  const resolved = resolve(path);
  const rel = relative(root, resolved);
  if (!rel || rel.startsWith("..") || rel.includes("/../") || rel.includes("\\..\\") || resolve(root, rel) !== resolved) {
    throw new Error("developer_session_path_outside_workspace");
  }
}
