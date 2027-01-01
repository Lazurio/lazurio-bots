// The archive (archive.ts) in the running server: when it looks, what it asks of upstream, and its addresses for an admin. It removes
// with the function upstream itself removes with, after the same questions its address asks.
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { ARCHIVE_ADDRESS } from "../../shared/lazurio/archive.ts";
import { layerOn } from "../../shared/lazurio/areas.ts";
import { KEPT_ORIGINALS_DIR } from "../attachment-originals.ts";
import { ATTACHMENTS_DIR } from "../attachments.ts";
import { EVENTS_DIR, NATIVE_DIR } from "../config.ts";
import { threadNotesPath } from "../memory-store.ts";
import { chatFollowups } from "../message-db.ts";
import { workspaceDir } from "../workspace.ts";
import { PASS, type RouteHandler } from "../routes/table.ts";
import type { RoutineRun } from "../routines.ts";
import type { TaskRecord } from "../store.ts";
import { memoryHomeThread } from "../main-thread.ts";
import { readCopy } from "./archive-copy.ts";
import { ARCHIVE_FOLDER } from "./archive-files.ts";
import { archiveReadBy, readable } from "./archive-recall.ts";
import { ARCHIVE_LIMIT, createArchive } from "./archive.ts";
import { listenToRuns, workLeaves } from "./work-heard.ts";

const BASE = ARCHIVE_ADDRESS, ONE = /^\/api\/lazurio\/archive\/([\w-]{1,80})(\/messages)?$/u, EVERY_MS = 10 * 60_000, FIRST_MS = 5 * 60_000, ANSWER_MS = 20_000;

type Bot = { id: string; name: string; tasks?: TaskRecord[]; mainThreadChoice?: string };
export interface ArchiveHostDeps {
  dataDir: string;
  store: { readonly bots: readonly Bot[] };
  deleteTasks: (botId: string, threadIds: string[]) => unknown;
  /** What upstream's address refuses to remove (server/routes/tasks.ts). */
  busy: (botId: string, threadId: string) => boolean;
  coordinator: { job(threadId: string, since: number): { rows: ReadonlyArray<{ status: string }> } };
  /** The waits that are armed. */
  waits: () => ReadonlyArray<{ threadId: string }>;
  /** The runs upstream knows of. */
  runs?: () => readonly RoutineRun[];
  /** Refuses while a backup or a restore owns the data. */
  claim: () => () => void;
  env?: NodeJS.ProcessEnv;
}

/** A number from the environment, for a trial and for a bot with more work than most; the default everywhere else. */
export function liveLimit(env: NodeJS.ProcessEnv): number {
  const given = env.LAZURIO_BOTS_LIVE_LIMIT ?? "";
  return /^\d{1,6}$/.test(given) ? Number(given) : ARCHIVE_LIMIT;
}

export function lazurioArchive(deps: ArchiveHostDeps): RouteHandler {
  if (!layerOn()) return async () => PASS;
  const { store } = deps;
  let messages: DatabaseSync | undefined;
  const archive = createArchive({
    dirs: { archive: join(deps.dataDir, ARCHIVE_FOLDER), attachments: ATTACHMENTS_DIR, originals: KEPT_ORIGINALS_DIR, events: EVENTS_DIR, native: NATIVE_DIR, notes: (botId, threadId) => join(workspaceDir(botId), threadNotesPath(threadId)) },
    db: () => messages ??= new DatabaseSync(join(deps.dataDir, "messages.db"), { readOnly: true, timeout: 5_000 }),
    bots: () => store.bots, home: (bot) => memoryHomeThread(bot.tasks ?? [], (bot as Bot).mainThreadChoice), 
    handedOn: (threadId, since) => deps.coordinator.job(threadId, since).rows, leaving: workLeaves, limit: liveLimit(deps.env ?? process.env),
    waits: (threadId) => deps.waits().some((wait) => wait.threadId === threadId) || chatFollowups().some((line) => line.threadId === threadId && line.status !== "cancelled"),
    runs: deps.runs, busy: deps.busy, remove: (botId, threadIds) => { deps.deleteTasks(botId, threadIds); },
  });
  archiveReadBy(archive);
  // What it cannot write must not stop the run.
  listenToRuns("archive", (run) => { try { archive.heard(run); } catch (error) { console.error(`[lazurio-archive] the start of ${run.id} could not be written, so its conversation stays live`, error); } });
  const look = async () => {
    let release: () => void;
    try { release = deps.claim(); } catch { return; }
    try { await archive.pass(); } finally { release(); }
  };
  setTimeout(() => { void look(); setInterval(() => { void look(); }, EVERY_MS).unref(); }, FIRST_MS).unref();

  return async ({ res, url, path, method, json }) => {
    if (path !== BASE && !path.startsWith(`${BASE}/`)) return PASS;
    res.setHeader("cache-control", "no-store");
    if (path === BASE && method === "GET") return json(res, 200, archive.status());
    // The first one on a long history takes minutes, longer than anybody waits for an answer: the status then says that it goes on.
    if (path === `${BASE}/pass` && method === "POST") { await Promise.race([look(), new Promise((done) => { setTimeout(done, ANSWER_MS).unref(); })]); return json(res, 200, archive.status()); }
    if (path === `${BASE}/search` && method === "GET") return json(res, 200, { found: archive.search(url.searchParams.get("q") ?? "", { botId: url.searchParams.get("bot") ?? undefined }).map((hit) => ({ ...hit, path: undefined })) });
    const [, at, read] = ONE.exec(path) ?? [], file = at && method === "GET" ? archive.pathOf(at) : undefined;
    if (file) return json(res, 200, read ? readable(readCopy(file)) : readCopy(file));
    return json(res, 404, { error: "no such conversation in the archive", code: "address" });
  };
}
