import type { IncomingMessage, ServerResponse } from "node:http";
import { HomeAssistantAdapterError } from "@ling-stack/core";
import { handleLocalOperatorDeviceRoute } from "./local-operator-device-route.js";
import { writeJson } from "../../shared/response.js";
import type { HomeAssistantTasks } from "./home-assistant-tasks.js";

export async function handleHomeAssistantRoute(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  manager?: HomeAssistantTasks,
): Promise<boolean> {
  try {
    return await handleLocalOperatorDeviceRoute(request, response, url, "home-assistant", manager);
  } catch (error) {
    if (error instanceof HomeAssistantAdapterError)
      writeJson(response, 409, { error: error.code, message: error.message });
    else if (
      error instanceof TypeError ||
      error instanceof SyntaxError ||
      (error instanceof DOMException && error.name === "TimeoutError")
    ) {
      writeJson(response, 502, {
        error: "service_unavailable",
        message: "Home Assistant could not complete the request.",
      });
    } else throw error;
    return true;
  }
}
