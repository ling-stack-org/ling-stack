import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

interface RevisionPointer {
  readonly revision: string;
  readonly previous?: RevisionPointer;
}

export async function writeActivePointer(resourceDirectory: string, pointer: RevisionPointer): Promise<void> {
  const path = join(resourceDirectory, "active.json");
  const temporary = `${path}.${randomUUID()}.tmp`;
  await writeFile(temporary, JSON.stringify(pointer) + "\n", { mode: 0o600, flag: "wx" });
  try {
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function installLocalResourceRevision(
  resourceDirectory: string,
  revisionDirectory: string,
  pointer: RevisionPointer,
  previous: RevisionPointer | undefined,
  prepare: (candidate: string) => Promise<void>,
): Promise<void> {
  if (previous?.revision === pointer.revision || previous?.previous?.revision === pointer.revision) {
    throw new Error("resource revision is already active or reserved for rollback");
  }
  await mkdir(resourceDirectory, { recursive: true, mode: 0o700 });
  const candidate = await mkdtemp(join(resourceDirectory, ".candidate-"));
  let ownedDirectory = candidate;
  try {
    await prepare(candidate);
    // Keep the complete prior pointer for abort, but expose just one rollback in active.json.
    await writeFile(join(candidate, "package.json"), JSON.stringify({ ...pointer, previous }) + "\n", { mode: 0o600, flag: "wx" });
    await rename(candidate, revisionDirectory);
    ownedDirectory = revisionDirectory;
    await writeActivePointer(resourceDirectory, { ...pointer, previous: previous && { ...previous, previous: undefined } });
  } catch (error) {
    await rm(ownedDirectory, { recursive: true, force: true });
    throw error;
  }
}

export async function abortLocalResourceRevision(
  resourceDirectory: string,
  revisionDirectory: string,
  ownsRevision: (value: unknown) => value is RevisionPointer,
): Promise<void> {
  const installed: unknown = JSON.parse(await readFile(join(revisionDirectory, "package.json"), "utf8"));
  if (!ownsRevision(installed)) throw new Error("resource revision is not owned by this delivery");
  if (installed.previous) await writeActivePointer(resourceDirectory, installed.previous);
  else await rm(join(resourceDirectory, "active.json"), { force: true });
  await rm(revisionDirectory, { recursive: true, force: true });
}
