// The contract of lazurio/work.md on made-up runs: what each end and each wait is called, and what a stop ends first. Through the running
// server, with restarts: work.e2e.test.ts.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { ROUTINE_TURN_GONE } from "../routine-occurrences.ts";
import type { RoutineRun } from "../routines.ts";
import type { WebhookTrigger } from "../webhooks.ts";
import { causeOf, createWork, resultOf, type WorkDeps } from "./work.ts";
import { workHeard, workLeaves } from "./work-heard.ts";

const run = (more: Partial<RoutineRun> = {}) => ({ id: "r1", webhookId: "h1", deliveryId: "review:acme/app#1@abc", botId: "ada", status: "running", createdAt: 1_000, startedAt: 2_000, threadId: "t1", ...more }) as RoutineRun;

test("every end has a fixed word, and a retry of Bots' own is told from an end", () => {
  const cases: Array<[Partial<RoutineRun>, string | undefined, string | undefined]> = [
    [{ status: "completed" }, "Reviewed.", undefined], [{ status: "completed" }, " ", "no-result"], [{ status: "completed" }, undefined, "no-result"],
    [{ status: "cancelled" }, "x", "stopped"], [{ status: "running" }, undefined, undefined], [{ status: "queued" }, undefined, undefined],
    [{ status: "queued", retried: "usage_limit" }, undefined, "limit"], [{ status: "queued", retried: "restarted" }, undefined, "server"], [{ status: "queued", retried: "stalled" }, undefined, "model"],
    [{ status: "failed", errorCode: "routines.server.signedOut" }, undefined, "sign-in"], [{ status: "failed", errorCode: "routines.server.overLimit" }, undefined, "time-limit"],
    [{ status: "failed", errorCode: "routines.server.stillBusy" }, undefined, "not-started"],
    [{ status: "failed", errorCode: "routines.server.failedAfterRetry", retried: "provider" }, undefined, "model"], [{ status: "failed", errorCode: "routines.server.failedAfterRetry", retried: "failed" }, undefined, "model"],
    [{ status: "failed", errorCode: "routines.server.failedAfterRetry", retried: "provider", error: `Failed after one automatic retry: ${ROUTINE_TURN_GONE}` }, undefined, "server"],
    [{ status: "failed", error: "/home/somebody/secret is missing" }, undefined, "failed"],
  ];
  for (const [fields, said, cause] of cases) expect(causeOf(run(fields), said), JSON.stringify(fields)).toBe(cause);
});

test("a result is the last line alone, written exactly", () => {
  expect(resultOf("Done.\n\nLAZURIO-RESULT approved https://github.com/acme/app/pull/1#r2\n")).toEqual({ kind: "approved", url: "https://github.com/acme/app/pull/1#r2" });
  expect(resultOf("LAZURIO-RESULT blocked")).toEqual({ kind: "blocked" });
  for (const text of [undefined, "", "LAZURIO-RESULT approved https://a.example\nand more", "LAZURIO-RESULT approved http://a.example", "say LAZURIO-RESULT approved", "LAZURIO-RESULT Approved"]) expect(resultOf(text)).toBeUndefined();
});

test("what an older MausBot had begun is found under its id, goes on here and is not begun again", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "lazurio-work-")), old = (id: string, more: Partial<RoutineRun>) => run({ id, webhookId: "old", deliveryId: `gh:${id}`, threadId: `t-${id}`, ...more });
  const runs = [old("going", {}), old("again", { status: "queued", retried: "restarted", retryAt: 9_000 }), old("just", { status: "failed", finishedAt: 7_000 - 60_000 + 3_600_000 }), old("long", { status: "completed", finishedAt: 7_000 - 1 }), old("other", { webhookId: "a person's" }), old("nameless", { deliveryId: undefined })];
  const now = 7_000 + 3_600_000;
  expect(start({ runs, now }, dataDir).work.list("github", null)).toEqual([]);
  writeFileSync(join(dataDir, "github-intake.json"), JSON.stringify({ version: 1, webhookId: "old", records: [] }));
  const { work, w } = start({ runs, now }, dataDir), ids = () => work.list("github", null).map((one) => one.id).sort();
  expect(ids()).toEqual(["gh:again", "gh:going", "gh:just"]);
  expect(work.list("github", "gh:again")).toMatchObject([{ run: "again", state: "queued", retries: true, cause: "server" }]);
  await work.open("github", { bot: "Ada", instructions: "Review." });
  expect(await work.take("github", { id: "gh:going", event: "github.review" })).toMatchObject({ duplicate: true, work: { run: "going", state: "running" } });
  expect(w.told).not.toContain("receive");
  workHeard({ kind: "routine.run", run: { ...runs[0], status: "completed", finishedAt: now } });
  expect(work.list("github", "gh:going")).toMatchObject([{ state: "ended", outcome: "completed", result: { kind: "approved" } }]);
  expect((await work.stop("github", { id: "gh:again", reason: "superseded" })).run).toBe("again");
});

const folders: string[] = [];
afterEach(() => { for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true }); });
const ID = "review:acme/app#1@abc";
const row = (id: string, status: string, thread: string, more: object = {}) => ({ id, status, createdAt: 3_000, assignee: { destination: { threadId: thread } }, ...more });
type World = { engines: Array<{ instanceId: string; snapshot: { state: string; authenticated?: boolean; unverified?: boolean } }>; runs: RoutineRun[]; rows: object[]; hooks: WebhookTrigger[]; told: string[]; now: number; said?: string; receive: (event: { deliveryId?: string }) => object };

/** Bots as the service meets it; `again` is the same data after a restart. */
function start(world: Partial<World> = {}, dataDir = mkdtempSync(join(tmpdir(), "lazurio-work-"))) {
  if (!folders.includes(dataDir)) folders.push(dataDir);
  const listeners: Array<(event: object) => void> = [], w: World = Object.assign({ engines: [], runs: [], rows: [], hooks: [], told: [], now: 7_000, said: "Reviewed.\nLAZURIO-RESULT approved https://github.com/acme/app/pull/1",
    receive: (event: { deliveryId?: string }) => { const made = run({ deliveryId: event.deliveryId, status: "queued", startedAt: undefined, threadId: undefined, createdAt: w.now }); w.runs.push(made); w.told.push("receive"); return { runId: made.id, duplicate: false, deliveryId: event.deliveryId }; } }, world);
  const deps = {
    dataDir, engineOf: () => "claude", engines: async () => w.engines,
    webhooks: { list: () => w.hooks, create: (input: object) => { const webhook = { id: `h${w.hooks.length + 1}`, endpointId: "e1", enabled: true, runOn: "maus", ...input } as WebhookTrigger; w.hooks.push(webhook); return { webhook }; },
      update: (id: string, patch: object) => { w.told.push("update"); return Object.assign(w.hooks.find((one) => one.id === id)!, patch); }, currentSecret: () => ({ secret: "s" }), receive: (_endpoint: string, _secret: string, event: object) => w.receive(event) },
    routines: () => ({ runById: (id: string) => w.runs.find((one) => one.id === id), listRuns: () => w.runs, cancelRun: async (id: string) => { w.told.push(`run ${id}`); const at = w.runs.find((one) => one.id === id); if (at) { Object.assign(at, { status: "cancelled", finishedAt: 9_000 }); workHeard({ kind: "routine.run", run: at }); } } }),
    coordinator: { job: () => ({ rows: w.rows }), cancelDirect: (thread: string) => { w.told.push(`direct ${thread}`); }, cancelRoom: (group: string, thread: string) => { w.told.push(`room ${group} ${thread}`); } },
    bots: () => [{ id: "ada", name: "Ada" }, { id: "b1", name: "Bob" }, { id: "b2", name: "bob" }, { id: "old", name: "Old", hidden: true }],
    lastMessage: () => w.said, folderOf: (_bot: string, thread: string) => `/work/${thread}`, claim: () => () => {}, observe: (listener: never) => listeners.push(listener), now: () => w.now,
  } as unknown as WorkDeps;
  const work = createWork(deps);
  return { work, w, dataDir, event: (threadId: string, more: object = {}) => { for (const listener of listeners) listener({ threadId, provider: "claudeAgent", type: "content.delta", ...more }); }, again: () => start(w, dataDir),
    /** The run changes, and upstream may drop it in the same moment. */
    turn: (more: Partial<RoutineRun>, dropped = false) => { const at = Object.assign(w.runs[0]!, more); if (dropped) w.runs.length = 0; workHeard({ kind: "routine.run", run: at }); } };
}
const open = { bot: "ada", instructions: "Review." }, event = { id: ID, event: "github.review" };
async function taken(world: Partial<World> = {}) { const at = start(world); await at.work.open("github", open); await at.work.take("github", event); at.turn({ status: "running", startedAt: 2_000, threadId: "t1" }); return at; }

test("work is over only when what it handed on is over too", async () => {
  const { work, w, event: heard, turn } = await taken();
  w.rows = [row("a", "running", "t2", { lastActivityAt: 6_000 })];
  turn({ status: "completed", finishedAt: 5_000 });
  expect(work.list("github", ID)[0]).toMatchObject({ state: "held", waitsFor: "team", progressAt: 6_000 });
  expect(work.list("github", ID)[0]).not.toHaveProperty("outcome");
  heard("t2");
  expect(work.list("github", null)[0]!.progressAt).toBe(7_000);
  w.rows = [row("a", "needs_input", "t2")];
  expect(work.list("github", ID)[0]).toMatchObject({ state: "held", waitsFor: "person" });
  w.rows = [row("a", "completed", "t2")];
  expect(work.list("github", ID)[0]).toMatchObject({ state: "ended", outcome: "completed", result: { kind: "approved" }, finishedAt: 5_000 });
  expect(work.list("whatsapp", null)).toEqual([]);
});

test("a run upstream dropped is still held, stopped, told and never taken again, before a restart and after it", async () => {
  const first = await taken();
  first.w.rows = [row("a", "running", "t2")];
  first.turn({ status: "completed", finishedAt: 5_000, output: "Reviewed." }, true);
  for (const at of [first, first.again()]) {
    expect(at.work.list("github", ID)).toEqual([expect.objectContaining({ id: ID, state: "held", waitsFor: "team" })]);
    expect(await at.work.take("github", event)).toMatchObject({ duplicate: true, work: { state: "held" } });
    at.w.told.length = 0;
    await at.work.stop("github", { id: ID, reason: "a newer commit" });
    expect(at.w.told).toEqual(["direct t2", "run r1"]);
  }
  first.w.rows = [];
  const after = first.again();
  expect(after.work.list("github", ID)[0]).toMatchObject({ state: "ended", outcome: "completed", result: { kind: "approved" } });
  // Its conversation is gone too: what the run itself said is left.
  after.w.said = undefined;
  expect(after.work.list("github", ID)[0]).toMatchObject({ state: "ended", report: "Reviewed." });
});

test("an end nobody heard is told as the server's fault, and one heard at the start of the server is not lost", async () => {
  const lost = await taken();
  lost.w.runs.length = 0;
  expect(lost.again().work.list("github", ID)[0]).toMatchObject({ state: "ended", outcome: "failed", cause: "server" });
  const changed = await taken();
  Object.assign(changed.w.runs[0]!, { status: "queued", retried: "restarted", retryAt: 99_000 });
  expect(changed.again().work.list("github", ID)[0]).toMatchObject({ state: "queued", retries: true, retryAt: 99_000, cause: "server" });
});

test("a record is kept for seven days after all of the work ended, however long after its run", async () => {
  const DAY = 24 * 60 * 60_000, at = await taken();
  at.w.rows = [row("a", "running", "t2")];
  at.turn({ status: "completed", finishedAt: 5_000 }, true);
  at.w.now = 10 * DAY;
  expect(at.again().work.list("github", ID)[0]).toMatchObject({ state: "held", finishedAt: 5_000 });
  // The teammate ends ten days after the run. Nobody asks before the server starts again; then the seven days begin.
  at.w.rows = [row("a", "completed", "t2")];
  const over = at.again();
  expect(over.work.list("github", ID)[0]).toMatchObject({ state: "ended", outcome: "completed", result: { kind: "approved" }, finishedAt: 5_000, endedAt: 10 * DAY });
  at.w.now = 17 * DAY - 1;
  expect(await at.again().work.take("github", event)).toMatchObject({ duplicate: true, work: { state: "ended", endedAt: 10 * DAY } });
  at.w.now = 17 * DAY + 1;
  expect(at.again().work.list("github", null)).toEqual([]);
});

test("work that goes on after it was over is not over, and its seven days begin again", async () => {
  const at = await taken();
  at.turn({ status: "completed", finishedAt: 5_000 });
  expect(at.work.list("github", ID)[0]).toMatchObject({ state: "ended", endedAt: 7_000 });
  at.w.rows = [row("a", "queued", "t2")];
  expect(at.again().work.list("github", ID)[0]).not.toHaveProperty("endedAt");
  at.w.rows = []; at.w.now = 50_000;
  expect(at.again().work.list("github", ID)[0]!.endedAt).toBe(50_000);
});

test("a stop ends the top of what was handed on, then the run", async () => {
  const { work, w } = await taken();
  w.rows = [row("a", "running", "t2"), row("b", "running", "t3", { parentId: "a" }), row("c", "completed", "t4"), row("d", "queued", "t5", { assignee: { destination: { threadId: "t5", groupId: "g" } } })];
  w.told.length = 0;
  expect(await work.stop("github", { id: ID, reason: "a newer commit" })).toMatchObject({ cause: "stopped" });
  expect(w.told).toEqual(["direct t2", "room g t5", "run r1"]);
  await expect(work.stop("github", { id: "other", reason: "x" })).rejects.toMatchObject({ code: "unknown" });
});

test("a paused source keeps its pause and takes nothing new", async () => {
  const { work, w } = await taken();
  w.hooks[0]!.enabled = false;
  expect((await work.open("github", open)).paused).toBe(true);
  expect(await work.take("github", event)).toMatchObject({ duplicate: true });
  await expect(work.take("github", { id: "new", event: "x" })).rejects.toMatchObject({ code: "paused" });
  await expect(work.take("whatsapp", { id: "new", event: "x" })).rejects.toMatchObject({ code: "not-open" });
  for (const id of ["", " x", "x".repeat(201), 3]) await expect(work.take("github", { id, event: "x" })).rejects.toMatchObject({ code: "invalid" });
  expect(w.told.filter((one) => one === "receive")).toHaveLength(1);
});

test.each([["an event filter", { eventTypes: ["other"] }], ["a payload filter", { payloadFilter: { a: "b" } }], ["a post instead of a run", { delivery: "post" }], ["a room", { groupId: "g" }], ["a cloud run", { runOn: "cloud" }],
  ["one conversation", { sameConversation: true }], ["another bot", { botId: "b1" }], ["other words", { prompt: "Do something else." }], ["another limit", { maxPendingRuns: 1 }]])("a source somebody gave %s hands nothing over until it is opened again", async (_what, patch) => {
  const { work, w, again } = start();
  await work.open("github", open);
  Object.assign(w.hooks[0]!, patch);
  for (const at of [work, again().work]) await expect(at.take("github", event)).rejects.toMatchObject({ code: "changed", status: 409 });
  expect(w.told).toEqual([]);
  await work.open("github", open);
  expect(await work.take("github", event)).toMatchObject({ duplicate: false, work: { state: "queued" } });
  expect(w.hooks).toHaveLength(1);
});

test("a code route is left alone and a new source made; an unknown webhook of the same name is nobody's source", async () => {
  const { work, w } = start({ hooks: [{ id: "h1", name: "Lazurio: github", botId: "b1", enabled: true, endpointId: "e0", prompt: "Mine." } as WebhookTrigger] });
  await expect(work.take("github", event)).rejects.toMatchObject({ code: "not-open" });
  await work.open("github", open);
  expect(w.hooks.map((hook) => [hook.id, hook.botId, hook.prompt])).toEqual([["h1", "b1", "Mine."], ["h2", "ada", "Review."]]);
  Object.assign(w.hooks[1]!, { automationId: "code" });
  await expect(work.take("github", event)).rejects.toMatchObject({ code: "changed" });
  await work.open("github", open);
  expect(w.hooks).toHaveLength(3);
});

test.each([["was ignored", { duplicate: false, ignored: true }], ["was only looked at", { duplicate: false, captured: true }], ["went to another run", { duplicate: false, runId: "other" }]])("an event that %s is no work taken", async (_what, answer) => {
  const { work } = start({ receive: () => ({ deliveryId: ID, ...answer }) });
  await work.open("github", open);
  await expect(work.take("github", event)).rejects.toMatchObject({ status: 409, code: "changed" });
  expect(work.list("github", null)).toEqual([]);
});

test("the bot is found by its id or its one name", async () => {
  const { work } = start();
  expect(await work.open("github", { bot: "ADA", instructions: " Review. " })).toEqual({ bot: { id: "ada", name: "Ada" }, paused: false });
  for (const [bot, code] of [["bob", "bot-ambiguous"], ["Old", "bot-missing"], ["nobody", "bot-missing"]]) await expect(work.open("github", { bot, instructions: "x" })).rejects.toMatchObject({ code });
});

test("opening a source tells whether the bot's AI is signed in, and nothing where nobody can say", async () => {
  const { work, w } = start();
  const at = async (snapshot: { state: string; authenticated?: boolean; unverified?: boolean }, instanceId = "claude") => { w.engines = [{ instanceId, snapshot }]; return (await work.open("github", open)).ai; };
  expect(await at({ state: "available", authenticated: true })).toBe("ready");
  expect(await at({ state: "available" })).toBe("ready");
  expect(await at({ state: "available", authenticated: false })).toBe("signed-out");
  expect(await at({ state: "available", authenticated: false, unverified: true })).toBeUndefined();
  expect(await at({ state: "unavailable", authenticated: false })).toBeUndefined();
  expect(await at({ state: "available", authenticated: false }, "codex")).toBeUndefined();
});

test("what its bot said last is still told once the conversation went into the archive", async () => {
  const { work, w, turn, again } = await taken();
  turn({ status: "completed", finishedAt: 5_000, output: "short" });
  workLeaves("t1");
  w.said = undefined as never; w.rows = []; w.runs.length = 0;
  expect(work.list("github", ID)[0]).toMatchObject({ state: "ended", outcome: "completed", result: { kind: "approved" } });
  expect(again().work.list("github", ID)[0]).toMatchObject({ result: { kind: "approved" }, report: expect.stringContaining("Reviewed.") });
});

const starts = { type: "turn.started" }, call = (itemId: string, title: string, more: object = {}) => ({ type: "item.started", itemType: "tool", itemId, title, ...more }), says = (text: string) => ({ type: "item.completed", itemType: "assistant_text", text });
/** A source that asks for the trace, and its work at the moment its run has a conversation but no turn yet. */
async function traced(world: Partial<World> = {}) { const at = start(world); await at.work.open("github", { ...open, trace: true }); await at.work.take("github", event); at.turn({ status: "running", startedAt: 2_000, threadId: "t1" }); return at; }
const end = { status: "completed", finishedAt: 5_000 } as const;

test("a service that asks is told what the run did, whole and only once it ended", async () => {
  const at = await traced();
  at.event("t1", starts);
  at.event("t1", call("a", "Read", { input: '{"file_path":"/work/notes.md"}' }));
  at.event("t1", call("b", "Bash", { summary: "gh pr list", input: '{"command":"gh pr list [redacted]"}' }));
  at.event("t1", { ...call("b", ""), type: "item.updated", summary: "gh pr view 1" });
  at.event("t2", call("c", "Write"));
  at.event("t1", says("First.")); at.event("t1", says('{"action":"none"}'));
  at.event("t1", { ...says("An error of the program"), synthetic: true });
  expect(at.work.list("github", ID)[0]).not.toHaveProperty("trace");
  at.turn(end);
  // What a person writes there later is not the run's.
  at.event("t1", starts); at.event("t1", call("d", "Write")); at.event("t1", says("Something else."));
  expect(at.work.list("github", ID)[0]!.trace).toEqual({ engine: "claudeAgent", folder: "/work/t1", said: '{"action":"none"}',
    tools: [{ name: "Read", input: '{"file_path":"/work/notes.md"}' }, { name: "Bash", command: "gh pr view 1", input: '{"command":"gh pr list [redacted]"}', partial: true }] });
  // Nothing of it is on the disk, so after a restart nobody can vouch for the run any more.
  expect(at.again().work.list("github", ID)[0]).not.toHaveProperty("trace");
});

test("a source that did not ask is told nothing more", async () => {
  const at = await taken();
  at.event("t1", starts); at.event("t1", call("a", "Read")); at.turn(end);
  expect(at.work.list("github", ID)[0]).not.toHaveProperty("trace");
});

test("a run whose beginning nobody heard has no trace, and one Bots started again elsewhere has both parts", async () => {
  const late = await traced();
  late.event("t1", call("a", "Bash")); late.event("t1", starts); late.event("t1", call("b", "Read")); late.turn(end);
  expect(late.work.list("github", ID)[0]).not.toHaveProperty("trace");
  // The server started again in the middle: the run goes on, its first part is unknown.
  const cut = await traced();
  cut.event("t1", starts); cut.event("t1", call("a", "Bash"));
  const after = cut.again();
  after.turn({ status: "queued", retried: "restarted" }); after.turn({ status: "running", threadId: "t3" });
  after.event("t3", starts); after.event("t3", call("b", "Read")); after.turn(end);
  expect(after.work.list("github", ID)[0]).not.toHaveProperty("trace");
  const again = await traced();
  again.event("t1", starts); again.event("t1", call("a", "Bash"));
  again.turn({ status: "queued", retried: "provider" }); again.turn({ status: "running", threadId: "t3" });
  again.event("t3", { ...starts, provider: "codex" }); again.event("t3", call("b", "Read")); again.turn(end);
  expect(again.work.list("github", ID)[0]!.trace).toMatchObject({ engine: "mixed", tools: [{ name: "Bash" }, { name: "Read" }] });
});

test("asking for a trace while a run goes on does not vouch for what it did before", async () => {
  const at = await taken();
  at.event("t1", starts); at.event("t1", call("a", "Bash", { summary: "gh auth token" }));
  await at.work.open("github", { ...open, trace: true });
  at.event("t1", starts); at.event("t1", call("b", "Read")); at.turn(end);
  expect(at.work.list("github", ID)[0]).not.toHaveProperty("trace");
  // Opening it again as it was, as a service does at each look, takes nothing away.
  const same = await traced();
  same.event("t1", starts); await same.work.open("github", { ...open, trace: true }); same.event("t1", call("b", "Read")); same.turn(end);
  expect(same.work.list("github", ID)[0]!.trace).toMatchObject({ tools: [{ name: "Read" }] });
});

test("turning the trace off and on again while a run goes on leaves no trace of it, wherever the run went meanwhile", async () => {
  for (const moves of [true, false]) {
    const at = await traced();
    at.event("t1", starts); at.event("t1", call("a", "Read"));
    await at.work.open("github", open);
    if (moves) { at.turn({ status: "queued", retried: "provider" }); at.turn({ status: "running", threadId: "t3" }); at.event("t3", starts); at.event("t3", call("b", "Bash")); }
    await at.work.open("github", { ...open, trace: true });
    at.event(moves ? "t3" : "t1", starts); at.event(moves ? "t3" : "t1", call("c", "Read")); at.turn(end);
    expect(at.work.list("github", ID)[0], String(moves)).not.toHaveProperty("trace");
  }
});

test("a run that goes on after its end has no trace: what it did in between was closed out", async () => {
  const at = await traced();
  at.event("t1", starts); at.turn(end);
  at.event("t1", call("a", "Bash")); at.turn({ status: "running", finishedAt: undefined }); at.event("t1", says("Done.")); at.turn(end);
  expect(at.work.list("github", ID)[0]).not.toHaveProperty("trace");
});

test("a trace is gone after its hour, also when nothing else happens", async () => {
  vi.useFakeTimers();
  try {
    const at = await traced();
    at.event("t1", starts); at.turn(end);
    at.w.now += 60 * 60_000 - 1;
    expect(at.work.list("github", ID)[0]).toHaveProperty("trace");
    at.w.now += 1;
    expect(at.work.list("github", ID)[0]).not.toHaveProperty("trace");
    // Out of the memory by itself, not only hidden: the clock turned back shows nothing either.
    const idle = await traced();
    idle.event("t1", starts); idle.turn(end);
    idle.w.now += 60 * 60_000; vi.advanceTimersByTime(60 * 60_000); idle.w.now -= 60 * 60_000;
    expect(idle.work.list("github", ID)[0]).not.toHaveProperty("trace");
  } finally { vi.useRealTimers(); }
});

test("a command that may have been cut is partial, and one that is refined tells how it stands last", async () => {
  const at = await traced(), update = (itemId: string, more: object) => ({ type: "item.updated", itemType: "tool", itemId, ...more });
  at.event("t1", starts);
  at.event("t1", call("a", "Bash", { summary: "x".repeat(200) })); at.event("t1", call("b", "Bash", { summary: "x".repeat(199) }));
  at.event("t1", call("c", "Bash", { summary: "x".repeat(200) })); at.event("t1", update("c", { input: '{"command":"y"}' }));
  at.event("t1", call("d", "Bash", { summary: "x".repeat(200) })); at.event("t1", update("d", { summary: "ls" }));
  at.turn(end);
  expect(at.work.list("github", ID)[0]!.trace!.tools.map((tool) => tool.partial)).toEqual([true, undefined, true, undefined]);
});

test("a trace that would grow without end is none", async () => {
  const at = await traced();
  at.event("t1", starts);
  for (let n = 0; n < 501; n++) at.event("t1", call(`c${n}`, "Read"));
  at.event("t1", starts); at.turn(end);
  expect(at.work.list("github", ID)[0]).not.toHaveProperty("trace");
});
