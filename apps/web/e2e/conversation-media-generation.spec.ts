import { readFile } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { installNormalWorkCellFixture, installTeammateWorkCellFixture } from "./support/conversation-work-cell-fixture";
import { mockDaemon } from "./support/mock-daemon";
import {
  createBaseState,
  createChatProvider,
  createMediaProvider,
  cwd,
  isRecord,
  type MockState,
} from "./support/mock-state";
import { openEngineeringChannel } from "./support/test-helpers";

const readyCheck = {
  ok: true,
  code: "ready",
  message: "Provider is reachable.",
  checkedAt: "2026-08-12T00:00:00.000Z",
};

test("model workbench always exposes independent chat, image, and video default uses", async ({ page }) => {
  await useEnglish(page);
  const state = createBaseState({ approvalStatus: "expired" });
  state.providers = [
    createChatProvider({ id: "chat_primary", displayName: "Primary Chat", model: "gpt-primary", lastCheck: readyCheck }),
    createChatProvider({ id: "chat_primary_duplicate", displayName: "Secondary Relay · gpt-primary", model: "gpt-primary", lastCheck: readyCheck }),
    createChatProvider({ id: "chat_secondary", displayName: "Secondary Chat", model: "gpt-secondary", lastCheck: readyCheck }),
    createChatProvider({ id: "chat_unchecked", displayName: "Unchecked Chat", model: "gpt-unchecked" }),
    createChatProvider({
      id: "chat_custom_imported",
      displayName: "gpt-5.6-luna · gemini-pro-agent",
      providerId: "custom-openai-compatible",
      model: "gemini-pro-agent",
      lastCheck: readyCheck,
    }),
    createMediaProvider({ id: "image_seedream", displayName: "Seedream Studio", lastCheck: readyCheck }),
    createMediaProvider({ id: "image_seedream_duplicate", displayName: "Backup Image · doubao-seedream-5-0-260128", lastCheck: readyCheck }),
    createMediaProvider({
      id: "image_custom_imported",
      kind: "openai-compatible",
      displayName: "gpt-5.6-luna · gpt-image-2",
      providerId: "custom-openai-compatible",
      model: "gpt-image-2",
      lastCheck: readyCheck,
    }),
    createMediaProvider({ id: "image_openai", kind: "openai", providerId: "openai", model: "gpt-image-1", displayName: "OpenAI Images", lastCheck: readyCheck }),
    createMediaProvider({
      id: "video_seedance",
      kind: "seedance",
      providerId: "seedance",
      model: "doubao-seedance-1-0-pro-250528",
      displayName: "Seedance Studio",
      capabilities: ["video_generate"],
      input: ["text"],
      lastCheck: readyCheck,
    }),
  ];
  installImageWorkflowTarget(state);
  state.workspaceSettings = {
    ...state.workspaceSettings,
    defaultProviderPresetId: "chat_primary",
  };
  await mockDaemon(page, state);
  await page.goto("/");
  await openModelWorkbench(page);

  const defaults = page.locator(".provider-default-purpose-bar");
  const chat = defaults.getByLabel("Chat");
  const image = defaults.getByLabel("Image");
  const video = defaults.getByLabel("Video");
  await expect(defaults).toBeVisible();
  await expect(defaults.getByText("Default uses", { exact: true })).toHaveCount(0);
  await expect(chat).toHaveValue("chat_primary");
  await expect(chat.locator('option[value="chat_unchecked"]')).toHaveCount(0);
  await expect(image.locator("option:checked")).toHaveText("Not configured");
  await expect(video.locator("option:checked")).toHaveText("doubao-seedance-1-0-pro-250528 · ark.cn-beijing.volces.com");
  await expect(image.locator("option")).toContainText([
    "Not configured",
    "doubao-seedream-5-0-260128",
    "gpt-image-2",
    "gpt-image-1",
    "Poster Flow",
  ]);
  await expect(chat.locator('option[value="chat_custom_imported"]')).toContainText("gemini-pro-agent");
  await expect(chat.locator('option[value="chat_primary"]')).toHaveText("gpt-primary · 127.0.0.1:8317");
  await expect(chat.locator('option[value="chat_primary_duplicate"]')).toHaveText("gpt-primary · 127.0.0.1:8317");
  await expect(image.locator('option[value="provider:image_custom_imported"]')).toHaveText("gpt-image-2 · ark.cn-beijing.volces.com");
  await expect(image.locator('option[value="provider:image_seedream"]')).toHaveText("doubao-seedream-5-0-260128 · ark.cn-beijing.volces.com");
  await expect(image.locator('option[value="provider:image_seedream_duplicate"]')).toHaveText("doubao-seedream-5-0-260128 · ark.cn-beijing.volces.com");
  await expect(defaults).not.toContainText("gpt-5.6-luna");
  const purposeGeometry = await defaults.locator(".provider-default-purpose-field").evaluateAll((fields) =>
    fields.map((field) => {
      const label = field.querySelector<HTMLElement>("span")?.getBoundingClientRect();
      const select = field.querySelector<HTMLElement>("select")?.getBoundingClientRect();
      return {
        labelCenter: label ? label.y + label.height / 2 : 0,
        selectCenter: select ? select.y + select.height / 2 : 0,
        selectWidth: select?.width ?? 0,
      };
    })
  );
  expect(purposeGeometry.every((item) => Math.abs(item.labelCenter - item.selectCenter) <= 1)).toBe(true);
  expect(purposeGeometry.every((item) => item.selectWidth <= 221)).toBe(true);
  await expect(page.locator(".provider-row").getByRole("button", { name: /Set default|Current default/ })).toHaveCount(0);

  await chat.selectOption("chat_secondary");
  await image.selectOption("workflow:poster_flow");
  await expect.poll(() => state.workspaceSettings.mediaGenerationDefaults).toEqual({
    image: { kind: "workflow", workflowDefinitionId: "poster_flow" },
  });
  await expect(image.locator("option:checked")).toHaveText("Poster Flow");
  await image.selectOption("provider:image_seedream");
  await video.selectOption("provider:video_seedance");
  await expect.poll(() => state.workspaceSettings.defaultProviderPresetId).toBe("chat_secondary");
  await expect.poll(() => state.workspaceSettings.mediaGenerationDefaults).toEqual({
    image: { kind: "provider", providerPresetId: "image_seedream" },
    video: { kind: "provider", providerPresetId: "video_seedance" },
  });
  await expect(image.locator("option:checked")).toHaveText("doubao-seedream-5-0-260128 · ark.cn-beijing.volces.com");
  await expect(video.locator("option:checked")).toHaveText("doubao-seedance-1-0-pro-250528 · ark.cn-beijing.volces.com");

  await page.reload();
  await openModelWorkbench(page);
  const restored = page.locator(".provider-default-purpose-bar");
  await expect(restored.getByLabel("Chat")).toHaveValue("chat_secondary");
  await expect(restored.getByLabel("Image")).toHaveValue("provider:image_seedream");
  await expect(restored.getByLabel("Video")).toHaveValue("provider:video_seedance");
});

test("default uses expose unavailable records, dangling references, and explicit clearing", async ({ page }) => {
  await useEnglish(page);
  const state = createBaseState({ approvalStatus: "expired" });
  state.providers = [
    createChatProvider({ id: "chat_ready", displayName: "Ready Chat", lastCheck: readyCheck }),
    createMediaProvider({
      id: "image_unchecked",
      displayName: "Unchecked Image",
      lastCheck: { ...readyCheck, ok: false, code: "failed", message: "Check failed." },
    }),
    createMediaProvider({
      id: "image_never_checked",
      displayName: "Never Checked Image",
      lastCheck: undefined,
    }),
  ];
  state.workspaceSettings = {
    ...state.workspaceSettings,
    defaultProviderPresetId: "chat_ready",
    mediaGenerationDefaults: {
      image: { kind: "provider", providerPresetId: "image_unchecked" },
      video: { kind: "workflow", workflowDefinitionId: "deleted_video_flow" },
    },
  };
  await mockDaemon(page, state);
  await page.goto("/");
  await openModelWorkbench(page);

  const defaults = page.locator(".provider-default-purpose-bar");
  const image = defaults.getByLabel("Image");
  const video = defaults.getByLabel("Video");
  await expect(image.locator("option:checked")).toHaveText("doubao-seedream-5-0-260128 · ark.cn-beijing.volces.com · Needs attention");
  await expect(video.locator("option:checked")).toHaveText("Unavailable target · Needs attention");
  const neverCheckedRow = page.locator(".provider-row").filter({ hasText: "Needs check" });
  await expect(neverCheckedRow).toContainText("Needs check");
  await expect(neverCheckedRow).not.toContainText("Ready");
  await expect(image.locator('option[value="provider:image_never_checked"]')).toHaveText("doubao-seedream-5-0-260128 · ark.cn-beijing.volces.com · Needs attention");

  await image.selectOption({ label: "Not configured" });
  await expect.poll(() => state.workspaceSettings.mediaGenerationDefaults).toEqual({
    video: { kind: "workflow", workflowDefinitionId: "deleted_video_flow" },
  });
  await video.selectOption({ label: "Not configured" });
  await expect.poll(() => state.workspaceSettings.mediaGenerationDefaults).toBeUndefined();
  await expect(image.locator("option:checked")).toHaveText("Not configured");
  await expect(video.locator("option:checked")).toHaveText("Not configured");
});

test("normal conversation, channel, and teammate direct chat share one generated media projection", async ({ page }) => {
  await useEnglish(page);
  const state = createBaseState({ approvalStatus: "expired" });
  const normalTitle = installNormalWorkCellFixture(state);
  const normalRunId = "run_ui2_normal_work_cell";
  const teammate = installTeammateWorkCellFixture(state);
  const teammateRunId = "run_ui2_teammate_work_cell";
  const channelRunId = "run_channel_media_shared";
  const channelMessageId = "message_channel_media_shared";
  state.channelMessages = [channelMessage(channelMessageId, channelRunId)];
  state.conversationGeneratedMedia = [
    generatedMedia({ mediaJobId: "media_normal", runId: normalRunId, status: "running", displayName: "Seedream Studio" }),
    generatedMedia({ mediaJobId: "media_channel", runId: channelRunId, status: "running", displayName: "Seedream Studio", messageId: channelMessageId }),
    generatedMedia({ mediaJobId: "media_teammate", runId: teammateRunId, status: "running", displayName: "Seedream Studio", messageId: "tdmsg_ui2_teammate_work_cell" }),
  ];
  await mockDaemon(page, state);
  await page.goto("/");

  await openNormalConversation(page, normalTitle);
  const normalBlock = page.getByLabel("Conversation page").getByLabel("Generated media");
  await expectPendingMediaBlock(normalBlock);
  const normalClass = await generatedMediaClass(normalBlock);

  await openEngineeringChannel(page);
  const channelBlock = page.getByLabel("Channel message feed").getByLabel("Generated media");
  await expectPendingMediaBlock(channelBlock);
  const channelClass = await generatedMediaClass(channelBlock);

  await openTeammate(page, teammate.displayName);
  const teammateBlock = page.getByLabel("Private message feed").getByLabel("Generated media");
  await expectPendingMediaBlock(teammateBlock);
  const teammateClass = await generatedMediaClass(teammateBlock);

  expect(new Set([normalClass, channelClass, teammateClass]).size).toBe(1);
});

test("a workspace MP4 can be published as an inline artifact on a finished response", async ({ page }) => {
  await useEnglish(page);
  const state = createBaseState({ approvalStatus: "expired" });
  const title = installNormalWorkCellFixture(state);
  const runId = "run_ui2_normal_work_cell";
  const artifact = {
    id: "artifact-workspace-video", runId, type: "video" as const, path: "video-example/video.mp4",
    title: "workspace-film.mp4", contentType: "video/mp4", sizeBytes: 10 * 1024 * 1024,
    createdAt: "2026-11-24T00:00:00.000Z",
  };
  await mockDaemon(page, state);
  await page.route(`**/runs/${runId}/artifacts?**`, async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    expect(route.request().postDataJSON()).toEqual({ path: "output/workspace-film.mp4" });
    state.artifactsByRun[runId] = [artifact];
    await route.fulfill({ status: 201, json: { artifact } });
  });
  await page.goto("/");
  await openNormalConversation(page, title);
  const conversation = page.getByLabel("Conversation page");
  await conversation.getByText("Focused normal WorkCell completed.", { exact: true }).hover();
  await conversation.getByRole("button", { name: "Add video to response" }).click();
  const dialog = page.getByRole("dialog", { name: "Add video to response" });
  await dialog.getByLabel("Workspace MP4 path").fill("output/workspace-film.mp4");
  await dialog.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(dialog).toBeHidden();
  const video = conversation.locator('video[aria-label="workspace-film.mp4"]');
  await expect(video).toBeVisible();
  await expect(video).toHaveAttribute("controls", "");
  await expect(video).toHaveAttribute("crossorigin", "anonymous");
  await expect(video.locator("source")).toHaveAttribute("src", /\/artifacts\/artifact-workspace-video\/content\?/u);
  await page.reload();
  await openNormalConversation(page, title);
  await expect(video).toBeVisible();
});

test("generated media renders ordered image, video, failure, and cancellation states without overflow", async ({ page }) => {
  await useEnglish(page, "dark");
  await page.setViewportSize({ width: 1280, height: 800 });
  const browserErrors = collectBrowserErrors(page);
  const state = createBaseState({ approvalStatus: "expired" });
  const normalTitle = installNormalWorkCellFixture(state);
  const runId = "run_ui2_normal_work_cell";
  const imageArtifact = generatedArtifact({
    id: "artifact_conversation_image",
    mediaJobId: "media_success_image",
    type: "image",
    path: "quiet-city.svg",
    title: `Quiet city ${"wide title ".repeat(18)}`,
    contentType: "image/svg+xml",
  });
  const videoArtifact = generatedArtifact({
    id: "artifact_conversation_video",
    mediaJobId: "media_success_video",
    type: "video",
    path: "quiet-city.mp4",
    title: "Quiet city video",
    contentType: "video/mp4",
  });
  state.artifactsByMediaJob = {
    media_success_image: [imageArtifact],
    media_success_video: [videoArtifact],
  };
  state.conversationGeneratedMedia = [
    generatedMedia({
      mediaJobId: "media_success_image",
      runId,
      status: "succeeded",
      displayName: "Seedream Studio",
      artifacts: [imageArtifact],
      prompt: "A".repeat(2_000),
      createdAt: "2026-08-12T00:00:00.000Z",
    }),
    generatedMedia({
      mediaJobId: "media_success_video",
      runId,
      status: "succeeded",
      displayName: "ComfyUI Motion",
      operation: "video_generate",
      targetKind: "workflow",
      artifacts: [videoArtifact],
      createdAt: "2026-08-12T00:00:01.000Z",
    }),
    generatedMedia({
      mediaJobId: "media_failed",
      runId,
      status: "failed",
      displayName: "OpenAI Images",
      failureCode: "generation_authorization_required",
      createdAt: "2026-08-12T00:00:02.000Z",
    }),
    generatedMedia({
      mediaJobId: "media_policy_blocked",
      runId,
      status: "failed",
      displayName: "OpenAI Images",
      failureCode: "generation_content_policy_blocked",
      createdAt: "2026-08-12T00:00:02.500Z",
    }),
    generatedMedia({
      mediaJobId: "media_upstream_empty",
      runId,
      status: "failed",
      displayName: "OpenAI Images",
      failureCode: "generation_result_unavailable",
      createdAt: "2026-08-12T00:00:02.750Z",
    }),
    generatedMedia({
      mediaJobId: "media_cancelled",
      runId,
      status: "cancelled",
      displayName: "Seedream Studio",
      createdAt: "2026-08-12T00:00:03.000Z",
    }),
  ];
  await mockDaemon(page, state);
  await page.goto("/");
  await openNormalConversation(page, normalTitle);

  const list = page.getByLabel("Conversation page").getByLabel("Generated media");
  await expect(list.locator(".conversation-generated-media")).toHaveCount(6);
  await expect.poll(() => list.locator(".conversation-generated-media").evaluateAll((elements) =>
    elements.map((element) => element.getAttribute("data-media-job-id"))
  )).toEqual(["media_success_image", "media_success_video", "media_failed", "media_policy_blocked", "media_upstream_empty", "media_cancelled"]);

  const image = list.locator('img[alt^="Quiet city"]');
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  const video = list.locator("video");
  await expect(video).toBeVisible();
  await expect(video).toHaveAttribute("controls", "");
  await expect(video.locator("source")).toHaveAttribute("type", "video/mp4");
  await expect(list).not.toContainText("Generated by Seedream Studio");
  await expect(list).not.toContainText("Generated by ComfyUI Motion");
  await expect(list).not.toContainText("Quiet city video");
  await expect(list.locator(".status-succeeded .conversation-generated-media-header")).toHaveCount(0);
  const alignment = await Promise.all([
    list.boundingBox(),
    image.boundingBox(),
  ]);
  expect(Math.abs((alignment[0]?.x ?? 0) - (alignment[1]?.x ?? 0))).toBeLessThanOrEqual(1);
  await expect(list).toContainText("The generation target needs valid credentials");
  await expect(list).toContainText("The generation service rejected this request under its content policy");
  await expect(list).toContainText("The upstream generation service responded but did not return image data");
  await expect(list).toContainText("Media generation was cancelled");

  const open = list.getByRole("link", { name: "Open generated result" }).first();
  const download = list.getByRole("link", { name: "Download generated result" }).first();
  const mediaActions = list.locator(".status-succeeded .conversation-generated-media-artifact figcaption").first();
  await expect(open).toHaveAttribute("target", "_blank");
  await expect(open).toHaveAttribute("href", /\/artifacts\/artifact_conversation_image\/content/);
  await expect(download).toHaveAttribute("download", "quiet-city.svg");
  await expect(mediaActions).toHaveCSS("position", "absolute");
  await expect(mediaActions).toHaveCSS("opacity", "0");
  await image.hover();
  await expect(mediaActions).toHaveCSS("opacity", "1");
  await open.focus();
  await expect(open).toBeFocused();
  await expect(mediaActions).toHaveCSS("opacity", "1");

  expect(await list.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  expect(browserErrors).toEqual([]);
});

test("generated image sequences use each request's theme and play from the first frame", async ({ page }, testInfo) => {
  await page.clock.install({ time: new Date("2026-08-12T00:00:00Z") });
  await useEnglish(page, "dark");
  const state = createBaseState({ approvalStatus: "expired" });
  const normalTitle = installNormalWorkCellFixture(state);
  const runId = "run_ui2_normal_work_cell";
  const city = { id: "city", title: "A quiet city at sunrise", count: 4 };
  const tide = { id: "tide", title: "Tide pools under changing light on a rocky coastline", count: 12 };
  state.conversationGeneratedMedia = [city, tide].map(({ id, title, count }) => {
    const artifacts = Array.from({ length: count }, (_, index) => generatedArtifact({
      id: `${id}_frame_${index + 1}`,
      mediaJobId: id,
      type: "image",
      path: `${id}-frame-${index + 1}.svg`,
      title: `${id} image ${index + 1}`,
      contentType: "image/svg+xml",
    }));
    state.artifactsByMediaJob[id] = artifacts;
    return generatedMedia({
      mediaJobId: id,
      runId,
      status: "succeeded",
      displayName: "Seedream Studio",
      prompt: title,
      artifacts,
    });
  });
  await mockDaemon(page, state);
  await page.route(
    (url) => url.origin === "http://127.0.0.1:17891" && ["/notifications", "/notifications/stream"].includes(url.pathname),
    (route) => route.fulfill({ json: { schemaVersion: 1, notifications: [] } }),
  );
  await page.goto("/");
  await openNormalConversation(page, normalTitle);

  for (const { id, title, count } of [city, tide]) {
    const viewer = page.getByRole("region", { name: title, exact: true });
    await expect(viewer.getByText(title, { exact: true })).toBeVisible();
    await expect(viewer.getByRole("group", { name: "Frames", exact: true }).getByRole("button")).toHaveCount(count);
    await expect(viewer.getByText(`1 / ${count}`, { exact: true })).toBeVisible();
    await expect(viewer.locator("header img")).toHaveAttribute("src", new RegExp(`/${id}_frame_1/content`));
  }

  const cityViewer = page.getByRole("region", { name: city.title, exact: true });
  const play = cityViewer.getByRole("button", { name: "Play", exact: true });
  const stop = cityViewer.getByRole("button", { name: "Stop", exact: true });
  const frameThree = cityViewer.getByRole("button", { name: "Frame 3", exact: true });
  await expect(stop).toBeDisabled();
  await play.hover();
  await expect(play).toHaveCSS("color", "rgb(21, 23, 25)");
  await expect(play).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await frameThree.click();
  await expect(frameThree).toHaveAttribute("aria-pressed", "true");
  await expect(cityViewer.getByText("3 / 4", { exact: true })).toBeVisible();
  const image = cityViewer.getByRole("img", { name: "city image 3", exact: true });
  await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0);
  await image.hover();
  await expect(cityViewer.getByRole("link", { name: "Download generated result" })).toHaveAttribute("download", "city-frame-3.svg");

  await page.clock.pauseAt(new Date("2026-08-12T00:01:00Z"));
  await play.click();
  await expect(cityViewer.getByText("1 / 4", { exact: true })).toBeVisible();
  await expect(cityViewer.getByText("Playing", { exact: true })).toBeVisible();
  await expect(play).toBeDisabled();
  if (process.env.LING_CAPTURE_UI2_EVIDENCE === "1") {
    await cityViewer.screenshot({ animations: "disabled", path: testInfo.outputPath("city-sequence-playing.png") });
  }
  await page.clock.runFor(180);
  await expect(cityViewer.getByText("2 / 4", { exact: true })).toBeVisible();
  await page.clock.runFor(540);
  await expect(cityViewer.getByText("1 / 4", { exact: true })).toBeVisible();
  await page.clock.runFor(180);
  await stop.click();
  await page.clock.runFor(360);
  await expect(cityViewer.getByText("1 / 4", { exact: true })).toBeVisible();
  await expect(stop).toBeDisabled();

  const tideViewer = page.getByRole("region", { name: tide.title, exact: true });
  const scrubber = tideViewer.getByRole("slider", { name: "Select frame" });
  await scrubber.press("End");
  await expect(scrubber).toHaveValue("12");
  await expect(tideViewer.getByText("12 / 12", { exact: true })).toBeVisible();
  await expect(tideViewer.getByRole("img", { name: "tide image 12", exact: true })).toBeVisible();
  const frameTwelve = tideViewer.getByRole("button", { name: "Frame 12", pressed: true });
  await expect(frameTwelve).toBeInViewport({ ratio: 1 });
  await expect(cityViewer.getByText("1 / 4", { exact: true })).toBeVisible();
  if (process.env.LING_CAPTURE_UI2_EVIDENCE === "1") {
    await tideViewer.screenshot({ animations: "disabled", path: testInfo.outputPath("tide-sequence-frame-12.png") });
  }
});

function generatedMedia(input: {
  readonly mediaJobId: string;
  readonly runId: string;
  readonly status: "queued" | "running" | "waiting_for_approval" | "succeeded" | "failed" | "cancelled";
  readonly displayName: string;
  readonly messageId?: string;
  readonly operation?: "image_generate" | "video_generate";
  readonly targetKind?: "provider" | "workflow";
  readonly artifacts?: MockState["conversationGeneratedMedia"][number]["artifacts"];
  readonly failureCode?: MockState["conversationGeneratedMedia"][number]["failureCode"];
  readonly prompt?: string;
  readonly createdAt?: string;
}): MockState["conversationGeneratedMedia"][number] {
  return {
    mediaJobId: input.mediaJobId,
    runId: input.runId,
    ...(input.messageId ? { messageId: input.messageId } : {}),
    operation: input.operation ?? "image_generate",
    target: {
      kind: input.targetKind ?? "provider",
      id: `${input.targetKind ?? "provider"}:${input.displayName.toLowerCase().replace(/\s+/gu, "_")}`,
      displayName: input.displayName,
    },
    prompt: input.prompt ?? "A quiet city at sunrise",
    status: input.status,
    artifacts: input.artifacts ?? [],
    ...(input.failureCode ? { failureCode: input.failureCode } : {}),
    createdAt: input.createdAt ?? "2026-08-12T00:00:00.000Z",
    updatedAt: "2026-08-12T00:00:01.000Z",
  };
}

function generatedArtifact(input: {
  readonly id: string;
  readonly mediaJobId: string;
  readonly type: "image" | "video";
  readonly path: string;
  readonly title: string;
  readonly contentType: string;
}): MockState["conversationGeneratedMedia"][number]["artifacts"][number] {
  return {
    ...input,
    sizeBytes: 4_096,
    createdAt: "2026-08-12T00:00:00.000Z",
  };
}

function installImageWorkflowTarget(state: MockState): void {
  const version = {
    id: "poster_flow_v1",
    workflowDefinitionId: "poster_flow",
    version: 1,
    sourceFormat: "comfy_api_json",
    sourceDigest: "poster-flow-digest",
    graphSnapshot: {},
    inputFields: [],
    outputRules: [{ nodeId: "9", artifactType: "image", collect: "first" }],
    validation: { ok: true, errors: [], warnings: [], checkedAt: "2026-08-12T00:00:00.000Z" },
    createdAt: "2026-08-12T00:00:00.000Z",
  };
  state.mediaWorkflowConnections = [{
    id: "poster_connection",
    workspaceId: "workspace_default",
    name: "Poster connection",
    adapterKind: "comfyui",
    baseUrl: "http://127.0.0.1:8188",
    authMode: "none",
    secretConfigured: false,
    networkPolicy: "trusted_private_network",
    protocolVariant: "auto",
    status: "ready",
    createdAt: "2026-08-12T00:00:00.000Z",
    updatedAt: "2026-08-12T00:00:00.000Z",
  }];
  state.mediaWorkflows = [{
    definition: {
      id: "poster_flow",
      workspaceId: "workspace_default",
      connectionId: "poster_connection",
      name: "Poster Flow",
      status: "ready",
      currentVersionId: version.id,
      createdAt: "2026-08-12T00:00:00.000Z",
      updatedAt: "2026-08-12T00:00:00.000Z",
    },
    currentVersion: version,
    versions: [version],
  }];
}

function channelMessage(id: string, linkedRunId: string): Record<string, unknown> {
  return {
    id,
    workspaceId: "workspace_default",
    channelId: "channel_engineering",
    kind: "ai_reply",
    intent: "discuss",
    authorType: "ai-teammate",
    authorId: "ling_agent",
    body: "The image generation task has started.",
    mentions: [],
    attachmentIds: [],
    linkPreviewIds: [],
    fileRefs: [],
    linkedRunId,
    status: "ready",
    createdAt: "2026-08-12T00:00:00.000Z",
    updatedAt: "2026-08-12T00:00:01.000Z",
  };
}

async function expectPendingMediaBlock(block: Locator): Promise<void> {
  await expect(block).toBeVisible();
  const card = block.locator('[data-media-job-status="running"]');
  const status = card.getByRole("status");
  await expect(status).toContainText("Generating Image");
  await expect(status).toContainText("Using Seedream Studio");
  await expect(card).toHaveCSS("aspect-ratio", "1 / 1");
  const initialDotPosition = await card.evaluate((element) => getComputedStyle(element, "::before").backgroundPosition);
  await expect.poll(() => card.evaluate((element) => getComputedStyle(element, "::before").backgroundPosition)).not.toBe(initialDotPosition);
  const spinner = card.locator(".conversation-generated-media-spinner");
  await expect(spinner).toBeVisible();
  await expect(spinner.locator("svg")).toHaveCSS("animation-name", "ling-ui-spinner-rotate");
  await expect(spinner.locator("svg")).toHaveCSS("animation-iteration-count", "infinite");
  const firstTransform = await spinner.locator("svg").evaluate((element) => getComputedStyle(element).transform);
  await new Promise((resolve) => setTimeout(resolve, 100));
  const secondTransform = await spinner.locator("svg").evaluate((element) => getComputedStyle(element).transform);
  expect(firstTransform).not.toBe(secondTransform);
}

async function generatedMediaClass(block: Locator): Promise<string> {
  return await block.locator(".conversation-generated-media").getAttribute("class") ?? "";
}

async function useEnglish(page: Page, theme: "light" | "dark" = "light"): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem("ling-stack.locale", "en-US");
  });
  await page.addInitScript((selectedTheme) => {
    localStorage.setItem("ling-stack.themePreference", selectedTheme);
  }, theme);
}

function collectBrowserErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console:${message.text()}`);
  });
  page.on("pageerror", (error) => errors.push(`pageerror:${error.message}`));
  return errors;
}

async function openModelWorkbench(page: Page): Promise<void> {
  await page.getByRole("complementary", { name: /Sidebar display|侧栏显示/u }).getByRole("button", { name: "Settings" }).click();
  await page.getByLabel("Settings sections").getByRole("button", { name: "Model Workbench" }).click();
  await expect(page.locator(".provider-workbench")).toBeVisible();
}

async function openNormalConversation(page: Page, title: string): Promise<void> {
  await page.getByRole("complementary", { name: /Sidebar display|侧栏显示/u }).locator(".sidebar-recent-row").filter({ hasText: title }).click();
  await expect(page.getByLabel("Conversation page")).toBeVisible();
}

async function openTeammate(page: Page, displayName: string): Promise<void> {
  await page.getByRole("complementary", { name: /Sidebar display|侧栏显示/u }).getByRole("button", { name: displayName }).click();
  await expect(page.getByRole("heading", { name: displayName, level: 1 })).toBeVisible();
  await expect(page.getByText("Loading teammate workspace...")).toHaveCount(0);
}

async function serveMedia(page: Page, matcher: string | RegExp, contentType: string, bytes: Buffer) {
  await page.route(matcher, route => {
    const range = /^bytes=(\d+)-(\d*)$/.exec(route.request().headers().range ?? "");
    const start = Number(range?.[1] ?? 0);
    const end = range?.[2] ? Math.min(Number(range[2]), bytes.length - 1) : bytes.length - 1;
    return route.fulfill({
      status: range ? 206 : 200,
      contentType,
      headers: { "Access-Control-Allow-Origin": "*", "Accept-Ranges": "bytes",
        ...(range ? { "Content-Range": `bytes ${start}-${end}/${bytes.length}` } : {}) },
      body: bytes.subarray(start, end + 1),
    });
  });
}

async function installWorkspaceVideoReplies(page: Page, published: boolean) {
  await useEnglish(page, "dark");
  const state = createBaseState({ approvalStatus: "expired" });
  const title = installNormalWorkCellFixture(state);
  const teammate = installTeammateWorkCellFixture(state);
  const provider = "provider_ui2_work_cell";
  state.providers = [createChatProvider({ id: provider, displayName: "Local Relay", model: "gpt-5.5", lastCheck: readyCheck })];
  state.workspaceSettings = { ...state.workspaceSettings, defaultProviderPresetId: provider };
  state.channels = state.channels.map(channel => isRecord(channel) ? { ...channel, defaultProviderPresetId: provider } : channel);
  const movie = await readFile(new URL("./fixtures/dynamic-wallpaper.mp4", import.meta.url));
  const video = (runId: string, name: string) => ({
    id: "reply-video-" + name, runId, type: "video", title: name + ".mp4", contentType: "video/mp4",
    path: "video-" + name + "/video.mp4", sizeBytes: movie.length, createdAt: "2026-08-12T00:00:00.000Z",
  });
  const normalId = "run_ui2_normal_work_cell";
  state.artifactsByRun[normalId] = [video(normalId, "preview"), video(normalId, "final")];
  state.eventsByRun[normalId]![0]!.data = { text: "Exported [preview](preview.mp4) and `final.mp4`. Source: input.mp4" };
  const channelId = "run_channel_export";
  const channel = { ...channelMessage("message_export", channelId), body: "Exported channel.mp4",
    videoArtifacts: published ? [video(channelId, "channel"), video("foreign", "other")] : [] };
  state.channelMessages = [channel];
  const reply = state.teammateDirectMessages.find(message => isRecord(message) && message.authorType === "ai-teammate");
  if (!isRecord(reply)) throw new Error("Missing private reply fixture");
  reply.body = "Exported private.mp4";
  reply.videoArtifacts = published ? [video(String(reply.linkedRunId), "private"), video("foreign", "other")] : [];
  await mockDaemon(page, state);
  const publishes: string[] = [];
  page.on("request", request => {
    if (request.method() === "POST" && /\/runs\/[^/]+\/artifacts/.test(request.url())) publishes.push(request.url());
  });
  await page.route(url => url.origin === "http://127.0.0.1:17891" && ["/notifications", "/notifications/stream"].includes(url.pathname),
    route => route.fulfill({ json: { schemaVersion: 1, notifications: [] } }));
  await serveMedia(page, "**/artifacts/reply-video-*/content?**", "video/mp4", movie);
  return { state, title, teammate, channel, channelId, reply, video, publishes };
}

test("workspace videos play and seek in all three reply feeds without another publication", async ({ page }, testInfo) => {
  test.slow();
  const { title, teammate, publishes } = await installWorkspaceVideoReplies(page, true);
  async function play(feed: Locator, name: string, count: number) {
    await expect(feed.locator("video")).toHaveCount(count);
    const player = feed.locator(`video[aria-label="${name}.mp4"]`);
    await expect(player).toBeVisible();
    await expect(player).toHaveAttribute("controls", "");
    await expect(player).not.toHaveAttribute("autoplay", "");
    await expect.poll(() => player.evaluate((v: HTMLVideoElement) => v.videoWidth)).toBe(320);
    await player.evaluate(async (v: HTMLVideoElement) => {
      v.muted = true;
      await v.play();
    });
    await expect.poll(() => player.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0);
    await player.evaluate((v: HTMLVideoElement) => { v.pause(); v.currentTime = 1; });
    await expect.poll(() => player.evaluate((v: HTMLVideoElement) =>
      ({ seeking: v.seeking, paused: v.paused, time: v.currentTime }))).toEqual({ seeking: false, paused: true, time: 1 });
    if (process.env.LING_CAPTURE_UI2_EVIDENCE === "1") {
      await player.scrollIntoViewIfNeeded();
      await page.screenshot({ animations: "disabled", path: testInfo.outputPath(name + ".png") });
    }
  }
  await page.goto("/");
  await openNormalConversation(page, title);
  await play(page.getByLabel("Conversation page"), "preview", 2);
  await page.reload();
  await openNormalConversation(page, title);
  await play(page.getByLabel("Conversation page"), "final", 2);
  await openEngineeringChannel(page);
  await play(page.getByLabel("Channel message feed"), "channel", 1);
  await page.reload();
  await openEngineeringChannel(page);
  await play(page.getByLabel("Channel message feed"), "channel", 1);
  await openTeammate(page, teammate.displayName);
  await play(page.getByLabel("Private message feed"), "private", 1);
  await page.reload();
  await openTeammate(page, teammate.displayName);
  await play(page.getByLabel("Private message feed"), "private", 1);
  expect(publishes).toHaveLength(0);
});

test("channel and private replies wait for confirmation before adding an existing MP4", async ({ page }) => {
  test.slow();
  const { teammate, channel, channelId, reply, video, publishes } = await installWorkspaceVideoReplies(page, false);
  async function confirm(feed: Locator, runId: string, name: string, target: Record<string, unknown>) {
    await feed.getByText("Exported " + name + ".mp4", { exact: true }).hover();
    await expect(feed.locator("video")).toHaveCount(0);
    await feed.getByRole("button", { name: "Add video to response" }).click();
    const dialog = page.getByRole("dialog", { name: "Add video to response" });
    const path = dialog.getByLabel("Workspace MP4 path");
    await expect(path).toHaveValue("");
    await path.fill("output/" + name + ".mp4");
    const before = publishes.length;
    await page.route(`**/runs/${runId}/artifacts?**`, async route => {
      if (route.request().method() !== "POST") return route.fallback();
      expect(route.request().postDataJSON()).toEqual({ path: "output/" + name + ".mp4" });
      const artifact = video(runId, name);
      target.videoArtifacts = [artifact];
      await route.fulfill({ status: 201, json: { artifact } });
    });
    await dialog.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(dialog).toBeHidden();
    const player = feed.locator(`video[aria-label="${name}.mp4"]`);
    await expect(player).toBeVisible();
    expect(publishes).toHaveLength(before + 1);
    return player;
  }
  await page.goto("/");
  await openEngineeringChannel(page);
  const channelPlayer = await confirm(page.getByLabel("Channel message feed"), channelId, "channel", channel);
  await page.reload();
  await openEngineeringChannel(page);
  await expect(channelPlayer).toBeVisible();
  await openTeammate(page, teammate.displayName);
  const privatePlayer = await confirm(page.getByLabel("Private message feed"), String(reply.linkedRunId), "private", reply);
  await page.reload();
  await openTeammate(page, teammate.displayName);
  await expect(privatePlayer).toBeVisible();
  expect(publishes).toHaveLength(2);
});

async function installAudioReplies(page: Page) {
  const fixture = await installWorkspaceVideoReplies(page, true);
  const { state, channel, reply, channelId } = fixture;
  const runId = "run_ui2_normal_work_cell";
  const audio = (runId: string) => ({
    id: "sound-" + runId, runId, type: "audio", path: "audio-export/audio.wav", title: "试听.wav",
    createdAt: "2026-08-12T00:00:00.000Z", contentType: "audio/wav", sizeBytes: 16044,
  });
  state.artifactsByRun[runId] = [audio(runId)];
  state.eventsByRun[runId]![0]!.data = {
    text: "Session mix\n\n| **Track** | Time | Notes |\n| :--- | ---: | :---: |\n| [Intro](https://example.org) | 0.5 | `Piano` |\n| Outro | 1.5 | **Fade** |",
  };
  state.conversationAttachments = [{
    id: "upload-audio", kind: "audio", fileName: "原声.wav", contentType: "audio/wav", sizeBytes: 16044,
    threadId: "thread_ui2_normal_work_cell", turnId: "turn_ui2_normal_work_cell",
  }];
  Object.assign(channel, { audioArtifacts: [audio(channelId), audio("foreign")] });
  reply.audioArtifacts = [audio(String(reply.linkedRunId)), audio("foreign")];
  const wav = Buffer.alloc(16044);
  wav.write("RIFF");
  wav.writeUInt32LE(16036, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(8000, 28);
  wav.writeUInt16LE(1, 32);
  wav.writeUInt16LE(8, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(16000, 40);
  wav.fill(128, 44);
  await serveMedia(page, /\/(?:artifacts\/sound-[^/]+|attachments\/upload-audio)\/content\?/, "audio/wav", wav);
  return fixture;
}

test("inline audio, file actions and table controls survive history reload", async ({ page, context }, testInfo) => {
  test.slow();
  const { title, teammate, publishes } = await installAudioReplies(page);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.addInitScript(() => Object.defineProperty(window, "showSaveFilePicker", { value: undefined }));
  await page.goto("/");
  await openNormalConversation(page, title);
  async function play(feed: Locator, name: string) {
    const sound = feed.locator(`audio[aria-label="${name}"]`);
    await expect(sound).toHaveAttribute("controls", "");
    await expect(sound).toHaveAttribute("preload", "metadata");
    await expect.poll(() => sound.evaluate((a: HTMLAudioElement) => [a.duration, a.paused])).toEqual([2, true]);
    await sound.evaluate(async (a: HTMLAudioElement) => { a.muted = true; await a.play(); });
    await expect.poll(() => sound.evaluate((a: HTMLAudioElement) => a.currentTime)).toBeGreaterThan(0);
    await sound.evaluate((a: HTMLAudioElement) => { a.pause(); a.currentTime = 1; });
    await expect.poll(() => sound.evaluate((a: HTMLAudioElement) => [a.seeking, a.currentTime])).toEqual([false, 1]);
  }
  const feed = page.getByLabel("Conversation page");
  await play(feed, "原声.wav");
  await play(feed, "试听.wav");
  const capture = async (name: string) => {
    if (process.env.LING_CAPTURE_UI2_EVIDENCE === "1") {
      await page.screenshot({ animations: "disabled", path: testInfo.outputPath(name + ".png") });
    }
  };
  await feed.getByRole("button", { name: "More actions for 原声.wav" }).click();
  await page.getByRole("menuitem", { name: "Copy link" }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain("/attachments/upload-audio/content?");
  const more = feed.getByRole("button", { name: "More actions for 试听.wav" });
  await more.click();
  await capture("audio-menu");
  await page.getByRole("menuitem", { name: "Copy path" }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(cwd + "/.ling-stack/artifacts/audio-export/audio.wav");
  await more.click();
  const download = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "Save a copy…" }).click();
  const saved = await download;
  expect(saved.suggestedFilename()).toBe("试听.wav");
  expect((await readFile(await saved.path())).length).toBe(16044);
  await feed.getByRole("button", { name: "Copy table" }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("Track\tTime\tNotes\nIntro\t0.5\tPiano\nOutro\t1.5\tFade");
  const expand = feed.getByRole("button", { name: "Expand table" });
  const before = await expand.boundingBox();
  await expand.click();
  const dialog = page.getByRole("dialog", { name: "Table" });
  await expect(dialog.getByRole("columnheader", { name: "Time" })).toHaveCSS("text-align", "right");
  await expect(dialog.getByRole("cell", { name: "Fade" }).locator("strong")).toHaveText("Fade");
  await capture("expanded-table");
  await page.keyboard.press("Escape");
  await expect(expand).toBeFocused();
  expect((await expand.boundingBox())?.y).toBeCloseTo(before!.y, 0);
  await page.reload();
  await openNormalConversation(page, title);
  await play(feed, "试听.wav");
  await openEngineeringChannel(page);
  await play(page.getByLabel("Channel message feed"), "试听.wav");
  await openTeammate(page, teammate.displayName);
  await play(page.getByLabel("Private message feed"), "试听.wav");
  expect(publishes).toHaveLength(0);
});

test("video actions apply the selected speed and expose picture in picture where supported", async ({ page }, testInfo) => {
  const { title } = await installWorkspaceVideoReplies(page, true);
  await page.goto("/");
  await openNormalConversation(page, title);
  const video = page.locator('video[aria-label="preview.mp4"]');
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.videoWidth)).toBe(320);
  const open = page.getByRole("button", { name: "More actions for preview.mp4" });
  await open.click();
  await expect(page.getByRole("menuitem", { name: "Save video as…" })).toBeVisible();
  await expect(page.getByRole("menuitemradio")).toHaveCount(8);
  await page.getByRole("menuitemradio", { name: "1.75×" }).click();
  expect(await video.evaluate((v: HTMLVideoElement) => v.playbackRate)).toBe(1.75);
  await open.click();
  await expect(page.getByRole("menuitemradio", { name: "1.75×" })).toHaveAttribute("aria-checked", "true");
  if (process.env.LING_CAPTURE_UI2_EVIDENCE === "1") {
    await page.screenshot({ animations: "disabled", path: testInfo.outputPath("video-menu.png") });
  }
  if (await page.evaluate(() => document.pictureInPictureEnabled)) {
    await page.getByRole("menuitem", { name: "Picture in picture" }).click();
    await expect.poll(() => video.evaluate(v => document.pictureInPictureElement === v)).toBe(true);
    await open.click();
    await page.getByRole("menuitem", { name: "Exit picture in picture" }).click();
    await expect.poll(() => page.evaluate(() => Boolean(document.pictureInPictureElement))).toBe(false);
  } else {
    await expect(page.getByRole("menuitem", { name: "Picture in picture" })).toHaveCount(0);
  }
});

test("audio recovery, clipboard denial and save errors stay local to the action", async ({ page }, testInfo) => {
  const { title } = await installAudioReplies(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: undefined });
    Object.defineProperty(window, "showSaveFilePicker", { value: undefined });
  });
  const broken = "**/artifacts/sound-*/content?**";
  await page.route(broken, route => route.abort());
  await page.goto("/");
  await openNormalConversation(page, title);
  const retry = page.locator(".conversation-audio").getByRole("button", { name: "Retry" });
  await expect(retry).toBeVisible();
  await page.getByRole("button", { name: "Copy table" }).click();
  await expect(page.getByRole("button", { name: "Copy failed" })).toBeVisible();
  await page.getByRole("button", { name: "More actions for 试听.wav" }).click();
  await page.getByRole("menuitem", { name: "Save a copy…" }).click();
  await expect(page.getByText("Could not save the file.", { exact: true }).first()).toBeVisible();
  if (process.env.LING_CAPTURE_UI2_EVIDENCE === "1") {
    await page.screenshot({ animations: "disabled", path: testInfo.outputPath("audio-error.png") });
  }
  await page.unroute(broken);
  await retry.click();
  await expect(retry).toHaveCount(0);
});

test("audio and table actions fit all built-in themes", async ({ page }, testInfo) => {
  test.slow();
  const { title } = await installAudioReplies(page);
  await page.goto("/");
  for (const theme of ["ling-light", "ling-dark", "ling-breeze", "ling-ocean", "ling-night", "ling-journey"]) {
    await page.evaluate(themeId => {
      const selection = JSON.stringify({ mode: "fixed", themeId });
      localStorage.setItem("ling-stack.themeSelection", selection);
      localStorage.setItem("ling-stack.themeBootstrapSelection", selection);
    }, theme);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-ui-theme", theme);
    await openNormalConversation(page, title);
    const audio = page.locator(".conversation-audio").filter({ hasText: "试听.wav" });
    await expect(audio).toBeVisible();
    await expect(page.getByRole("button", { name: "Expand table" })).toBeVisible();
    expect(await audio.evaluate(a => a.scrollWidth <= a.clientWidth)).toBe(true);
    if (process.env.LING_CAPTURE_UI2_EVIDENCE === "1") {
      await page.screenshot({ animations: "disabled", path: testInfo.outputPath(theme + ".png") });
    }
  }
});
