// The archive in the running server: work handed over, an hour later, goes out of the live history by upstream's own removal, is found and
// read again, and its service still hears how it ended. What a person wrote in stays.
import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { removeTempDir, waitForExit } from "../testing/cleanup.ts";
import { freePortBlock } from "../testing/ports.ts";

const ROOT = join(import.meta.dirname, "..", ".."), ago = 2 * 60 * 60_000;
let home = "", base = "", log = "", child: ChildProcess | undefined;
async function until<T>(probe: () => Promise<T>, what: string, ms = 40_000): Promise<NonNullable<T>> {
  for (const end = Date.now() + ms; ; await new Promise((again) => setTimeout(again, 100))) { const got = await probe(); if (got) return got; if (Date.now() > end) throw new Error(`${what}:\n${log.slice(-2_000)}`); }
}
async function start() {
  const port = await freePortBlock([0, 1]);
  base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ["--experimental-strip-types", "--no-warnings", "server/index.ts"], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"],
    env: { PATH: process.env.PATH, HOME: home, TMPDIR: home, OMB_DATA_DIR: join(home, "data"), OMB_PORT: String(port), OMB_WEBHOOK_PORT: String(port + 1), OMB_BROWSER_CONNECTION: join(home, "b.json"), FAKE_CLAUDE_MODE: "happy", LAZURIO_BOTS_LIVE_LIMIT: "0" } });
  for (const stream of [child.stdout!, child.stderr!]) stream.on("data", (text) => { log += text; });
  await until(() => fetch(`${base}/api/health`).then((res) => res.ok, () => false), "the server did not start");
}
async function down() { child?.kill("SIGTERM"); if (child) await waitForExit(child); child = undefined; }
const ask = async (method: string, path: string, body?: unknown) => { const res = await fetch(`${base}${path}`, { method, ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) }); return { status: res.status, body: await res.json() as Record<string, any> }; };

describe.skipIf(process.platform === "win32")("the archive in the running server", () => {
  afterEach(async () => { await down(); await removeTempDir(home); log = ""; });

  it("takes finished work of another service out of the live history and keeps all of it", async () => {
    home = mkdtempSync(join(tmpdir(), "lazurio-archive-"));
    mkdirSync(join(home, "data"));
    writeFileSync(join(home, "data", "config.json"), JSON.stringify({ instances: { claude: { driver: "claudeAgent", displayName: "Fake", config: { cli: join(ROOT, "server/testing/fake-claude-cli.ts") } } } }));
    await start();
    const bot = (await ask("POST", "/api/bots", { name: "Reviewer" })).body.bot;
    await ask("PUT", "/api/lazurio/work/github", { bot: "Reviewer", instructions: "Review the pull request." });
    for (const n of [1, 2]) await ask("POST", "/api/lazurio/work/github", { id: `review:acme/app#${n}@abc`, event: "github.review", payload: { number: n, title: "Turtles" } });
    const ended = async () => { const { work } = (await ask("GET", "/api/lazurio/work/github")).body; return work.length === 2 && work.every((one: { state: string }) => one.state === "ended") ? work : null; };
    const before = await until(ended, "the work never ended");
    // It ended a moment ago, so it stays.
    expect((await ask("POST", "/api/lazurio/archive/pass")).body).toMatchObject({ archived: 0 });
    await down();

    const stored = JSON.parse(readFileSync(join(home, "data", "bots.json"), "utf8")), bots: any[] = Array.isArray(stored) ? stored : stored.bots, book = new DatabaseSync(join(home, "data", "lazurio-archive.db"));
    const origins = book.prepare("SELECT thread_id, request FROM origins ORDER BY request").all() as Array<{ thread_id: string; request: string }>;
    expect(origins.map(({ request }) => request)).toEqual(["review:acme/app#1@abc", "review:acme/app#2@abc"]);
    book.prepare("UPDATE origins SET ended_at = ended_at - ?").run(ago); book.close();
    const [gone, kept] = origins.map(({ thread_id }) => thread_id), tasks = bots.find((one) => one.id === bot.id).tasks as any[], total = bots.reduce((sum, one) => sum + one.tasks.length, 0);
    for (const task of tasks) { task.updatedAt -= ago; if (task.threadId === kept) task.askedAt = task.updatedAt; }
    writeFileSync(join(home, "data", "bots.json"), JSON.stringify(stored));
    // The server takes the time of a conversation from its messages.
    const messages = new DatabaseSync(join(home, "data", "messages.db"));
    messages.prepare("UPDATE messages SET at = at - ?1, json = json_set(json, '$.at', at - ?1)").run(ago); messages.close();

    await start();
    const passed = (await ask("POST", "/api/lazurio/archive/pass")).body;
    expect(passed, JSON.stringify(passed)).toMatchObject({ archived: 1, live: total - 1, over: total - 1, limit: 0 });
    const live = (await ask("GET", "/api/bots")).body, ids = JSON.stringify(live);
    expect([ids.includes(gone!), ids.includes(kept!)]).toEqual([false, true]);
    const { found } = (await ask("GET", "/api/lazurio/archive/search?q=turtles")).body;
    expect(found).toEqual([expect.objectContaining({ threadId: gone, botName: "Reviewer", request: "review:acme/app#1@abc" })]);
    const copy = (await ask("GET", `/api/lazurio/archive/${gone}`)).body;
    const read = (await ask("GET", `/api/lazurio/archive/${gone}/messages`)).body;
    expect(read.messages.map((one: { text: string }) => one.text).join("\n")).toMatch(/Turtles[^]*hello from fake claude$/);
    expect(JSON.stringify(read)).not.toMatch(/resumeCursors|parentId/);
    expect(JSON.stringify(copy.tables.messages)).toContain("hello from fake claude");
    expect(await ask("GET", `/api/lazurio/archive/${kept}`)).toMatchObject({ status: 404 });
    // The service asks as before, and the same id still starts nothing.
    expect((await ask("GET", "/api/lazurio/work/github")).body.work.map((one: { id: string; outcome: string; report: string }) => [one.id, one.outcome, one.report]).sort()).toEqual(before.map((one: { id: string; outcome: string; report: string }) => [one.id, one.outcome, one.report]).sort());
    await ask("PUT", "/api/lazurio/work/github", { bot: "Reviewer", instructions: "Review the pull request." });
    expect(await ask("POST", "/api/lazurio/work/github", { id: "review:acme/app#1@abc", event: "github.review", payload: {} })).toMatchObject({ status: 200, body: { duplicate: true } });
  }, 120_000);
});
