// The contract of lazurio/work.md on made-up runs: what each end and each wait is called, and what a stop ends first. Through the running
// server, with restarts: work.e2e.test.ts.
import { expect, test } from "vitest";
import { ROUTINE_TURN_GONE } from "../routine-occurrences.ts";
import type { RoutineRun } from "../routines.ts";
import type { WebhookTrigger } from "../webhooks.ts";
import { causeOf, createWork, resultOf, type WorkDeps } from "./work.ts";

const run = (more: Partial<RoutineRun> = {}) => ({ id: "r1", webhookId: "h1", deliveryId: "review:acme/app#1@abc", botId: "ada", status: "running", createdAt: 1_000, startedAt: 2_000, threadId: "t1", ...more }) as RoutineRun;

test("every end has a fixed word, and a retry of Bots' own is told from an end", () => {
  const cases: Array<[Partial<RoutineRun>, string | undefined, string | undefined]> = [
    [{ status: "completed" }, "Reviewed.", undefined], [{ status: "completed" }, " ", "no-result"], [{ status: "completed" }, undefined, "no-result"],
    [{ status: "cancelled" }, "x", "stopped"], [{ status: "running" }, undefined, undefined], [{ status: "queued" }, undefined, undefined],
    [{ status: "queued", retried: "usage_limit" }, undefined, "limit"], [{ status: "queued", retried: "restarted" }, undefined, "server"], [{ status: "queued", retried: "stalled" }, undefined, "model"],
    [{ status: "failed", errorCode: "routines.server.signedOut" }, undefined, "sign-in"], [{ status: "failed", errorCode: "routines.server.overLimit" }, undefined, "time-limit"],
    [{ status: "failed", errorCode: "routines.server.stillBusy" }, undefined, "not-started"],
    [{ status: "failed", errorCode: "routines.server.failedAfterRetry", retried: "provider" }, undefined, "model"],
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

function start(runs: RoutineRun[], rows: object[] = [], hook: Partial<WebhookTrigger> = {}) {
  const told: string[] = [], listeners: Array<(event: { threadId: string }) => void> = [];
  const hooks = [{ id: "h1", name: "Lazurio: github", botId: "ada", enabled: true, endpointId: "e1", prompt: "Review.", maxPendingRuns: 6, ...hook } as WebhookTrigger];
  const deps = {
    webhooks: { list: () => hooks, create: () => { throw new Error("a second webhook"); }, update: (id: string, patch: object) => { told.push(`update ${Object.keys(patch).join()}`); return Object.assign(hooks.find((one) => one.id === id)!, patch); },
      currentSecret: () => ({ secret: "s" }), receive: () => { throw new Error("handed over twice"); } },
    routines: () => ({ listRuns: () => runs, cancelRun: async (id: string) => { told.push(`run ${id}`); Object.assign(runs.find((one) => one.id === id)!, { status: "cancelled", finishedAt: 9_000 }); } }),
    coordinator: { job: () => ({ rows }), cancelDirect: (thread: string) => { told.push(`direct ${thread}`); }, cancelRoom: (group: string, thread: string) => { told.push(`room ${group} ${thread}`); } },
    bots: () => [{ id: "ada", name: "Ada" }, { id: "b1", name: "Bob" }, { id: "b2", name: "bob" }, { id: "old", name: "Old", hidden: true }],
    lastMessage: () => "Reviewed.\nLAZURIO-RESULT approved https://github.com/acme/app/pull/1", claim: () => () => {}, observe: (listener: never) => listeners.push(listener), now: () => 7_000,
  } as unknown as WorkDeps;
  return { work: createWork(deps), told, event: (threadId: string) => { for (const listener of listeners) listener({ threadId }); } };
}
const row = (id: string, status: string, thread: string, more: object = {}) => ({ id, status, createdAt: 3_000, assignee: { destination: { threadId: thread } }, ...more });
const ID = "review:acme/app#1@abc";

test("work is over only when what it handed on is over too", () => {
  const ended = run({ status: "completed", finishedAt: 5_000 });
  const held = start([ended], [row("a", "running", "t2", { lastActivityAt: 6_000 })]);
  expect(held.work.list("github", ID)[0]).toMatchObject({ state: "held", waitsFor: "team", progressAt: 6_000 });
  expect(held.work.list("github", ID)[0]).not.toHaveProperty("outcome");
  held.event("t2");
  expect(held.work.list("github", null)[0]!.progressAt).toBe(7_000);
  expect(start([ended], [row("a", "needs_input", "t2")]).work.list("github", ID)[0]).toMatchObject({ state: "held", waitsFor: "person" });
  expect(start([ended], [row("a", "completed", "t2")]).work.list("github", ID)[0]).toMatchObject({ state: "ended", outcome: "completed", result: { kind: "approved" }, finishedAt: 5_000 });
  expect(start([ended]).work.list("whatsapp", null)).toEqual([]);
});

test("a stop ends the top of what was handed on, then the run", async () => {
  const { work, told } = start([run()], [row("a", "running", "t2"), row("b", "running", "t3", { parentId: "a" }), row("c", "completed", "t4"), row("d", "queued", "t5", { assignee: { destination: { threadId: "t5", groupId: "g" } } })]);
  await work.stop("github", { id: ID, reason: "a newer commit" });
  expect(told).toEqual(["direct t2", "room g t5", "run r1"]);
  await expect(work.stop("github", { id: "other", reason: "x" })).rejects.toMatchObject({ code: "unknown" });
});

test("known work is never handed over again, paused or not, and a paused source takes nothing new", async () => {
  const { work } = start([run()], [], { enabled: false });
  expect(await work.take("github", { id: ID, event: "github.review" })).toMatchObject({ duplicate: true, work: { id: ID, state: "running" } });
  await expect(work.take("github", { id: "new", event: "github.review" })).rejects.toMatchObject({ code: "paused" });
  await expect(work.take("whatsapp", { id: "new", event: "x" })).rejects.toMatchObject({ code: "not-open" });
  for (const id of ["", " x", "x".repeat(201), 3]) await expect(work.take("github", { id, event: "x" })).rejects.toMatchObject({ code: "invalid" });
});

test("opening a source changes only what differs, and never switches on what a person paused", () => {
  const { work, told } = start([], [], { enabled: false });
  expect(work.open("github", { bot: "ada", instructions: "Review." })).toEqual({ bot: { id: "ada", name: "Ada" }, paused: true });
  expect(told).toEqual([]);
  expect(work.open("github", { bot: "ADA", instructions: "Review well." }).paused).toBe(true);
  expect(told).toEqual(["update botId,prompt,maxPendingRuns"]);
  for (const [bot, code] of [["bob", "bot-ambiguous"], ["Old", "bot-missing"], ["nobody", "bot-missing"]]) expect(() => work.open("github", { bot, instructions: "x" })).toThrow(expect.objectContaining({ code }));
});
