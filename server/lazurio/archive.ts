// Keeps the live history short (LZD-0104, B9): past the limit, conversations of finished automatic work go into the archive
// (archive-copy.ts) and then out of the live history by upstream's own removal. Only work whose start was written down goes: a run of
// an automation or of another service, seen here or named by upstream before this archive was there (`adopt`), and what such a run
// handed on. Whatever a person wrote in, pinned, filed or still waits for,
// what goes on, and everything of unknown origin stays, also when that leaves more than the limit; then it says so.
import { mkdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { RoutineRun } from "../routines.ts";
import type { TaskRecord } from "../store.ts";
import { copyTask, digestOf, type ArchiveDirs } from "./archive-copy.ts";
import { ARCHIVE_DATABASE } from "./archive-files.ts";

export const ARCHIVE_LIMIT = 1_000;
/** So long after its end work stays live, for the service that reads its result and a person who looks at once. */
export const ARCHIVE_QUIET_MS = 60 * 60_000;
/** One removal writes upstream's whole file of conversations once, so many go together. */
const BATCH = 200, LOOK = 50, DEPTH = 20;
const OVER: ReadonlySet<string> = new Set(["completed", "failed", "cancelled"]);

type Bot = { id: string; name: string; tasks?: TaskRecord[]; mainThreadId?: string };
export interface ArchiveDeps {
  dirs: ArchiveDirs;
  db: () => DatabaseSync;
  bots: () => readonly Bot[];
  /** The conversation the bot and its person come back to. */
  home: (bot: Bot) => string | undefined;
  /** What this conversation handed on since then, at any depth. */
  handedOn: (threadId: string, since: number) => ReadonlyArray<{ status: string }>;
  /** A wait is armed there, or a message waits to be sent there. */
  waits: (threadId: string) => boolean;
  /** Something runs there right now, or upstream would refuse to remove it for another reason. */
  busy: (botId: string, threadId: string) => boolean;
  /** Upstream's own removal, done when this returns: nobody can write between the last look and it. */
  remove: (botId: string, threadIds: string[]) => void;
  /** Right before a conversation goes: what others still read out of it is kept by them. */
  leaving?: (threadId: string) => void;
  /** The runs upstream still knows, for the history from before this archive. */
  runs?: () => readonly RoutineRun[];
  limit?: number; now?: () => number; log?: (line: string) => void;
  /** Lets the server answer between two conversations. */
  pause?: () => Promise<void>;
}
type Origin = { thread_id: string; bot_id: string; kind: string; run_id: string; request: string | null; routine: string | null; started_at: number; ended_at: number | null; shared: number };
export interface ArchiveStatus { limit: number; live: number; archived: number; /** A pass goes on right now. */ running?: true; lastPassAt?: number; /** More is live than the limit and nothing more of it may go. */ over?: number; /** Why what stays has to, as the last pass that looked for more found it. */ kept?: Record<string, number>; lastError?: string }
export interface ArchivedTask { threadId: string; botId: string; botName: string; title: string; archivedAt: number; createdAt: number; path: string; request?: string; snippet?: string }

export function createArchive(deps: ArchiveDeps) {
  const now = deps.now ?? Date.now, limit = deps.limit ?? ARCHIVE_LIMIT, log = deps.log ?? ((line) => console.log(line)), pause = deps.pause ?? (() => new Promise<void>((done) => { setImmediate(done); }));
  mkdirSync(deps.dirs.archive, { recursive: true, mode: 0o700 });
  const book = new DatabaseSync(join(dirname(deps.dirs.archive), ARCHIVE_DATABASE), { timeout: 5_000 });
  book.exec(`PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;
    CREATE TABLE IF NOT EXISTS origins (thread_id TEXT PRIMARY KEY, bot_id TEXT NOT NULL, kind TEXT NOT NULL, run_id TEXT NOT NULL, request TEXT, routine TEXT, started_at INTEGER NOT NULL, ended_at INTEGER, shared INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS copies (thread_id TEXT PRIMARY KEY, bot_id TEXT NOT NULL, bot_name TEXT NOT NULL, title TEXT NOT NULL, created_at INTEGER NOT NULL, archived_at INTEGER NOT NULL, path TEXT NOT NULL, digest TEXT NOT NULL, request TEXT, removed_at INTEGER);
    CREATE TABLE IF NOT EXISTS uploads (name TEXT NOT NULL, thread_id TEXT NOT NULL, PRIMARY KEY (name, thread_id)) WITHOUT ROWID;
    CREATE VIRTUAL TABLE IF NOT EXISTS texts USING fts5(thread_id UNINDEXED, title, request, body, tokenize = 'unicode61 remove_diacritics 2');`);
  const status: ArchiveStatus = { limit, live: 0, archived: 0 };
  const originOf = (threadId: string) => book.prepare("SELECT * FROM origins WHERE thread_id = ?").get(threadId) as unknown as Origin | undefined;
  const live = () => deps.bots().reduce((sum, bot) => sum + (bot.tasks?.length ?? 0), 0);
  const taskAt = (botId: string, threadId: string) => deps.bots().find((bot) => bot.id === botId)?.tasks?.find((task) => task.threadId === threadId);

  /** From a run's first word of its conversation, so the link is never guessed afterwards. */
  const heard = (run: RoutineRun): void => {
    if (!run.threadId || run.groupId) return;
    const known = originOf(run.threadId), ended = OVER.has(run.status) ? run.finishedAt ?? now() : null;
    if (!known) {
      book.prepare("INSERT INTO origins VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(run.threadId, run.botId, run.webhookId ? "event" : "routine", run.id, run.deliveryId ?? null, run.routineId ?? null, run.startedAt ?? now(), ended, run.sameConversation ? 1 : 0);
    } else if (known.run_id !== run.id) {
      if (!known.shared) book.prepare("UPDATE origins SET shared = 1 WHERE thread_id = ?").run(run.threadId); // it goes on from run to run
    } else if (known.ended_at !== ended) book.prepare("UPDATE origins SET ended_at = ? WHERE thread_id = ?").run(ended, run.threadId);
  };

  /** Once, on the history an older version left. Upstream names the run on a conversation an automation opened, and takes the name
   * away when a person writes there. It forgets only runs that are over, so a run it no longer knows has ended. */
  const adopt = (): void => {
    if ((book.prepare("PRAGMA user_version").get() as { user_version: number }).user_version) return;
    const runs = new Map((deps.runs?.() ?? []).map((run) => [run.id, run])), perThread = new Map<string, number>();
    for (const run of runs.values()) if (run.threadId) perThread.set(run.threadId, (perThread.get(run.threadId) ?? 0) + 1);
    book.exec("BEGIN IMMEDIATE");
    try {
      for (const bot of deps.bots()) for (const task of bot.tasks ?? []) {
        if (!task.routineRunId || originOf(task.threadId)) continue;
        const run = runs.get(task.routineRunId);
        if (run && (run.threadId !== task.threadId || run.groupId)) continue;
        heard(run ?? { id: task.routineRunId, botId: bot.id, threadId: task.threadId, status: "completed", startedAt: task.createdAt, finishedAt: task.updatedAt ?? task.createdAt } as RoutineRun);
        if ((perThread.get(task.threadId) ?? 0) > 1) book.prepare("UPDATE origins SET shared = 1 WHERE thread_id = ?").run(task.threadId);
      }
      book.exec("PRAGMA user_version = 1; COMMIT");
    } catch (error) { book.exec("ROLLBACK"); throw error; }
  };

  /** The run this conversation comes from: its own, or that of whoever handed it on. */
  const rootOf = (task: TaskRecord): Origin | undefined => {
    let at: TaskRecord | undefined = task;
    for (let depth = 0; at && depth < DEPTH; depth++) {
      const own = originOf(at.threadId);
      if (own) return own;
      const by: TaskRecord["openedBy"] = at.openedBy;
      if (by?.kind !== "work" || !by.threadId) return undefined;
      const parent = originOf(by.threadId);
      if (parent) return parent;
      at = taskAt(by.botId, by.threadId);
    }
    return undefined;
  };

  /** Why it has to stay live; undefined when it may go. */
  const stays = (bot: Bot, task: TaskRecord): string | undefined => {
    const root = rootOf(task);
    if (!root) return "unknown origin";
    if (root.shared) return "goes on from run to run";
    if (root.ended_at === null || deps.handedOn(root.thread_id, root.started_at).some((row) => !OVER.has(row.status))) return "not finished";
    if (task.askedAt !== undefined || task.botApi !== undefined) return "somebody wrote there";
    if (task.pinned || task.projectId !== undefined || task.snoozedUntil !== undefined) return "a person keeps it";
    if ((task.activity !== undefined && task.activity !== "idle") || task.setupRequest !== undefined || (task.unread && !task.routineRunId) || deps.waits(task.threadId) || deps.busy(bot.id, task.threadId)) return "something waits there";
    if (deps.home(bot) === task.threadId) return "the bot's main conversation";
    if (Math.max(root.ended_at, task.updatedAt ?? task.createdAt) > now() - ARCHIVE_QUIET_MS) return "ended a moment ago";
    return undefined;
  };

  const keep = async (bot: Bot, task: TaskRecord): Promise<void> => {
    const root = rootOf(task)!;
    const { copy, path } = await copyTask(deps.db(), deps.dirs, { bot, task, origin: { kind: root.kind, run: root.run_id, request: root.request, routine: root.routine, thread: root.thread_id }, now: now() });
    const body = (copy.tables.messages ?? []).map((row) => row.text).filter((text) => typeof text === "string" && text).join("\n");
    book.exec("BEGIN IMMEDIATE");
    try {
      book.prepare("INSERT OR REPLACE INTO copies VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)").run(task.threadId, bot.id, bot.name, task.title, task.createdAt, copy.archivedAt, relative(deps.dirs.archive, path), copy.digest, root.request);
      for (const { kind, name } of copy.files) if (kind === "attachment") book.prepare("INSERT OR IGNORE INTO uploads VALUES (?, ?)").run(name, task.threadId);
      book.prepare("DELETE FROM texts WHERE thread_id = ?").run(task.threadId);
      book.prepare("INSERT INTO texts VALUES (?, ?, ?, ?)").run(task.threadId, task.title, root.request ?? "", body);
      book.exec("COMMIT");
    } catch (error) { book.exec("ROLLBACK"); throw error; }
  };
  type Copy = { thread_id: string; bot_id: string; digest: string };
  const copyOf = (threadId: string) => book.prepare("SELECT thread_id, bot_id, digest FROM copies WHERE thread_id = ? AND removed_at IS NULL").get(threadId) as unknown as Copy | undefined;
  const gone = (threadId: string) => { book.prepare("UPDATE copies SET removed_at = ? WHERE thread_id = ?").run(now(), threadId); };
  const back = (copy: Copy) => {
    book.prepare("DELETE FROM copies WHERE thread_id = ? AND removed_at IS NULL").run(copy.thread_id);
    for (const table of ["texts", "uploads"]) book.prepare(`DELETE FROM ${table} WHERE thread_id = ?`).run(copy.thread_id);
  };

  /** What a stop in the middle left: a copy whose conversation is gone counts, and one of a live conversation does not. */
  const settle = () => {
    for (const copy of book.prepare("SELECT thread_id, bot_id, digest FROM copies WHERE removed_at IS NULL").all() as unknown as Copy[]) {
      if (taskAt(copy.bot_id, copy.thread_id)) back(copy); else gone(copy.thread_id);
    }
  };

  const pass = async (): Promise<ArchiveStatus> => {
    settle(); adopt();
    // The longest untouched first, and no more of them than it takes: each is asked what it still waits for.
    const want = Math.max(0, live() - limit), ready: Array<{ bot: Bot; task: TaskRecord }> = [], kept: Record<string, number> = {};
    const oldest = want ? deps.bots().flatMap((bot) => (bot.tasks ?? []).map((task) => ({ bot, task }))).sort((a, b) => (a.task.updatedAt ?? a.task.createdAt) - (b.task.updatedAt ?? b.task.createdAt)) : [];
    for (let at = 0; at < oldest.length && ready.length < want; at++) {
      if (at % LOOK === LOOK - 1) await pause();
      const why = stays(oldest[at]!.bot, oldest[at]!.task);
      if (why === undefined) ready.push(oldest[at]!); else kept[why] = (kept[why] ?? 0) + 1;
    }
    const copied = new Map<string, string[]>();
    const removal = async (botId: string) => {
      const threadIds = copied.get(botId)!, bot = deps.bots().find((one) => one.id === botId)!;
      copied.delete(botId);
      await pause();
      // From here to the removal nothing waits for anything, so what changed since its copy is seen and stays.
      const same = threadIds.filter((threadId) => { const task = taskAt(botId, threadId), copy = copyOf(threadId); return task && copy && stays(bot, task) === undefined && digestOf(deps.db(), threadId, task) === copy.digest; });
      for (const threadId of same) deps.leaving?.(threadId);
      if (same.length) deps.remove(botId, same);
      for (const threadId of threadIds) { const copy = copyOf(threadId); if (!copy) continue; if (taskAt(botId, threadId)) back(copy); else { gone(threadId); status.archived++; } }
    };
    for (const { bot, task } of ready) {
      await pause();
      const current = taskAt(bot.id, task.threadId);
      if (!current || stays(bot, current) !== undefined) continue;
      await keep(bot, current);
      const waiting = copied.get(bot.id) ?? [];
      copied.set(bot.id, [...waiting, task.threadId]);
      if (waiting.length + 1 >= BATCH) await removal(bot.id);
    }
    for (const botId of copied.keys()) await removal(botId);
    status.live = live();
    if (status.live > limit) Object.assign(status, { over: status.live - limit, kept }); else { delete status.over; delete status.kept; }
    return status;
  };

  let running: Promise<ArchiveStatus> | null = null, told = false;
  return {
    heard,
    stays: (botId: string, threadId: string) => { const bot = deps.bots().find((one) => one.id === botId), task = taskAt(botId, threadId); return bot && task ? stays(bot, task) : "no such conversation"; },
    /** One pass at a time; whoever asks meanwhile gets the same. It never throws. */
    pass: (): Promise<ArchiveStatus> => running ??= pass().then((done) => { delete status.lastError; return done; }, (error: unknown) => { status.lastError = error instanceof Error ? error.message : String(error); return status; }).then((done) => {
      status.lastPassAt = now();
      if (Boolean(done.over || done.lastError) !== told) { told = !told; if (told) log(`[lazurio-archive] ${done.lastError ?? `${done.live} conversations are live, ${done.over} more than the limit, and no more of them may go`}`); }
      return { ...done };
    }).finally(() => { running = null; }),
    status: (): ArchiveStatus => ({ ...status, ...(running ? { running: true as const } : {}), live: live(), archived: Number((book.prepare("SELECT count(*) AS n FROM copies WHERE removed_at IS NOT NULL").get() as { n: number }).n) }),
    /** By its words, in any of its branches or its title, or by the request it came from, which finds all that came of it. */
    search(query: string, options: { botId?: string; limit?: number } = {}): ArchivedTask[] {
      const words = query.match(/[\p{L}\p{N}]+/gu)?.slice(0, 20) ?? [];
      if (!words.length) return [];
      const rows = book.prepare(`SELECT c.*, snippet(texts, 3, '', '', '…', 24) AS snippet FROM texts JOIN copies c ON c.thread_id = texts.thread_id WHERE texts MATCH ? AND c.removed_at IS NOT NULL ${options.botId ? "AND c.bot_id = ?" : ""} ORDER BY rank LIMIT ?`)
        .all(words.map((word) => `"${word}"*`).join(" "), ...(options.botId ? [options.botId] : []), Math.min(100, options.limit ?? 20)) as unknown as Array<{ thread_id: string; bot_id: string; bot_name: string; title: string; created_at: number; archived_at: number; path: string; request: string | null; snippet: string }>;
      return rows.map((row) => ({ threadId: row.thread_id, botId: row.bot_id, botName: row.bot_name, title: row.title, createdAt: row.created_at, archivedAt: row.archived_at, path: join(deps.dirs.archive, row.path), ...(row.request ? { request: row.request } : {}), snippet: row.snippet }));
    },
    /** Where its copy lies; the record holds the way from the archive, so the data folder may move. */
    pathOf(threadId: string): string | undefined {
      const row = book.prepare("SELECT path FROM copies WHERE thread_id = ? AND removed_at IS NOT NULL").get(threadId) as { path: string } | undefined;
      return row && join(deps.dirs.archive, row.path);
    },
    close: () => book.close(),
  };
}
