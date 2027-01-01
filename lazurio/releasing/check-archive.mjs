// Starts an unpacked archive in an empty home, as an Environment runs it, and tries what it has to do there, above all what needs the
// packages in its node_modules: nothing installs them later. Usage: node lazurio/releasing/check-archive.mjs <package folder> <version>
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

const pkg = resolve(process.argv[2]), version = process.argv[3], root = new URL("../..", import.meta.url).pathname, wrong = [];
const home = mkdtempSync(join(tmpdir(), "lazurio-bots-archive-")), folder = join(home, "folder");
for (const name of ["data", "folder"]) mkdirSync(join(home, name));
// The person's own Claude; this one answers without an account.
writeFileSync(join(home, "data", "config.json"), JSON.stringify({ language: "cs", instances: { claude: { driver: "claudeAgent", displayName: "Claude", config: { cli: join(root, "server/testing/fake-claude-cli.ts") } } } }));

const from = createRequire(join(pkg, "dist-server", "index.js"));
/** A package as the server finds it, and never one from somewhere else. */
const own = (name) => { const path = from.resolve(name); if (!path.startsWith(pkg + sep)) throw new Error(`comes from ${path}`); return path; };
const packages = {
  "@anthropic-ai/claude-agent-sdk": async (name) => typeof (await import(pathToFileURL(own(name)).href)).query === "function",
  "@duckdb/node-api": async (name) => { own(name); const db = await (await from(name).DuckDBInstance.create(":memory:")).connect(); return String((await (await db.runAndReadAll("select 40 + 2 as n")).getRows())[0][0]) === "42"; },
  "@resvg/resvg-js": async (name) => { own(name); return new (from(name).Resvg)('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8"/></svg>').render().asPng().length > 50; },
  "@1password/sdk": async (name) => { own(name); return typeof from(name).createClient === "function"; },
  "@cursor/sdk": async (name) => { own(name); return Boolean(from(name).Agent); },
};
const listed = Object.keys(from(join(pkg, "package.json")).dependencies ?? {}).sort(), tried = Object.keys(packages).sort();
if (String(listed) !== String(tried)) wrong.push(`it needs ${listed.join(", ")} and this check tries ${tried.join(", ")}`);
for (const [name, works] of Object.entries(packages)) try { if (!await works(name)) wrong.push(`${name} does not do its work`); } catch (error) { wrong.push(`${name}: ${error.message}`); }

const freePort = () => new Promise((done) => { const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => done(port)); }); });
const [port, hooks] = [await freePort(), await freePort()], base = `http://127.0.0.1:${port}`;
let log = "";
const server = spawn(process.execPath, [join(pkg, "cli.js"), "serve", "--no-pair", "--port", String(port), "--data-dir", join(home, "data")], { cwd: folder, stdio: ["ignore", "pipe", "pipe"],
  env: { PATH: process.env.PATH, HOME: home, TMPDIR: home, OMB_WEBHOOK_PORT: String(hooks), OMB_DEFAULT_BOT_CWD: folder, OMB_BROWSER_CONNECTION: join(home, "b.json") } });
for (const stream of [server.stdout, server.stderr]) stream.on("data", (text) => { log += text; });
const ask = (path) => fetch(base + path).then((res) => res.json());
const post = (path, body) => fetch(base + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((res) => res.json());
const until = async (probe, ms, what) => { for (const end = Date.now() + ms; ; await new Promise((again) => setTimeout(again, 200))) { const got = await probe(); if (got) return got; if (Date.now() > end || server.exitCode !== null) throw new Error(what); } };
try {
  await until(() => fetch(`${base}/api/health`).then((res) => res.ok, () => false), 60_000, "the packed server does not start");
  const told = (await ask("/.well-known/openmausbot/environment")).version, { edition } = await ask("/api/edition"), main = (await ask("/api/bots")).bots.find((bot) => bot.defaultBot);
  if (told !== version) wrong.push(`the server says it is ${told}`);
  if (edition !== "oss") wrong.push(`it is the ${edition} edition`);
  if ((await ask("/api/lazurio/work")).contract !== 1) wrong.push("it takes no work from the intake");
  if (main?.name !== "Koordinátor") wrong.push(`the main bot is ${main?.name ?? "missing"}, not Koordinátor`);
  if (!(await fetch(base).then((res) => res.text())).includes('<div id="root"')) wrong.push("it serves no page");
  const { bot } = await post("/api/bots", { name: "Ada" });
  for (const one of [main, bot]) if (one && one.cwd !== folder) wrong.push(`${one.name} starts in ${one.cwd ?? "a folder of its own"}, not in the one set for all`);
  // A whole turn of a bot on Claude: the engine is loaded from the archive, and the answer stands in the conversation.
  const sent = await post(`/api/bots/${bot.id}/messages`, { text: "Say something." });
  const said = () => ask(`/api/threads/${bot.threadId}/messages`).then(({ messages }) => messages.findLast((message) => message.role === "bot" && message.kind === "text" && message.text?.trim()));
  await until(said, 40_000, `a bot on Claude does not answer: ${JSON.stringify(sent).slice(0, 300)} ${JSON.stringify((await ask(`/api/threads/${bot.threadId}/messages`)).messages?.slice(-2)).slice(0, 900)}`);
  if (/Cannot find (?:module|package)|MODULE_NOT_FOUND/.test(log)) wrong.push(`a package is missing: ${/.*(?:Cannot find|MODULE_NOT_FOUND).*/.exec(log)[0]}`);
} catch (error) {
  wrong.push(error.message, log.slice(-3_000));
} finally {
  server.kill();
  await new Promise((gone) => server.exitCode === null && server.signalCode === null ? server.once("exit", gone) : gone());
  // An installed Podman the server asked about itself leaves a folder nobody may open.
  spawnSync("chmod", ["-R", "u+rwX", home]);
  rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
for (const one of wrong) console.error(`archive: ${one}`);
if (wrong.length) process.exit(1);
console.log("the archive runs by itself: every package it needs is in it, and a bot on Claude answers");
