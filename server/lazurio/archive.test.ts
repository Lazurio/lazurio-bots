// What goes into the archive and what never does, on upstream's own message database and a stand-in for its store. Through the running
// server: archive.e2e.test.ts.
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, expect, test } from "vitest";
import * as mdb from "../message-db.ts";
import type { RoutineRun } from "../routines.ts";
import type { TaskRecord } from "../store.ts";
import { readCopy } from "./archive-copy.ts";
import { readable } from "./archive-recall.ts";
import { ARCHIVE_QUIET_MS, createArchive, type ArchiveDeps } from "./archive.ts";

const folders: string[] = [], open: Array<{ close(): void }> = [];
afterEach(() => { for (const one of open.splice(0)) one.close(); for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true }); });
const db = (): DatabaseSync => { let connection!: DatabaseSync; mdb.writeFollowups((to) => { connection = to; }); return connection; };
let made = 0;

function world(limit = 0, root = mkdtempSync(join(tmpdir(), "lazurio-archive-"))) {
  if (!folders.includes(root)) folders.push(root);
  const ada = { id: "ada", name: "Ada", tasks: [] as TaskRecord[] }, bob = { id: "bob", name: "Bob", tasks: [] as TaskRecord[] }, bots = [ada, bob];
  const w = { now: 10 * ARCHIVE_QUIET_MS, rows: new Map<string, Array<{ status: string }>>(), waiting: new Set<string>(), home: "", told: [] as string[], leaving: [] as string[], removals: [] as string[][], busy: new Set<string>(), runs: [] as RoutineRun[], during: null as null | (() => void), pausing: null as null | (() => void) };
  const at = (botId: string, threadId: string) => bots.find((bot) => bot.id === botId)!.tasks.find((task) => task.threadId === threadId)!;
  const deps: ArchiveDeps = {
    dirs: { archive: join(root, "archive"), attachments: join(root, "a"), originals: join(root, "o"), events: join(root, "e"), native: join(root, "n"), notes: (_bot, thread) => join(root, "notes", thread) },
    db, bots: () => bots, home: () => w.home, handedOn: (threadId) => w.rows.get(threadId) ?? [], waits: (threadId) => w.waiting.has(threadId),
    busy: (_bot, threadId) => w.busy.has(threadId), runs: () => w.runs,
    remove: (botId, threadIds) => { w.during?.(); w.removals.push(threadIds); const bot = bots.find((one) => one.id === botId)!; bot.tasks = bot.tasks.filter((task) => !threadIds.includes(task.threadId)); mdb.deleteThreads(threadIds); },
    leaving: (threadId) => { w.leaving.push(threadId); }, limit, now: () => w.now, log: (line) => { w.told.push(line); }, pause: async () => { w.pausing?.(); },
  };
  const start = () => { const archive = createArchive(deps); open.push(archive); return archive; };
  let archive = start();
  const say = (threadId: string, text: string, parentId: string | null = null) => mdb.insertMessage(threadId, { id: `m${++made}`, parentId, at: w.now, role: "bot", kind: "text", text } as never);
  const add = (bot: typeof ada, more: Partial<TaskRecord> = {}, text = "Reviewed.") => { const threadId = `t-${process.pid}-${++made}`, task = { threadId, title: `Task ${made}`, createdAt: made, resumeCursors: {}, ...more } as TaskRecord; bot.tasks.push(task); say(threadId, text); return task; };
  const ran = (bot: typeof ada, more: Partial<RoutineRun> = {}, task: Partial<TaskRecord> = {}, text?: string) => {
    const made = add(bot, { routineRunId: "r", ...task }, text), run = { id: `run-${made.threadId}`, botId: bot.id, routineId: "x", threadId: made.threadId, status: "running", startedAt: 5, ...more } as RoutineRun;
    archive.heard(run); archive.heard({ ...run, status: more.status ?? "completed", finishedAt: 6 } as RoutineRun); return made;
  };
  return { w, ada, bob, bots, add, ran, say, root, at, get archive() { return archive; }, restart: () => { archive.close(); open.splice(open.indexOf(archive), 1); archive = start(); }, live: () => bots.flatMap((bot) => bot.tasks.map((task) => task.threadId)) };
}

test("finished automatic work goes, with what it handed on, and is found again by its words", async () => {
  const { archive, w, ada, bob, ran, add, say, live } = world();
  const root = ran(ada, { webhookId: "h", deliveryId: "review:acme/app#7@abc" }, { title: "Posudek změny", activity: "idle" }, "Žluťoučký kůň prošel.");
  const helper = add(bob, { openedBy: { kind: "work", botId: "ada", name: "Ada", threadId: root.threadId } as never }, "Helper read the tests"), deeper = add(ada, { openedBy: { kind: "work", botId: "bob", name: "Bob", threadId: helper.threadId } as never });
  say(root.threadId, "An abandoned branch about turtles");
  db().prepare("INSERT OR REPLACE INTO thread_state VALUES (?, (SELECT id FROM messages WHERE thread_id = ? ORDER BY rowid LIMIT 1))").run(root.threadId, root.threadId);
  expect(await archive.pass()).toMatchObject({ live: 0, archived: 3 });
  expect(live()).toEqual([]);
  expect(w.leaving.sort()).toEqual([root.threadId, helper.threadId, deeper.threadId].sort());
  for (const [query, threadId] of [["zlutoucky", root.threadId], ["TURTLE", root.threadId], ["posudek", root.threadId], ["helper tests", helper.threadId]] as const) expect(archive.search(query).map((hit) => hit.threadId), query).toEqual([threadId]);
  // To be read by a person: every version of an answer, and which of them the conversation did not end on.
  const read = readable(readCopy(archive.pathOf(root.threadId)!));
  expect(read.messages.map((one) => [one.text, one.otherVersion])).toEqual(expect.arrayContaining([["An abandoned branch about turtles", true], ["Žluťoučký kůň prošel.", undefined]]));
  // A request finds all that came of it.
  expect(archive.search("acme/app#7").map((hit) => hit.threadId).sort()).toEqual([root.threadId, helper.threadId, deeper.threadId].sort());
  expect(archive.search("turtles", { botId: "bob" })).toEqual([]);
  expect(archive.search('") OR 1 --')).toEqual([]);
  expect(archive.search("kun")[0]).toMatchObject({ botName: "Ada", title: "Posudek změny", request: "review:acme/app#7@abc", snippet: expect.stringContaining("kůň") });
  expect(readCopy(archive.pathOf(root.threadId)!).origin).toMatchObject({ kind: "event", request: "review:acme/app#7@abc" });
});

test("the history an older version left: what upstream itself calls a run's conversation goes, everything else of it stays", async () => {
  const it = world(), { w, ada, bob, add, live } = it;
  const run = (task: TaskRecord, more: Partial<RoutineRun> = {}) => { w.runs.push({ id: task.routineRunId, botId: "ada", routineId: "x", threadId: task.threadId, status: "completed", startedAt: 5, finishedAt: 6, ...more } as RoutineRun); return task; };
  const known = run(add(ada, { routineRunId: "a" }), { webhookId: "h", deliveryId: "review:acme/app#9@abc" }), forgotten = add(ada, { routineRunId: "b", updatedAt: 7 }), helper = add(bob, { openedBy: { kind: "work", botId: "ada", name: "Ada", threadId: known.threadId } as never });
  const person = add(ada, { askedAt: 3 }), wrote = run(add(ada, { routineRunId: "c", askedAt: 9 })), going = run(add(ada, { routineRunId: "d" }), { status: "waiting", finishedAt: undefined }), elsewhere = run(add(ada, { routineRunId: "e" }), { threadId: "another" }), twice = run(add(ada, { routineRunId: "f" }));
  w.runs.push({ id: "f0", botId: "ada", routineId: "x", threadId: twice.threadId, status: "completed", startedAt: 1, finishedAt: 2 } as RoutineRun);
  expect(await it.archive.pass()).toMatchObject({ archived: 3, live: 5, over: 5, kept: { "unknown origin": 2, "somebody wrote there": 1, "not finished": 1, "goes on from run to run": 1 } });
  expect(live().sort()).toEqual([person, wrote, going, elsewhere, twice].map((task) => task.threadId).sort());
  expect(it.archive.search("acme/app#9").map((hit) => hit.threadId).sort()).toEqual([known.threadId, helper.threadId].sort());
  expect(readCopy(it.archive.pathOf(forgotten.threadId)!).origin).toMatchObject({ kind: "routine", run: "b" });
  // The one still going then ends as any other does, and nothing is taken over a second time.
  it.archive.heard({ ...w.runs.find((one) => one.id === "d")!, status: "completed", finishedAt: 8 });
  const later = add(ada, { routineRunId: "never heard of" });
  it.restart();
  await it.archive.pass();
  expect(live()).not.toContain(going.threadId); expect(live()).toContain(later.threadId);
});

test("nothing goes while the history is short, and only as much as it takes, the longest untouched first", async () => {
  const { archive, ada, ran, live } = world(2);
  const first = ran(ada, {}, { updatedAt: 30 }), second = ran(ada, {}, { updatedAt: 10 });
  expect(await archive.pass()).toMatchObject({ live: 2, archived: 0 });
  const third = ran(ada, {}, { updatedAt: 20 }), fourth = ran(ada, {}, { updatedAt: 40 });
  await archive.pass();
  expect(live()).toEqual([first.threadId, fourth.threadId]);
  expect(archive.search("Reviewed").map((hit) => hit.threadId).sort()).toEqual([second.threadId, third.threadId].sort());
});

test("what a person has a part in, what goes on and what nobody knows the start of stays, and that is said once", async () => {
  const it = world(), { archive, w, ada, add, ran } = it, recent = w.now - 1_000;
  await archive.pass(); // an older history is taken over by now, so a run nobody heard of is not
  const kept: Array<[string, TaskRecord]> = [
    ["unknown origin", add(ada)], ["unknown origin", add(ada, { routineRunId: "never heard of" })], ["unknown origin", add(ada, { openedBy: { kind: "work", botId: "ada", name: "Ada", threadId: "nobody-knows" } as never })],
    ["somebody wrote there", ran(ada, {}, { askedAt: 4 })], ["a person keeps it", ran(ada, {}, { pinned: true })], ["a person keeps it", ran(ada, {}, { projectId: "p" })], ["a person keeps it", ran(ada, {}, { snoozedUntil: 9 })],
    ["something waits there", ran(ada, {}, { activity: "waiting-on-you" })], ["something waits there", ran(ada, {}, { routineRunId: undefined, unread: true })],
    ["ended a moment ago", ran(ada, {}, { updatedAt: recent })], ["goes on from run to run", ran(ada, { sameConversation: true })], ["not finished", ran(ada, { status: "waiting" })],
  ];
  const armed = ran(ada), main = ran(ada), working = ran(ada), again = ran(ada), turning = ran(ada);
  w.waiting.add(armed.threadId); w.busy.add(turning.threadId); w.home = main.threadId; w.rows.set(working.threadId, [{ status: "completed" }, { status: "running" }]);
  archive.heard({ id: "another", botId: "ada", threadId: again.threadId, status: "running" } as RoutineRun);
  kept.push(["something waits there", armed], ["something waits there", turning], ["the bot's main conversation", main], ["not finished", working], ["goes on from run to run", again]);
  for (const [why, task] of kept) expect([task.title, archive.stays("ada", task.threadId)]).toEqual([task.title, why]);
  expect(await archive.pass()).toMatchObject({ live: kept.length, over: kept.length, archived: 0, kept: { "unknown origin": 3, "not finished": 2, "goes on from run to run": 2 } });
  await archive.pass();
  expect(w.told).toEqual([expect.stringContaining(`${kept.length} more than the limit`)]);
  expect(it.w.removals).toEqual([]);
});

test("what somebody writes in, or what starts there, after its copy stays live, and its copy does not count", async () => {
  for (const change of ["a message", "a title", "a turn", "a pin"]) {
    const { archive, w, ada, ran, say, live } = world(), task = ran(ada), other = ran(ada);
    let pauses = 0;
    // The first conversation is copied by the second pause; the last one comes right before the removal.
    w.pausing = () => { if (++pauses !== 3) return; if (change === "a message") say(task.threadId, "Wait, one more thing"); else if (change === "a title") task.title = "Mine"; else if (change === "a turn") w.busy.add(task.threadId); else task.pinned = true; };
    await archive.pass();
    expect([change, live()]).toEqual([change, [task.threadId]]);
    expect(w.removals).toEqual([[other.threadId]]);
    expect(archive.search("Reviewed").map((hit) => hit.threadId)).toEqual([other.threadId]);
    expect(archive.pathOf(task.threadId)).toBeUndefined();
  }
});

test("a stop at any point loses nothing, and the next pass goes on", async () => {
  const it = world(), { w, ada, ran, live } = it, task = ran(ada);
  // It ends between the copy and the removal.
  w.during = () => { throw new Error("the process ended"); };
  expect(await it.archive.pass()).toMatchObject({ lastError: "the process ended" });
  expect([live(), it.archive.pathOf(task.threadId), it.archive.search("Reviewed")]).toEqual([[task.threadId], undefined, []]);
  w.during = null; it.restart();
  expect(await it.archive.pass()).toMatchObject({ live: 0, archived: 1 });
  // It ends after the removal and before that was written: the copy counts.
  const next = ran(ada); w.during = () => { ada.tasks = ada.tasks.filter((one) => one !== next); mdb.deleteThread(next.threadId); throw new Error("the process ended"); };
  await it.archive.pass();
  w.during = null; it.restart();
  await it.archive.pass();
  expect(existsSync(it.archive.pathOf(next.threadId)!)).toBe(true);
  expect(it.archive.status()).toMatchObject({ archived: 2, live: 0 });
});
