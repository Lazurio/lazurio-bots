// The whole of one conversation as a file, for the archive of finished automatic work (LZD-0104, B9). Upstream's export has only
// the open branch and no pictures, and its deletion leaves nothing. Here every row of every branch is kept as it was stored,
// whatever table names the conversation, so what a later upstream adds is kept too. A copy counts once it was read back from the
// disk and is the same; it can be put back. Nothing is removed here.
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { open } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip, createGzip, gunzipSync, gzipSync } from "node:zlib";
import { z } from "zod";
import { writeFileAtomic } from "../atomic.ts";
import { STORED_UPLOAD_NAME } from "../message-db-attachment-names.ts";

const blob = z.object({ $base64: z.string() });
const cell = z.union([z.string(), z.number(), z.null(), blob]);
const fileSchema = z.object({
  /** Where it lay: a folder of `ArchiveDirs` and the name in it. */
  kind: z.enum(["attachment", "original", "events", "native", "notes"]), name: z.string(),
  /** Of its content, and the name it has in the archive. Absent when a message names it and it was gone already. */
  sha256: z.string().optional(), bytes: z.number().optional(),
});
const copySchema = z.object({
  version: z.literal(1), archivedAt: z.number(), threadId: z.string(), bot: z.object({ id: z.string(), name: z.string() }),
  /** Upstream's record of the conversation, as it was. */
  task: z.record(z.string(), z.unknown()),
  /** Why it was known to be finished automatic work. */
  origin: z.record(z.string(), z.unknown()),
  tables: z.record(z.string(), z.array(z.record(z.string(), cell))),
  files: z.array(fileSchema),
  /** Of everything a person or a bot could have changed in it. */
  digest: z.string(),
});
export type ArchiveCopy = z.infer<typeof copySchema>;
type Row = Record<string, z.infer<typeof cell>>;
type File = z.infer<typeof fileSchema>;

export interface ArchiveDirs { archive: string; attachments: string; originals: string; events: string; native: string; /** The bot's own notes of a conversation. */ notes: (botId: string, threadId: string) => string }

const sha = (text: string | Uint8Array) => createHash("sha256").update(text).digest("hex");
const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;
const NAMES = new RegExp(STORED_UPLOAD_NAME.source.replace(/^\^|\$$/g, ""), "gi");

/** Every plain table with a `thread_id`; what search builds out of them is built again by itself. */
function tablesOf(db: DatabaseSync): string[] {
  const all = db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND sql IS NOT NULL").all() as Array<{ name: string; sql: string }>;
  const virtual = all.filter(({ sql }) => /^\s*CREATE\s+VIRTUAL/i.test(sql)).map(({ name }) => name);
  return all.map(({ name }) => name).filter((name) => !virtual.some((of) => name === of || name.startsWith(`${of}_`)))
    .filter((name) => (db.prepare("SELECT name FROM pragma_table_info(?)").all(name) as Array<{ name: string }>).some((column) => column.name === "thread_id")).sort();
}

function rowsOf(db: DatabaseSync, threadId: string): Record<string, Row[]> {
  const tables: Record<string, Row[]> = {};
  for (const name of tablesOf(db)) {
    const rows = db.prepare(`SELECT * FROM ${quoted(name)} WHERE thread_id = ? ORDER BY rowid`).all(threadId) as Array<Record<string, unknown>>;
    if (rows.length) tables[name] = rows.map((row) => Object.fromEntries(Object.entries(row).map(([column, value]) => [column, value instanceof Uint8Array ? { $base64: Buffer.from(value).toString("base64") } : value as string | number | null])));
  }
  return tables;
}

/** Changes with any message, branch, title or state of it, so a copy and what is live can be compared right before a removal. */
export const digestOf = (db: DatabaseSync, threadId: string, task: object): string => sha(JSON.stringify([rowsOf(db, threadId), task]));

const fileAt = (dirs: ArchiveDirs, hash: string) => join(dirs.archive, "files", hash.slice(0, 2), `${hash}.gz`);
const copyAt = (dirs: ArchiveDirs, threadId: string, archivedAt: number) => join(dirs.archive, "tasks", new Date(archivedAt).toISOString().slice(0, 7), `${threadId}.json.gz`);
const liveAt = (dirs: ArchiveDirs, { kind, name }: File, botId: string) => kind === "notes" ? dirs.notes(botId, name) : join(dirs[({ attachment: "attachments", original: "originals", events: "events", native: "native" } as const)[kind]], name);

/** A rename is on the disk only once its folder is. */
async function syncFolder(path: string): Promise<void> {
  const folder = await open(path, "r");
  try { await folder.sync(); } finally { await folder.close(); }
}

/** Its content under its own hash, once for all conversations; on the disk before this resolves. */
async function keepFile(dirs: ArchiveDirs, file: File, from: string): Promise<File> {
  const hash = createHash("sha256"), part = join(dirs.archive, "files", `.${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.part`);
  let bytes = 0;
  mkdirSync(dirname(part), { recursive: true, mode: 0o700 });
  try {
    await pipeline(createReadStream(from), new Transform({ transform(chunk: Buffer, _encoding, done) { hash.update(chunk); bytes += chunk.length; done(null, chunk); } }), createGzip(), createWriteStream(part, { mode: 0o600 }));
    const sha256 = hash.digest("hex"), at = fileAt(dirs, sha256);
    // One that is there and damaged is written anew, or nothing that names it could ever be archived.
    if (!existsSync(at) || await contentHash(at).catch(() => "") !== sha256) {
      const handle = await open(part, "r+");
      try { await handle.sync(); } finally { await handle.close(); }
      mkdirSync(dirname(at), { recursive: true, mode: 0o700 });
      renameSync(part, at);
      await syncFolder(dirname(at));
    }
    return { ...file, sha256, bytes };
  } finally { rmSync(part, { force: true }); }
}

async function contentHash(path: string): Promise<string> {
  const hash = createHash("sha256");
  await pipeline(createReadStream(path), createGunzip(), async (source: AsyncIterable<Buffer>) => { for await (const chunk of source) hash.update(chunk); });
  return hash.digest("hex");
}

export function readCopy(path: string): ArchiveCopy { return copySchema.parse(JSON.parse(gunzipSync(readFileSync(path)).toString("utf8"))); }

/** Throws unless the disk gives back exactly this copy and every file of it. */
export async function verifyCopy(dirs: ArchiveDirs, path: string, expected?: ArchiveCopy): Promise<ArchiveCopy> {
  const copy = readCopy(path);
  if (sha(JSON.stringify([copy.tables, copy.task])) !== copy.digest) throw new Error(`the copy of ${copy.threadId} does not hold together`);
  if (expected && JSON.stringify(copy) !== JSON.stringify(copySchema.parse(JSON.parse(JSON.stringify(expected))))) throw new Error(`the disk holds another copy of ${copy.threadId} than was written`);
  for (const { sha256, name } of copy.files) if (sha256 && await contentHash(fileAt(dirs, sha256)) !== sha256) throw new Error(`the file ${name} of ${copy.threadId} is damaged`);
  return copy;
}

/** Keeps one conversation and reads it back. Resolves with where the copy lies; what it throws leaves everything live as it was. */
export async function copyTask(db: DatabaseSync, dirs: ArchiveDirs, what: { bot: { id: string; name: string }; task: { threadId: string } & object; origin: Record<string, unknown>; now: number }): Promise<{ path: string; copy: ArchiveCopy }> {
  const { threadId } = what.task, task = JSON.parse(JSON.stringify(what.task)) as Record<string, unknown>, tables = rowsOf(db, threadId), digest = sha(JSON.stringify([tables, task]));
  const named = new Set<string>();
  for (const match of JSON.stringify(tables).matchAll(NAMES)) named.add(match[0]);
  const wanted: File[] = [...named].sort().flatMap((name): File[] => [{ kind: "attachment", name }, { kind: "original", name }]);
  wanted.push({ kind: "events", name: `${threadId}.ndjson` }, { kind: "native", name: `${threadId}.ndjson` }, { kind: "notes", name: threadId });
  const files: File[] = [];
  for (const file of wanted) {
    const from = liveAt(dirs, file, what.bot.id);
    if (existsSync(from)) files.push(await keepFile(dirs, file, from));
    else if (file.kind === "attachment") files.push(file);
  }
  const copy: ArchiveCopy = { version: 1, archivedAt: what.now, threadId, bot: { id: what.bot.id, name: what.bot.name }, task, origin: what.origin, tables, files, digest };
  const path = copyAt(dirs, threadId, what.now);
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileAtomic(path, gzipSync(JSON.stringify(copy)), { mode: 0o600 });
  await syncFolder(dirname(path));
  await verifyCopy(dirs, path, copy);
  return { path, copy };
}

/** Puts a conversation back where it was: its rows in one transaction, and the files that are gone. Resolves with upstream's record of it, which the caller gives back to its bot. */
export async function restoreTask(db: DatabaseSync, dirs: ArchiveDirs, path: string): Promise<ArchiveCopy> {
  const copy = await verifyCopy(dirs, path);
  for (const file of copy.files) {
    const to = liveAt(dirs, file, copy.bot.id);
    if (!file.sha256 || existsSync(to)) continue;
    mkdirSync(dirname(to), { recursive: true });
    const part = `${to}.restoring`;
    await pipeline(createReadStream(fileAt(dirs, file.sha256)), createGunzip(), createWriteStream(part, { mode: 0o600 }));
    renameSync(part, to);
  }
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const [table, rows] of Object.entries(copy.tables)) for (const row of rows) {
      const columns = Object.keys(row);
      db.prepare(`INSERT INTO ${quoted(table)} (${columns.map(quoted).join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`)
        .run(...columns.map((column): SQLInputValue => { const value = row[column]!; return value !== null && typeof value === "object" ? Buffer.from(value.$base64, "base64") : value; }));
    }
    db.exec("COMMIT");
  } catch (error) { db.exec("ROLLBACK"); throw error; }
  return copy;
}
