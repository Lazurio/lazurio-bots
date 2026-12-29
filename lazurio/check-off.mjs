// Boots this checkout's server on data of its own and proves on the running program that what is switched off stays off.
// Usage: node lazurio/check-off.mjs            (add --without-layer to see what upstream answers by itself)
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OFF_AREAS, OFF_COMMANDS, OFF_OPTIONS } from "../shared/lazurio/areas.ts";

const without = process.argv.includes("--without-layer");
const root = new URL("..", import.meta.url).pathname;
const home = mkdtempSync(join(tmpdir(), "lazurio-bots-check-"));
const freePort = () => new Promise((resolve) => { const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
const port = await freePort();
const env = { PATH: process.env.PATH, HOME: home, TMPDIR: home, OMB_DATA_DIR: join(home, "data"), OMB_PORT: String(port), OMB_WEBHOOK_PORT: String(await freePort()),
  OMB_BROWSER_CONNECTION: join(home, "browser-connection.json"), ...(without ? { VITEST: "1" } : {}) };
const server = spawn(process.execPath, ["--experimental-strip-types", "--no-warnings", "server/index.ts"], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
let log = ""; server.stdout.on("data", (d) => { log += d; }); server.stderr.on("data", (d) => { log += d; });
const base = `http://127.0.0.1:${port}`;
const failures = [];
const expect = (ok, what) => { if (!ok) failures.push(what); };
try {
  let up = false;
  for (let i = 0; i < 120 && !up; i++) { up = await fetch(`${base}/api/health`).then((r) => r.ok, () => false); if (!up) await new Promise((r) => setTimeout(r, 250)); }
  if (!up) throw new Error(`the server did not start:\n${log.slice(-2000)}`);

  const answers = {};
  for (const area of OFF_AREAS) for (const route of area.routes ?? []) for (const method of ["GET", "POST"]) {
    const res = await fetch(base + route.replaceAll("*", "probe"), { method, ...(method === "POST" ? { body: "{}", headers: { "content-type": "application/json", origin: base } } : {}) });
    const body = await res.json().catch(() => ({}));
    answers[`${method} ${route}`] = `${res.status}${body.code ? ` ${body.code}` : ""}`;
    expect(body.code === "lazurio_off" || res.status === 410, `${area.id}: ${method} ${route} answered ${res.status}`);
  }
  const catalog = await import("../server/drivers/agents-catalog.ts");
  if (!without) {
    // Every profile switch on, so a tool cannot hide behind a key that is not set here.
    const all = { skillAuthoring: true, skillBurger: true, sharedComputers: true, voiceNotes: true, speech: true, xResearch: true, research: true, cloudHome: false, memoryEnabled: true, chief: true, botId: "probe",
      team: true, board: true, mausbot: true, computerSelection: true, localVm: true, roomMeeting: true, imageGeneration: true, videoGeneration: true, hindsight: true, callPhone: true, meetings: true, appHosting: true };
    const names = catalog.availableTools(all).map((tool) => tool.name);
    const off = new Set(OFF_AREAS.flatMap((area) => area.tools ?? []));
    for (const name of names) expect(!off.has(name), `tool ${name} is offered to a bot`);
    console.log(`tools a bot is offered at most: ${names.length}`);
    console.log(names.sort().join(" "));
  }
  // The command line: every command that is off is refused, and no help names it.
  const cli = (...args) => spawnSync(process.execPath, ["--experimental-strip-types", "--no-warnings", "server/openmausbot.ts", ...args], { cwd: root, env, encoding: "utf8", timeout: 20_000 });
  for (const command of OFF_COMMANDS) expect(cli(command).status === 2, `command ${command} runs`);
  for (const option of OFF_OPTIONS) expect(cli("serve", option).status === 2, `option ${option} is accepted`);
  const help = cli("help", "all").stdout;
  expect(/openmausbot serve/.test(help), "the help is empty");
  for (const word of [...[...OFF_COMMANDS].map((name) => `openmausbot ${name}`), ...OFF_OPTIONS]) expect(!new RegExp(`${word}(?![a-z-])`).test(help), `the help names ${word}`);
  const { bots } = await fetch(`${base}/api/bots`).then((r) => r.json());
  expect(Array.isArray(bots) && bots.every((bot) => !bot.defaultBot), "upstream's helper was made");

  const config = await fetch(`${base}/api/config`).then((r) => r.json());
  expect(config.features?.browser === false, "the built-in browser is on");
  expect(config.privacy?.offTheGrid === true || config.features?.offTheGrid === true, "data may be sent to upstream");
  const policy = config.managedPolicy ?? config.managed ?? config.policy;
  expect(policy && Object.values(policy.computers).every((on) => on === false), "a computer of upstream's is allowed");
  // Someone asks for it back through the ordinary settings call.
  await fetch(`${base}/api/config`, { method: "PATCH", body: JSON.stringify({ features: { browser: true } }), headers: { "content-type": "application/json", origin: base } });
  const after = await fetch(`${base}/api/config`).then((r) => r.json());
  expect(after.features?.browser === false, "the built-in browser can be turned on in the settings");
  if (without) for (const [route, answer] of Object.entries(answers)) console.log(answer.padEnd(18), route);
} finally {
  server.kill(); await new Promise((r) => { server.exitCode === null ? server.once("exit", r) : r(); });
  rmSync(home, { recursive: true, force: true });
}
for (const failure of failures) console.error(`NOT OFF  ${failure}`);
console.log(failures.length ? `${failures.length} failures` : "everything switched off is off");
process.exit(failures.length ? 1 : 0);
