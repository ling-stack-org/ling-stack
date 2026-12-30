import { parseArgs } from "node:util";
import { DeviceEventPeerSenderError, sendDeviceEventPeerPage } from "./features/device-support/device-event-peer-sender.js";

const usage = `ling-stack-daemon device-event-peer send --config FILE`;

export async function runDeviceEventPeerCli(): Promise<void> {
  const [command, ...args] = process.argv.slice(3);
  if (command === "--help" || command === "-h") { console.log(usage); return; }
  try {
    const { values } = parseArgs({ args, strict: true, options: { config: { type: "string", multiple: true } } });
    if (command !== "send" || !values.config || values.config.length !== 1) throw new DeviceEventPeerSenderError("invalid_configuration", usage);
    console.log(JSON.stringify(await sendDeviceEventPeerPage(values.config[0]!)));
  } catch (error) {
    if (error instanceof DeviceEventPeerSenderError) console.error(error.message);
    else console.error("Check the device event peer command and private configuration.");
    process.exitCode = 1;
  }
}
