// The archive goes through upstream's own backup and restore: whole into another folder, and not at all into a team's export.
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, expect, test, vi } from "vitest";
import { CLOUD_NOBODY_KEY } from "../cloud-sharing.ts";
import type { RoutineRun } from "../routines.ts";
import type { TaskRecord } from "../store.ts";
import { applyPendingWorkspaceRestore, commitPendingWorkspaceRestore, createWorkspaceBackup, createWorkspaceBackupSnapshot, stagedWorkspaceData, stageWorkspaceBackup } from "../workspace-backup.ts";
import { WorkspaceBackupMaintenance } from "../workspace-backup-maintenance.ts";
import { createWorkspaceBackupRoutes } from "../workspace-backup-http.ts";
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
  messages.prepare("INSERT INTO messages VALUES ('private-run', 'm1', ?, ?)").run(SECRET, JSON.stringify({ text: SECRET, images: [`/api/attachments/${PICTURE}`, "/api/attachments/7c9e6679-7425-40de-944b-e07fc1f90ae7.png"] }));
  archive.heard({ id: "r1", botId: "ada", threadId: "private-run", status: "completed", startedAt: 1, finishedAt: 2 } as RoutineRun);
  expect(await archive.pass()).toMatchObject({ archived: 1, live: 0 });
  return { root, archive, messages };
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

/** The export a browser starts: in pieces, and it can go on after it was cut off. */
async function resumable(root: string): Promise<string> {
  const maintenance = new WorkspaceBackupMaintenance();
  const routes = createWorkspaceBackupRoutes({ dataDir: root, appVersion: "test", restored: {}, chunkMaxEntries: 400, authorized: () => true, status: () => ({ busy: maintenance.active, pendingRestore: maintenance.pendingRestore }), readBody: async (req) => { const parts: Buffer[] = []; for await (const part of req) parts.push(part as Buffer); return JSON.parse(Buffer.concat(parts).toString() || "{}"); },
    exclusive: (work, keepLocked) => maintenance.run(work, { idle: () => true, pause: () => {}, resume: () => {}, flush: async () => {} }, keepLocked) });
  const server = createServer(async (req, res) => { res.setHeader("connection", "close"); if (!await routes(req, res, new URL(req.url!, "http://x").pathname, { kind: "local", scopes: ["admin", "client"] } as never)) res.writeHead(404).end(); });
  await new Promise<void>((ready) => { server.listen(0, "127.0.0.1", ready); });
  try {
    const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/workspace-backup`, job = `${url}/export-jobs/${randomUUID()}`;
    await fetch(job, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: PASSWORD }) });
    for (;;) {
      const done = await (await fetch(job)).json() as { state: string; id: string; archiveFormat?: number };
      if (done.state === "running") { await new Promise((again) => { setTimeout(again, 40); }); continue; }
      expect(done).toMatchObject({ state: "ready", archiveFormat: 2 });
      const path = join(folder(), "export.ombbackup");
      writeFileSync(path, Buffer.from(await (await fetch(`${url}/download/${done.id}`)).arrayBuffer()));
      return path;
    }
  } finally { await routes.shutdown(); server.closeAllConnections(); server.close(); }
}

test.each([["at once", (root: string) => createWorkspaceBackupSnapshot(root, { password: PASSWORD, appVersion: "test" }).then((made) => made.path)], ["in pieces", resumable]] as const)(
  "a team's export %s holds nothing of a member's archived run: not its upload, its work folder nor its result", async (_how, exported) => {
    const { root, messages } = await archived(), SHARED = "7c9e6679-7425-40de-944b-e07fc1f90ae7.png";
    const put = (path: string, text: string) => { mkdirSync(join(root, path, ".."), { recursive: true }); writeFileSync(join(root, path), text); };
    // All that may still lie there after the conversation itself has gone.
    for (const path of [`attachment-originals/${PICTURE}`, "task-workspaces/ada/private-run/notes.txt", "lazurio-work/work/one.json"]) put(path, SECRET);
    put("bots.json", JSON.stringify([{ id: "ada", name: "Ada", threadId: "team", tasks: [{ threadId: "team" }] }])); put("groups.json", "[]"); put("thread-starters.json", JSON.stringify({ team: CLOUD_NOBODY_KEY }));
    // An upload the archived run used and the team still does.
    put(`attachments/${SHARED}`, "the team's picture");
    messages.prepare("INSERT INTO messages VALUES ('team', 'm1', 'Ours', ?)").run(JSON.stringify({ text: "Ours", images: [`/api/attachments/${SHARED}`] }));
    for (const role of ["team", ""]) {
      vi.stubEnv("OMB_CLOUD_ROLE", role);
      const target = folder(), { data } = stagedWorkspaceData(target, (await stageWorkspaceBackup(target, await exported(root), { password: PASSWORD })).id), all = files(data);
      const told = all.filter((path) => readFileSync(join(data, path)).includes("Quokka")).sort();
      if (role === "team") expect(told).toEqual([]);
      else expect(told).toEqual(expect.arrayContaining([join("attachment-originals", PICTURE), join("attachments", PICTURE), join("lazurio-work", "work", "one.json"), join("task-workspaces", "ada", "private-run", "notes.txt")]));
      expect([role, all.some((path) => path.startsWith("lazurio-archive"))]).toEqual([role, role === ""]);
      expect(all).toContain(join("attachments", SHARED));
    }
  }, 120_000);
