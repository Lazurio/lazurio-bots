// A conversation goes into the archive whole and comes back whole: every branch, every table of upstream's own database that names it,
// and its files. What is damaged or not the same is never called a copy.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, expect, test } from "vitest";
import * as mdb from "../message-db.ts";
import { copyTask, digestOf, readCopy, restoreTask, verifyCopy, type ArchiveDirs } from "./archive-copy.ts";

const PICTURE = "0f8fad5b-d9cb-469f-a165-70867728950e.png", GONE = "7c9e6679-7425-40de-944b-e07fc1f90ae7.pdf";
const folders: string[] = [], threads: string[] = [];
afterEach(() => { for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true }); mdb.deleteThreads(threads.splice(0)); });
/** Upstream's own connection, with its own schema. */
const db = (): DatabaseSync => { let connection!: DatabaseSync; mdb.writeFollowups((open) => { connection = open; }); return connection; };
let made = 0;

function conversation() {
  const root = mkdtempSync(join(tmpdir(), "lazurio-archive-")), threadId = `archive-${process.pid}-${++made}`;
  folders.push(root); threads.push(threadId);
  const dirs: ArchiveDirs = { archive: join(root, "archive"), attachments: join(root, "attachments"), originals: join(root, "originals"), events: join(root, "events"), native: join(root, "native"), notes: (_bot, thread) => join(root, "notes", `${thread}.md`) };
  for (const folder of ["attachments", "originals", "events", "native", "notes"]) mkdirSync(join(root, folder));
  const say = (id: string, parentId: string | null, text: string, more: object = {}) => mdb.insertMessage(threadId, { id, parentId, at: 1_000 + made, role: "user", kind: "text", text, ...more } as never);
  say("m1", null, "Review the change"); say("m2", "m1", "First try"); say("m3", "m1", "Second try", { images: [`/api/attachments/${PICTURE}`, `/api/attachments/${GONE}`] });
  mdb.setActiveLeaf(threadId, "m3");
  mdb.saveChatFollowup({ id: `f-${threadId}`, kind: "bot", ownerId: "ada", threadId, sendId: "s1", payload: { text: "later" } } as never);
  writeFileSync(join(dirs.attachments, PICTURE), Buffer.from([0, 1, 2, 255])); writeFileSync(join(dirs.originals, PICTURE), "before"); writeFileSync(join(dirs.events, `${threadId}.ndjson`), '{"type":"turn.started"}\n'.repeat(2_000)); writeFileSync(dirs.notes("ada", threadId), "- Agreed on Friday\n");
  const task = { threadId, title: "Review acme/app#7", createdAt: 1, closedBy: { kind: "bot" }, resumeCursors: { claude: "c1" } };
  const keep = () => copyTask(db(), dirs, { bot: { id: "ada", name: "Ada" }, task, origin: { source: "github", id: "review:acme/app#7@abc" }, now: Date.parse("2027-01-31T23:59:00Z") });
  return { root, dirs, threadId, task, say, keep };
}
const wipe = ({ dirs, threadId }: ReturnType<typeof conversation>) => {
  mdb.deleteThread(threadId);
  for (const folder of [dirs.attachments, dirs.originals, dirs.events, dirs.native]) for (const name of readdirSync(folder)) rmSync(join(folder, name));
  rmSync(dirs.notes("ada", threadId));
};

test("a copy holds every branch, what waited, and the files, and a restore gives all of it back", async () => {
  const at = conversation(), { dirs, threadId, task } = at, before = digestOf(db(), threadId, task);
  const live = mdb.readThread(threadId, "none"), event = readFileSync(join(dirs.events, `${threadId}.ndjson`), "utf8");
  const { path, copy } = await at.keep();
  expect(path).toBe(join(dirs.archive, "tasks", "2027-01", `${threadId}.json.gz`));
  expect(copy.digest).toBe(before);
  expect(copy.tables.messages).toHaveLength(3);
  expect(Object.keys(copy.tables)).toEqual(expect.arrayContaining(["chat_followups", "messages", "thread_state"]));
  expect(copy.files.map(({ kind, name, sha256 }) => [kind, name, sha256 !== undefined])).toEqual([["attachment", PICTURE, true], ["original", PICTURE, true], ["attachment", GONE, false], ["events", `${threadId}.ndjson`, true], ["notes", threadId, true]]);

  wipe(at);
  expect(mdb.readThread(threadId, "none").messages).toEqual([]);
  const back = await restoreTask(db(), dirs, path);
  expect(back.task).toEqual(task);
  expect(mdb.readThread(threadId, "none")).toEqual(live);
  expect(digestOf(db(), threadId, task)).toBe(before);
  expect(readFileSync(join(dirs.attachments, PICTURE))).toEqual(Buffer.from([0, 1, 2, 255]));
  expect([readFileSync(join(dirs.originals, PICTURE), "utf8"), readFileSync(join(dirs.events, `${threadId}.ndjson`), "utf8"), readFileSync(dirs.notes("ada", threadId), "utf8")]).toEqual(["before", event, "- Agreed on Friday\n"]);
  // What is live is never written over.
  await expect(restoreTask(db(), dirs, path)).rejects.toThrow();
  expect(digestOf(db(), threadId, task)).toBe(before);
});

test("any later message, branch or title shows in the digest", async () => {
  const at = conversation(), { threadId, task } = at, seen = [(await at.keep()).copy.digest];
  at.say("m4", "m3", "One more thing"); seen.push(digestOf(db(), threadId, task));
  mdb.setActiveLeaf(threadId, "m2"); seen.push(digestOf(db(), threadId, task));
  seen.push(digestOf(db(), threadId, { ...task, title: "Another" }));
  expect(new Set(seen).size).toBe(4);
});

test("a table and a column upstream adds later are kept without a change here", async () => {
  const at = conversation(), connection = db(), { threadId } = at;
  connection.exec("CREATE TABLE IF NOT EXISTS lazurio_test_future (thread_id TEXT, note TEXT, raw BLOB)");
  try {
    connection.prepare("INSERT INTO lazurio_test_future VALUES (?, ?, ?)").run(threadId, "new", Buffer.from([7, 0, 9]));
    const { path, copy } = await at.keep();
    expect(copy.tables.lazurio_test_future).toEqual([{ thread_id: threadId, note: "new", raw: { $base64: "BwAJ" } }]);
    connection.exec("DELETE FROM lazurio_test_future"); wipe(at);
    await restoreTask(connection, at.dirs, path);
    expect(connection.prepare("SELECT raw FROM lazurio_test_future").get()).toEqual({ raw: new Uint8Array([7, 0, 9]) });
  } finally { connection.exec("DROP TABLE lazurio_test_future"); }
});

test("a file two conversations name is kept once, and a damaged one is written anew", async () => {
  const at = conversation(), first = await at.keep(), held = first.copy.files[0]!.sha256!, path = join(at.dirs.archive, "files", held.slice(0, 2), `${held}.gz`), { mtimeMs } = statSync(path);
  await at.keep();
  expect(statSync(path).mtimeMs).toBe(mtimeMs);
  writeFileSync(path, "damaged");
  await expect(verifyCopy(at.dirs, first.path)).rejects.toThrow();
  await at.keep();
  expect((await verifyCopy(at.dirs, first.path)).threadId).toBe(at.threadId);
  expect(readdirSync(join(at.dirs.archive, "files")).filter((name) => name.endsWith(".part"))).toEqual([]);
});

test("a copy that is damaged, changed or misses a file is refused, and nothing of it is put back", async () => {
  const { gzipSync } = await import("node:zlib");
  for (const harm of [
    (path: string) => writeFileSync(path, readFileSync(path).subarray(0, 40)),
    (path: string) => { const copy = readCopy(path); copy.tables.messages![0]!.text = "Something else"; writeFileSync(path, gzipSync(JSON.stringify(copy))); },
    (_path: string, { dirs }: { dirs: ArchiveDirs }) => rmSync(join(dirs.archive, "files"), { recursive: true }),
  ]) {
    const at = conversation(), { path } = await at.keep();
    wipe(at); harm(path, at);
    await expect(restoreTask(db(), at.dirs, path)).rejects.toThrow();
    expect(mdb.readThread(at.threadId, "none").messages).toEqual([]);
    expect(existsSync(join(at.dirs.attachments, PICTURE))).toBe(false);
  }
});
