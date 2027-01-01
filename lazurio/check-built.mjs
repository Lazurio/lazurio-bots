// Starts the server as a release carries it, one file without its sources around, and asks it what only our layer could have answered.
// What works from the sources can be missing there: a file nobody copied. Run `pnpm build:server` first.
// Usage: node --experimental-strip-types lazurio/check-built.mjs [folder of the built server, dist-server by default]
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = new URL("..", import.meta.url).pathname, built = resolve(process.argv[2] ?? join(root, "dist-server"));
if (!existsSync(join(built, "index.js"))) throw new Error(`no built server in ${built}`);
const home = mkdtempSync(join(tmpdir(), "lazurio-bots-built-"));
// Away from the sources, so nothing of them is found by chance.
cpSync(built, join(home, "dist-server"), { recursive: true });
cpSync(join(root, "package.json"), join(home, "package.json"));
symlinkSync(join(root, "node_modules"), join(home, "node_modules"));
mkdirSync(join(home, "data"));
const freePort = () => new Promise((done) => { const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => done(port)); }); });
const [port, hooks] = [await freePort(), await freePort()], base = `http://127.0.0.1:${port}`;
let log = "";
const server = spawn(process.execPath, [join(home, "dist-server", "index.js")], { cwd: home, stdio: ["ignore", "pipe", "pipe"],
  env: { PATH: process.env.PATH, HOME: home, TMPDIR: home, OMB_DATA_DIR: join(home, "data"), OMB_PORT: String(port), OMB_WEBHOOK_PORT: String(hooks), OMB_BROWSER_CONNECTION: join(home, "b.json") } });
for (const stream of [server.stdout, server.stderr]) stream.on("data", (text) => { log += text; });
const wrong = [];
try {
  for (const end = Date.now() + 40_000; !await fetch(`${base}/api/health`).then((r) => r.ok, () => false); await new Promise((again) => setTimeout(again, 150))) {
    if (Date.now() > end || server.exitCode !== null) throw new Error(`the built server did not start:\n${log.slice(-2_000)}`);
  }
  const ask = (path) => fetch(base + path).then((r) => r.json());
  const { bots } = await ask("/api/bots"), main = bots.find((bot) => bot.defaultBot), { en } = JSON.parse(readFileSync(join(root, "server/lazurio/welcome.json"), "utf8"));
  const { messages } = main ? await ask(`/api/threads/${main.threadId}/messages`) : { messages: [] };
  if (main?.name !== "Coordinator") wrong.push(`the main bot is ${main?.name ?? "missing"}, not Coordinator`);
  if (!JSON.stringify(messages[0] ?? {}).includes(en.intro[0])) wrong.push(`the main bot greets with other words than ours: ${JSON.stringify(messages[0]?.text)}`);
  if ((await ask("/api/lazurio/work")).contract !== 1) wrong.push("the local interface for handing work over does not answer");
  if (/ENOENT|Cannot find module/.test(log)) wrong.push(`a file is missing: ${/.*(?:ENOENT|Cannot find module).*/.exec(log)[0]}`);
} finally {
  server.kill();
  await new Promise((gone) => server.exitCode === null ? server.once("exit", gone) : gone());
  // What the server started may outlive it for a moment and still write here. The answers above are the check, not the tidying.
  try { rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch (error) { console.warn(`left behind: ${home} (${error.code})`); }
}
for (const one of wrong) console.error(one);
if (wrong.length) process.exit(1);
console.log("the built server greets as the Coordinator, answers as ours and misses no file");
