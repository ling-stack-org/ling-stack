import type { ComputerActionReceipt, ComputerObservationSnapshot } from "./computer-use-actions.js";

export const COMPUTER_USE_CLI_COMMANDS = [
  "capabilities", "list-apps", "list-windows", "get-app-state", "click", "set-value", "type-text",
  "press-key", "hotkey", "scroll", "drag", "wait",
] as const;

export type ComputerUseCliCommand = typeof COMPUTER_USE_CLI_COMMANDS[number];

export interface ComputerUseCapability {
  readonly command: ComputerUseCliCommand;
  readonly available: boolean;
  readonly reason?: string;
}

export interface ComputerUseCapabilitiesResponse {
  readonly cwd: string;
  readonly provider: "ready" | "unavailable" | "disabled";
  readonly providerMessage?: string;
  readonly capabilities: readonly ComputerUseCapability[];
  readonly maxElements: number;
}

export interface ComputerUseCommandResponse {
  readonly cwd: string;
  readonly command: ComputerUseCliCommand;
  readonly result?: unknown;
  readonly snapshot?: ComputerObservationSnapshot;
  readonly receipt?: ComputerActionReceipt;
}
