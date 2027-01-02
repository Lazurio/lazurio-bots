// Work handed over through the running server (lazurio/work.md), and the two moments a service can lose the answer: before the server
// goes down and after it. Once the work is taken, the same id starts nothing more.
import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SessionRegistry } from "../sessions.ts";
import { removeTempDir, waitForExit } from "../testing/cleanup.ts";
import { freePortBlock } from "../testing/ports.ts";

const ROOT = join(import.meta.dirname, "..", ".."), ID = "review:acme/app#1@abc~request:5";
let home = "", base = "", log = "", child: ChildProcess | undefined;

async function start(mode = "happy") {
  const port = await freePortBlock([0, 1]);
  base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ["--experimental-strip-types", "--no-warnings", "server/index.ts"], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"],
    env: { PATH: process.env.PATH, HOME: home, TMPDIR: home, OMB_DATA_DIR: join(home, "data"), OMB_PORT: String(port), OMB_WEBHOOK_PORT: String(port + 1), OMB_BROWSER_CONNECTION: join(home, "b.json"), FAKE_CLAUDE_MODE: mode } });
  for (const stream of [child.stdout!, child.stderr!]) stream.on("data", (text) => { log += text; });
  await until(() => fetch(`${base}/api/health`).then((res) => res.ok, () => false), "the server did not start");
}
async function down(signal: NodeJS.Signals = "SIGTERM") { child?.kill(signal); if (child) await waitForExit(child); child = undefined; }
async function until<T>(probe: () => Promise<T>, what: string, ms = 40_000): Promise<NonNullable<T>> {
  for (const end = Date.now() + ms; ; await new Promise((again) => setTimeout(again, 100))) {
    const got = await probe();
    if (got) return got;
    if (Date.now() > end) throw new Error(`${what}:\n${log.slice(-2_000)}`);
  }
}
const ask = async (method: string, path = "", body?: unknown, headers: Record<string, string> = {}) => {
  const res = await fetch(`${base}/api/lazurio/work${path}`, { method, headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() as Record<string, any> };
};
const only = async () => { const { body } = await ask("GET", `/github?id=${encodeURIComponent(ID)}`); expect(body.work.length, JSON.stringify(body)).toBeLessThan(2); return body.work[0]; };
const event = { id: ID, event: "github.review", payload: { repository: "acme/app", number: 1 } }, source = { bot: "Reviewer", instructions: "Review the pull request." };

describe.skipIf(process.platform === "win32")("work of another service", () => {
  async function fresh(mode?: string) {
    home = mkdtempSync(join(tmpdir(), "lazurio-work-"));
    mkdirSync(join(home, "data"));
    writeFileSync(join(home, "data", "config.json"), JSON.stringify({ instances: { claude: { driver: "claudeAgent", displayName: "Fake", config: { cli: join(ROOT, "server/testing/fake-claude-cli.ts") } } }, signIn: { admins: ["boss@example.test"], members: ["ada@example.test"] } }));
    await start(mode);
    await fetch(`${base}/api/bots`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Reviewer" }) });
  }
  afterEach(async () => { await down(); await removeTempDir(home); log = ""; });

  it("is taken once, before a restart and after it, and its end is told", async () => {
    await fresh();
    expect((await ask("GET")).body).toMatchObject({ contract: 1 });
    expect(await ask("POST", "/github", event)).toMatchObject({ status: 409, body: { code: "not-open" } });
    expect((await ask("PUT", "/github", source)).body).toMatchObject({ bot: { name: "Reviewer" }, paused: false });
    const [first, second] = await Promise.all([ask("POST", "/github", event), ask("POST", "/github", event)]);
    expect([first.status, second.status].sort()).toEqual([200, 201]);
    expect(first.body.work.run).toBe(second.body.work.run);
    const ended = await until(async () => { const work = await only(); return work?.state === "ended" ? work : null; }, "the work never ended");
    expect(ended).toMatchObject({ id: ID, outcome: "completed", retries: false, report: expect.stringContaining("hello from fake claude") });
    await down();
    await start();
    expect((await ask("PUT", "/github", source)).body.paused).toBe(false);
    expect(await ask("POST", "/github", event)).toMatchObject({ status: 200, body: { duplicate: true, work: { run: ended.run, state: "ended" } } });
  }, 120_000);

  it("is told with what it did, when its service asks", async () => {
    await fresh("subagents");
    await ask("PUT", "/github", { ...source, trace: true });
    await ask("POST", "/github", event);
    const ended = await until(async () => { const work = await only(); return work?.state === "ended" ? work : null; }, "the work never ended");
    expect(ended.trace).toMatchObject({ engine: "claudeAgent", said: "Parent answer.", folder: expect.stringContaining(home), tools: [{ name: "Agent", partial: true }, { name: "Task" }] });
    expect(JSON.stringify(ended)).not.toContain("sk-ant-");
  }, 120_000);

  it("is still known when upstream dropped its run, and a source somebody changed starts nothing", async () => {
    await fresh();
    await ask("PUT", "/github", source);
    const { body: { work: { run } } } = await ask("POST", "/github", event);
    await until(async () => (await only())?.state === "ended", "the work never ended");
    await down();
    // As many later runs of the same webhook as upstream keeps: its next save drops ours, the oldest.
    const file = join(home, "data", "routines.json"), saved = JSON.parse(readFileSync(file, "utf8")) as { runs: Array<Record<string, unknown>> }, ours = saved.runs.find((one) => one.id === run)!;
    saved.runs = [ours, ...Array.from({ length: 2_000 }, (_, n) => ({ ...ours, id: `later-${n}`, deliveryId: `later-${n}` }))];
    writeFileSync(file, JSON.stringify(saved));
    await start();
    expect((await ask("POST", "/github", { ...event, id: "another" })).status).toBe(201);
    await until(async () => !(JSON.parse(readFileSync(file, "utf8")) as typeof saved).runs.some((one) => one.id === run), "upstream never dropped the run");
    await down();
    await start();
    expect(await only()).toMatchObject({ run, state: "ended", outcome: "completed", report: expect.stringContaining("hello from fake claude") });
    expect(await ask("POST", "/github", event)).toMatchObject({ status: 200, body: { duplicate: true, work: { run, state: "ended" } } });
    const hook = ((await (await fetch(`${base}/api/webhooks`)).json()) as { webhooks: Array<{ id: string; name: string }> }).webhooks.find((one) => one.name === "Lazurio: github")!;
    const patch = (body: object) => fetch(`${base}/api/webhooks/${hook.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    for (const change of [{ eventTypes: ["other"] }, { eventTypes: [], payloadFilter: { kind: "other" } }, { payloadFilter: null, delivery: "post" }]) {
      expect((await patch(change)).status, JSON.stringify(change)).toBe(200);
      expect(await ask("POST", "/github", { ...event, id: "third" }), JSON.stringify(change)).toMatchObject({ status: 409, body: { code: "changed" } });
    }
    await ask("PUT", "/github", source);
    expect((await ask("POST", "/github", { ...event, id: "third" })).status).toBe(201);
  }, 120_000);

  it("survives a server killed right after it was taken, and stops when told", async () => {
    await fresh("hang");
    await ask("PUT", "/github", source);
    const taken = await ask("POST", "/github", event);
    expect(taken.status).toBe(201);
    await down("SIGKILL");
    await start("hang");
    expect(await ask("POST", "/github", event)).toMatchObject({ status: 200, body: { duplicate: true, work: { run: taken.body.work.run } } });
    await until(async () => (await only())?.state === "running", "the work never went on");
    expect((await ask("POST", "/github/stop", { id: ID, reason: "a newer commit" })).body.work).toMatchObject({ cause: "stopped" });
    await until(async () => (await only())?.state === "ended", "the work never stopped");
  }, 120_000);

  it("is nobody's but an admin's", async () => {
    await fresh();
    await down();
    const registry = new SessionRegistry({ file: join(home, "data", "sessions.json"), emailScopes: () => ["client"] });
    const { token } = registry.issue({ label: "ada", email: "ada@example.test", scopes: ["client"] });
    registry.close();
    await start();
    for (const [method, path, body] of [["GET", "", undefined], ["GET", "/github", undefined], ["PUT", "/github", source], ["POST", "/github", event], ["POST", "/github/stop", { id: ID, reason: "x" }]] as const) {
      expect((await ask(method, path, body, { authorization: `Bearer ${token}` })).status, method + path).toBe(403);
      expect([401, 403], method + path).toContain((await ask(method, path, body, { "x-forwarded-for": "203.0.113.7" })).status);
    }
  }, 120_000);
});
