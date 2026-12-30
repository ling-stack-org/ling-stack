import { parseArgs } from "node:util";
import { DeviceTaskGraphReceiptReplicationTransportError } from "@ling-stack/core";
import { EdgeGraphReceiptSenderError, sendEdgeGraphReceipts } from "./features/device-support/edge-graph-receipt-sender.js";

const usage = `ling-stack-daemon edge-graph-receipts send --config FILE --action-id ID
ling-stack-daemon edge-graph-receipts flush --config FILE`;

export async function runEdgeGraphReceiptCli(): Promise<void> {
  const [command, ...args] = process.argv.slice(3);
  if (command === "--help" || command === "-h") {
    console.log(usage);
    return;
  }
  try {
    const { values } = parseArgs({ args, strict: true, options: {
      config: { type: "string", multiple: true }, "action-id": { type: "string", multiple: true },
    } });
    const actions = values["action-id"] ?? [];
    if (!values.config || values.config.length !== 1 || (command !== "send" && command !== "flush")
      || (command === "send" ? actions.length !== 1 || !actions[0]?.trim() || actions[0].length > 256 : actions.length !== 0)) {
      throw new EdgeGraphReceiptSenderError(usage);
    }
    const result = await sendEdgeGraphReceipts(values.config[0]!, actions[0]);
    console.log(JSON.stringify(result));
  } catch (error) {
    // JSON, crypto and HTTP errors may quote credential material or configuration values.
    const cause = error instanceof DeviceTaskGraphReceiptReplicationTransportError ? error.cause : error;
    if (cause instanceof EdgeGraphReceiptSenderError) console.error(cause.message);
    else if (error instanceof DeviceTaskGraphReceiptReplicationTransportError && error.code === "delivery_failed") {
      console.error("Edge receipt delivery failed. Retry pending receipts with flush.");
    } else console.error("Check the command, private sender configuration and local Edge journals.");
    process.exitCode = 1;
  }
}
