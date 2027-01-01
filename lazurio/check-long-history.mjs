// A server with a long history, while six bots work: how long it holds an answer back before the archive takes finished automatic work out
// (server/lazurio/archive.ts), while it does, and after. Fails when it answers too slowly afterwards, when work does not end, or when a
// person's conversation went.
//   node --experimental-strip-types lazurio/check-long-history.mjs [--tasks 3000] [--seconds 8] [--after 8]
// Times of a busy computer are worthless: run it alone.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

const root = resolve(import.meta.dirname, ".."), option = (name, fallback) => { const at = process.argv.indexOf(`--${name}`); return at > 0 ? Number(process.argv[at + 1]) : fallback; };
const TASKS = option("tasks", 3_000), SECONDS = option("seconds", 8), AFTER = option("after", SECONDS), BOTS = 8, WORKING = 6, LIMIT = 1_000, SLOWEST_MS = 2_000, DAY = 86_400_000;
const home = mkdtempSync(join(tmpdir(), "lazurio-long-")), data = join(home, "data"), now = Date.now();
let child, base, log = "", failed = 0;
const port = () => new Promise((done, no) => { const probe = createServer().once("error", no).listen(0, "127.0.0.1", () => { const { port: free } = probe.address(); probe.close(() => done(free)); }); });
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const ask = async (path, method = "GET", body) => { const res = await fetch(base + path, { method, ...(body ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}) }); return res.json(); };
async function start() {
  const at = await port(), hooks = await port();
  base = `http://127.0.0.1:${at}`;
  child = spawn(process.execPath, ["--experimental-strip-types", "--no-warnings", "server/index.ts"], { cwd: root, stdio: ["ignore", "pipe", "pipe"],
    env: { PATH: process.env.PATH, HOME: home, TMPDIR: home, OMB_DATA_DIR: data, OMB_PORT: String(at), OMB_WEBHOOK_PORT: String(hooks), OMB_BROWSER_CONNECTION: join(home, "b.json"), FAKE_CLAUDE_MODE: "happy" } });
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (text) => { log = (log + text).slice(-20_000); });
  for (const until = Date.now() + 120_000; ; await pause(200)) { if (await fetch(`${base}/api/health`).then((res) => res.ok, () => false)) return; if (Date.now() > until) throw new Error(`the server did not start:\n${log}`); }
}
const stop = () => new Promise((done) => { if (!child) return done(); child.once("exit", done); child.kill("SIGTERM"); child = undefined; });
const check = (ok, what) => { if (!ok) failed++; console.log(`${ok ? "ok   " : "FAIL "} ${what}`); };

/** Of a hundred conversations a busy team leaves 72 reviews and other handed-over work, 25 runs of automations and 3 of people. */
function seed(bots) {
  const file = join(data, "bots.json"), stored = JSON.parse(readFileSync(file, "utf8")), all = Array.isArray(stored) ? stored : stored.bots, people = [];
  const messages = new DatabaseSync(join(data, "messages.db")), book = new DatabaseSync(join(data, "lazurio-archive", "archive.db"));
  const say = messages.prepare("INSERT INTO messages (thread_id, id, at, role, kind, text, json) VALUES (?, ?, ?, ?, ?, ?, ?)"), leaf = messages.prepare("INSERT INTO thread_state VALUES (?, ?)"), origin = book.prepare("INSERT INTO origins VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)");
  messages.exec("BEGIN"); book.exec("BEGIN");
  for (let n = 0; n < TASKS; n++) {
    // Most of it is one bot's, as with a team whose leader takes all the work.
    const bot = all.find((one) => one.id === bots[n % 2 ? 0 : n % BOTS]), threadId = randomUUID(), at = now - DAY - Math.floor((TASKS - n) * (30 * DAY / TASKS)), kind = n % 100 < 72 ? "event" : n % 100 < 97 ? "routine" : "person";
    const task = { threadId, title: `${kind} ${n}`, createdAt: at, updatedAt: at, lastThreadOrderAt: at, approvalMode: "full", autoApprove: false, alwaysAllow: [], unread: false, resumeCursors: { claude: randomUUID() }, lastInstanceId: "claude" };
    if (kind === "person") { task.askedAt = at; people.push(threadId); } else { task.routineRunId = `run-${n}`; origin.run(threadId, bot.id, kind, `run-${n}`, kind === "event" ? `review:acme/app#${n}@${threadId.slice(0, 8)}` : null, "r", at, at); }
    let parentId = null;
    for (let m = 0; m < 4; m++) { const id = randomUUID(), text = `Message ${m} of ${n}. ${"The change was read and its tests were run. ".repeat(10)}`, message = { id, parentId, at, role: m % 2 ? "bot" : "user", kind: "text", text }; say.run(threadId, id, at, message.role, "text", text, JSON.stringify(message)); parentId = id; }
    leaf.run(threadId, parentId);
    bot.tasks.push(task);
  }
  messages.exec("COMMIT"); book.exec("COMMIT"); messages.close(); book.close();
  writeFileSync(file, JSON.stringify(stored));
  return people;
}

/** The longest and the middle answer of what a person and a bot ask most, while work goes on. */
async function watch(until) {
  const took = {};
  let over = false;
  const done = Promise.resolve(until()).finally(() => { over = true; });
  const look = async (name, path, method, body) => { while (!over) { const began = performance.now(); await ask(path, method, body); (took[name] ??= []).push(performance.now() - began); await pause(100); } };
  await Promise.all([look("health", "/api/health"), look("the page's bots", "/api/bots"), look("a bot's service", "/api/lazurio/work/w0", "PUT", { bot: bots[0], instructions: "Work." }), done]);
  return Object.fromEntries(Object.entries(took).map(([name, all]) => { all.sort((a, b) => a - b); return [name, { times: all.length, middle: Math.round(all[all.length >> 1]), longest: Math.round(all.at(-1)) }]; }));
}
const longest = (seen) => Math.max(...Object.values(seen).map((one) => one.longest));
const size = () => `${(statSync(join(data, "bots.json")).size / 1e6).toFixed(1)} MB`;

let bots = [], given = 0, working = true;
try {
  mkdirSync(data);
  writeFileSync(join(data, "config.json"), JSON.stringify({ instances: { claude: { driver: "claudeAgent", displayName: "Fake", config: { cli: join(root, "server/testing/fake-claude-cli.ts") } } } }));
  await start();
  for (let n = 0; n < BOTS; n++) bots.push((await ask("/api/bots", "POST", { name: `Bot ${n}` })).bot.id);
  await stop();
  const people = seed(bots), before = size();
  const began = performance.now();
  await start();
  console.log(`${TASKS} conversations, bots.json ${before}, started in ${Math.round(performance.now() - began)} ms`);
  for (let n = 0; n < WORKING; n++) await ask(`/api/lazurio/work/w${n}`, "PUT", { bot: bots[n], instructions: "Work." });
  // Six bots always have something to do; the next piece comes once the last one ended.
  const six = Array.from({ length: WORKING }, async (_, n) => {
    while (working) {
      const id = `${n}-${given++}`;
      // A source takes ten pieces a minute.
      while ((await ask(`/api/lazurio/work/w${n}`, "POST", { id, event: "test.work", payload: { id } })).code === "full") { if (!working) return; await pause(500); }
      for (const late = Date.now() + 120_000; ; await pause(250)) { const [work] = (await ask(`/api/lazurio/work/w${n}?id=${id}`)).work; if (work?.state === "ended") { if (work.outcome !== "completed") throw new Error(`${id} ended ${work.outcome}: ${work.cause}`); break; } if (Date.now() > late) throw new Error(`${id} never ended`); }
    }
  });
  const told = (when, seen) => console.log(when.padEnd(8), JSON.stringify(seen));
  told("before", await watch(() => pause(SECONDS * 1_000)));
  let passed; const from = performance.now();
  told("during", await watch(async () => { passed = await ask("/api/lazurio/archive/pass", "POST"); while (passed.running) { await pause(1_000); passed = await ask("/api/lazurio/archive"); } }));
  console.log(`archived ${passed.archived} in ${Math.round((performance.now() - from) / 1_000)} s, live ${passed.live}, bots.json ${size()}`, passed.lastError ?? "", JSON.stringify(passed.kept ?? {}));
  // A long one has passes of its own, as the server makes them every ten minutes.
  const after = await watch(() => pause(AFTER * 1_000));
  told("after", after);
  working = false;
  await Promise.all(six);
  const live = new Set((await ask("/api/bots")).bots?.flatMap((bot) => bot.tasks?.map((task) => task.threadId) ?? []) ?? []), stored = readFileSync(join(data, "bots.json"), "utf8");
  check(!passed.lastError && passed.live <= LIMIT + given, `no more than ${LIMIT} conversations are live, and the ${given} that came meanwhile`);
  check(people.every((threadId) => live.has(threadId) || stored.includes(threadId)), `all ${people.length} conversations of people are still there`);
  check(longest(after) <= SLOWEST_MS, `every answer afterwards came within ${SLOWEST_MS} ms (the longest took ${longest(after)})`);
  check((await ask("/api/lazurio/archive/search?q=tests")).found.length > 0, "the archive finds its conversations");
  check(given >= 2 * WORKING, `${given} pieces of work ended while it went on`);
} catch (error) { failed++; console.error(error, log.slice(-3_000)); } finally { working = false; await stop(); rmSync(home, { recursive: true, force: true }); }
process.exit(failed ? 1 : 0);
