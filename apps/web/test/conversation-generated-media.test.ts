import assert from "node:assert/strict";
import test from "node:test";
import { displayableGeneratedMediaArtifacts, replyMediaExports } from "../src/shared/conversation/generated-media.ts";

const artifacts: import("@ling-stack/contracts").RunArtifact[] = [
  { id: "image", type: "image", path: "/image.png", createdAt: "2026-08-12T00:00:00.000Z" },
  { id: "video", type: "video", path: "/video.mp4", createdAt: "2026-08-12T00:00:01.000Z" },
  { id: "log", type: "log", path: "/provider.log", createdAt: "2026-08-12T00:00:02.000Z" },
];

test("generated media preview keeps only artifacts matching the requested operation", () => {
  assert.deepEqual(
    displayableGeneratedMediaArtifacts({ operation: "image_generate", artifacts }).map((item) => item.id),
    ["image"],
  );
  assert.deepEqual(
    displayableGeneratedMediaArtifacts({ operation: "video_generate", artifacts }).map((item) => item.id),
    ["video"],
  );
});

test("a reply only renders audio and video belonging to its linked run", () => {
  const sound = { ...artifacts[1]!, type: "audio" as const, runId: "mine", id: "sound" };
  const video = { ...artifacts[1]!, runId: "mine" };
  const audioArtifacts = [sound, video, { ...sound, runId: "foreign" }];
  assert.deepEqual(replyMediaExports({ audioArtifacts }), []);
  assert.deepEqual(replyMediaExports({ linkedRunId: "mine", audioArtifacts, videoArtifacts: [video] }), [sound, video]);
});
