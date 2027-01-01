// The archive goes through upstream's own backup and restore: whole into another folder, and not at all into a team's export.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, expect, test, vi } from "vitest";
import type { RoutineRun } from "../routines.ts";
import type { TaskRecord } from "../store.ts";
import { applyPendingWorkspaceRestore, commitPendingWorkspaceRestore, createWorkspaceBackup, createWorkspaceBackupSnapshot, stagedWorkspaceData, stageWorkspaceBackup } from "../workspace-backup.ts";
import { readCopy } from "./archive-copy.ts";
import { ARCHIVE_DATABASE, ARCHIVE_FOLDER } from "./archive-files.ts";
import { createArchive } from "./archive.ts";

vi.mock("node:crypto", async (original) => (await import("../testing/memo-scrypt.ts")).memoScrypt(await original()));
const PASSWORD = "correct horse battery staple", SECRET = "Quokka salary list", PICTURE = "0f8fad5b-d9cb-469f-a165-70867728950e.png";
const folders: string[] = [], open: Array<{ close(): void }> = [];
const folder = () => { const path = mkdtempSync(join(tmpdir(), "lazurio-archive-backup-")); folders.push(path); return path; };
afterEach(() => { vi.unstubAllEnvs(); for (const one of open.splice(0)) one.close(); for (const path of folders.splice(0)) rmSync(path, { recursive: true, force: true }); });

function archiveIn(root: string, tasks: TaskRecord[] = []) {
  const messages = new DatabaseSync(join(root, "messages.db")), bot = { id: "ada", name: "Ada", tasks };
  messages.exec("CREATE TABLE IF NOT EXISTS messages(thread_id TEXT, id TEXT, text TEXT, json TEXT, PRIMARY KEY(thread_id, id)); CREATE TABLE IF NOT EXISTS thread_state(thread_id TEXT PRIMARY KEY, active_leaf_id TEXT)");
  const archive = createArchive({
    dirs: { archive: join(root, ARCHIVE_FOLDER), attachments: join(root, "attachments"), originals: join(root, "attachment-originals"), events: join(root, "events"), native: join(root, "native"), notes: () => join(root, "none") },
    db: () => messages, bots: () => [bot], home: () => undefined, handedOn: () => [], waits: () => false, busy: () => false, limit: 0, log: () => {},
    remove: (_bot, threadIds) => { bot.tasks = bot.tasks.filter((task) => !threadIds.includes(task.threadId)); for (const id of threadIds) messages.prepare("DELETE FROM messages WHERE thread_id = ?").run(id); },
  });
  open.push(archive, messages);
  return { archive, messages };
}
async function archived() {
  const root = folder(), { archive, messages } = archiveIn(root, [{ threadId: "private-run", title: "A run", createdAt: 1, resumeCursors: {} } as unknown as TaskRecord]);
  mkdirSync(join(root, "attachments"));
  writeFileSync(join(root, "attachments", PICTURE), SECRET);
  messages.prepare("INSERT INTO messages VALUES ('private-run', 'm1', ?, ?)").run(SECRET, JSON.stringify({ text: SECRET, images: [`/api/attachments/${PICTURE}`] }));
  archive.heard({ id: "r1", botId: "ada", threadId: "private-run", status: "completed", startedAt: 1, finishedAt: 2 } as RoutineRun);
  expect(await archive.pass()).toMatchObject({ archived: 1, live: 0 });
  return { root, archive };
}
const files = (root: string): string[] => readdirSync(root, { recursive: true, encoding: "utf8" }).filter((path) => statSync(join(root, path)).isFile());

test("a backup restored into another folder gives the archived conversation back, with its files, while the archive is in use", async () => {
  const { root } = await archived();
  // What was written last is still in the live log beside the database.
  expect(statSync(join(root, `${ARCHIVE_DATABASE}-wal`)).size).toBeGreaterThan(0);
  const { path } = await createWorkspaceBackup(root, { password: PASSWORD }), target = folder();
  const staged = await stageWorkspaceBackup(target, path, { password: PASSWORD });
  commitPendingWorkspaceRestore(target, staged.id);
  expect(applyPendingWorkspaceRestore(target)).toMatchObject({ restored: true });
  expect(existsSync(join(target, `${ARCHIVE_DATABASE}-wal`))).toBe(false);
  for (const one of open.splice(0)) one.close();
  rmSync(root, { recursive: true });

  const { archive } = archiveIn(target), [hit] = archive.search("quokka");
  expect(hit).toMatchObject({ threadId: "private-run", path: archive.pathOf("private-run") });
  expect(archive.pathOf("private-run")!.startsWith(target)).toBe(true);
  const copy = readCopy(archive.pathOf("private-run")!);
  expect(copy.tables.messages![0]!.text).toBe(SECRET);
  expect(existsSync(join(target, ARCHIVE_FOLDER, "files", copy.files[0]!.sha256!.slice(0, 2), `${copy.files[0]!.sha256}.gz`))).toBe(true);
}, 120_000);

test("a team's export holds nothing of the archive, a member's private run above all", async () => {
  const { root } = await archived();
  rmSync(join(root, "attachments"), { recursive: true });
  for (const [role, kept] of [["team", false], ["", true]] as const) {
    vi.stubEnv("OMB_CLOUD_ROLE", role);
    const made = await createWorkspaceBackupSnapshot(root, { password: PASSWORD, appVersion: "test" }), target = folder();
    const { data } = stagedWorkspaceData(target, (await stageWorkspaceBackup(target, made.path, { password: PASSWORD })).id);
    expect([role, files(data).some((path) => path.toLowerCase().includes("lazurio-archive"))]).toEqual([role, kept]);
    if (!kept) for (const path of files(data)) expect(readFileSync(join(data, path)).includes("Quokka"), path).toBe(false);
  }
}, 120_000);
