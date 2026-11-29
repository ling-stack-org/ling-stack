import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { resolveReadableAttachmentContentPath } from "../dist/features/channels/attachments.js";
import { officeExtractorV1 } from "../dist/features/channels/materialization/extractors/office.js";
import { pdfExtractorV1 } from "../dist/features/channels/materialization/extractors/pdf.js";

test("document attachment extractors reject symlinks that resolve outside the attachment root", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "ling-document-attachment-path-"));
  const attachmentsDir = join(root, "attachments");
  const outsideDir = join(root, "outside");
  await Promise.all([mkdir(attachmentsDir), mkdir(outsideDir)]);
  t.after(() => rm(root, { recursive: true, force: true }));

  const cases = [
    { extractor: pdfExtractorV1, kind: "pdf" as const, fileName: "escape.pdf", content: "%PDF-1.4" },
    { extractor: officeExtractorV1, kind: "office" as const, fileName: "escape.docx", content: "not an Office package" },
  ];
  for (const item of cases) {
    const outsidePath = join(outsideDir, item.fileName);
    const linkedPath = join(attachmentsDir, item.fileName);
    await writeFile(outsidePath, item.content);
    try {
      await symlink(outsidePath, linkedPath);
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && (error.code === "EPERM" || error.code === "EACCES")) {
        t.skip("symlink creation is unavailable on this host");
        return;
      }
      throw error;
    }
    const result = await item.extractor.materialize({
      workspaceId: "workspace-test",
      channelId: "channel-test",
      sourceKind: "attachment",
      sourceId: `attachment-${item.kind}`,
      sourceFingerprint: `fingerprint-${item.kind}`,
      requestedBy: "user_action",
      now: "2026-01-01T00:00:00.000Z",
      attachment: {
        id: `attachment-${item.kind}`,
        workspaceId: "workspace-test",
        channelId: "channel-test",
        kind: item.kind,
        fileName: item.fileName,
        path: item.fileName,
        contentType: item.kind === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        sizeBytes: item.content.length,
        createdAt: "2026-01-01T00:00:00.000Z",
      },
      attachmentsDir,
      maxBytes: 1024 * 1024,
      maxChars: 1_000,
    });
    assert.equal(result.status, "blocked", JSON.stringify(result));
    assert.equal(result.errorCode, "missing_file");
  }
});

test("attachment content reads reject symlink replacement outside the attachment root", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "ling-attachment-content-path-"));
  const attachmentsDir = join(root, "attachments");
  const outsideDir = join(root, "outside");
  await Promise.all([mkdir(attachmentsDir), mkdir(outsideDir)]);
  t.after(() => rm(root, { recursive: true, force: true }));
  const outsidePath = join(outsideDir, "secret.txt");
  const linkedPath = join(attachmentsDir, "secret.txt");
  await writeFile(outsidePath, "outside");
  try {
    await symlink(outsidePath, linkedPath);
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && (error.code === "EPERM" || error.code === "EACCES")) {
      t.skip("symlink creation is unavailable on this host");
      return;
    }
    throw error;
  }

  const store = { paths: { attachmentsDir } } as never;
  const attachment = {
    id: "attachment-content-path",
    workspaceId: "workspace-test",
    channelId: "channel-test",
    kind: "text",
    fileName: "secret.txt",
    path: "secret.txt",
    contentType: "text/plain",
    sizeBytes: 7,
    createdAt: "2026-01-01T00:00:00.000Z",
  } as never;
  assert.throws(() => resolveReadableAttachmentContentPath(store, attachment), /regular file inside/u);
});

test("attachment content reads allow a workspace symlink alias but reject a symlink leaf", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "ling-attachment-workspace-alias-"));
  const workspace = join(root, "workspace");
  const workspaceAlias = join(root, "workspace-alias");
  const attachmentsDir = join(workspace, ".ling-stack", "attachments");
  await mkdir(attachmentsDir, { recursive: true });
  try {
    await symlink(workspace, workspaceAlias, "dir");
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && (error.code === "EPERM" || error.code === "EACCES")) {
      t.skip("symlink creation is unavailable on this host");
      await rm(root, { recursive: true, force: true });
      return;
    }
    throw error;
  }
  t.after(() => rm(root, { recursive: true, force: true }));

  const regularPath = join(attachmentsDir, "regular.txt");
  await writeFile(regularPath, "inside");
  const store = { paths: { attachmentsDir: join(workspaceAlias, ".ling-stack", "attachments") } } as never;
  const regularAttachment = {
    id: "attachment-workspace-alias",
    workspaceId: "workspace-test",
    channelId: "channel-test",
    kind: "text",
    fileName: "regular.txt",
    path: "regular.txt",
    contentType: "text/plain",
    sizeBytes: 6,
    createdAt: "2026-01-01T00:00:00.000Z",
  };
  assert.equal(resolveReadableAttachmentContentPath(store, regularAttachment as never), await realpath(regularPath));

  const targetPath = join(attachmentsDir, "target.txt");
  const leafLinkPath = join(attachmentsDir, "leaf-link.txt");
  await writeFile(targetPath, "target");
  try {
    await symlink(targetPath, leafLinkPath, "file");
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && (error.code === "EPERM" || error.code === "EACCES")) {
      t.skip("symlink creation is unavailable on this host");
      return;
    }
    throw error;
  }
  const linkedAttachment = { ...regularAttachment, fileName: "leaf-link.txt", path: "leaf-link.txt" } as never;
  assert.throws(() => resolveReadableAttachmentContentPath(store, linkedAttachment), /regular file inside/u);
});
