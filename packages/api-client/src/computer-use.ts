import type { ComputerObservationSnapshot, ComputerUseCommandResponse } from "@ling-stack/contracts";

export interface ComputerUseWaitOptions {
  readonly timeoutMs?: number;
  readonly pollMs?: number;
  readonly query?: string;
  readonly enabled?: boolean;
  readonly windowTitle?: string;
  readonly revision?: number;
  readonly maxElements?: number;
  readonly signal?: AbortSignal;
}

export interface ComputerUseWaitResult {
  readonly response: ComputerUseCommandResponse;
  readonly attempts: number;
  readonly elapsedMs: number;
}

export interface ComputerUseCommandClient {
  runComputerUseCommand(
    cwd: string,
    command: "get-app-state",
    input?: Record<string, unknown>,
  ): Promise<ComputerUseCommandResponse>;
}

/** Polls only bounded observations. It never retries a mutation or retains provider data. */
export async function waitForComputerUseObservation(
  client: ComputerUseCommandClient,
  cwd: string,
  options: ComputerUseWaitOptions = {},
): Promise<ComputerUseWaitResult> {
  const timeoutMs = boundedInteger(options.timeoutMs ?? 10_000, 1, 120_000);
  const pollMs = boundedInteger(options.pollMs ?? 250, 25, 5_000);
  const deadline = Date.now() + timeoutMs;
  let attempts = 0;
  let response: ComputerUseCommandResponse | undefined;
  while (Date.now() <= deadline) {
    options.signal?.throwIfAborted();
    attempts += 1;
    response = await client.runComputerUseCommand(cwd, "get-app-state", {
      ...(options.query === undefined ? {} : { query: options.query }),
      ...(options.enabled === undefined ? {} : { enabled: options.enabled }),
      ...(options.windowTitle === undefined ? {} : { window_title: options.windowTitle }),
      ...(options.revision === undefined ? {} : { revision: options.revision }),
      ...(options.maxElements === undefined ? {} : { max_elements: boundedInteger(options.maxElements, 1, 512) }),
    });
    if (matchesObservation(response.snapshot, options)) {
      return { response, attempts, elapsedMs: Date.now() - (deadline - timeoutMs) };
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    await delay(Math.min(pollMs, remaining), options.signal);
  }
  throw new Error(`computer_use_wait_timeout:${attempts}`);
}

function matchesObservation(snapshot: ComputerObservationSnapshot | undefined, options: ComputerUseWaitOptions): boolean {
  if (!snapshot) return false;
  if (options.revision !== undefined && snapshot.revision < options.revision) return false;
  if (options.windowTitle !== undefined && !snapshot.tree.includes(options.windowTitle)) return false;
  if (options.enabled !== undefined) {
    const hasDisabled = (snapshot.disabledElementIndexes?.length ?? 0) > 0;
    if (options.enabled === true && hasDisabled) return false;
    if (options.enabled === false && !hasDisabled) return false;
  }
  if (options.query !== undefined && !snapshot.tree.toLocaleLowerCase().includes(options.query.toLocaleLowerCase())) return false;
  return true;
}

function boundedInteger(value: number, min: number, max: number): number {
  if (!Number.isSafeInteger(value)) throw new Error("computer_use_wait_invalid_number");
  return Math.min(max, Math.max(min, value));
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => { clearTimeout(timer); reject(signal.reason); }, { once: true });
  });
}
