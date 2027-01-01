// Boots this checkout's server on data of its own and proves on the running program that what is switched off stays off.
// Usage: node lazurio/check-off.mjs   (with shared/lazurio/on.ts off it fails and lists what upstream answers by itself)
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OFF_AREAS, OFF_COMMANDS, OFF_OPTIONS } from "../shared/lazurio/areas.ts";
import { mainBotName } from "../shared/lazurio/name.ts";
import { LAYER } from "../shared/lazurio/on.ts";

const without = !LAYER;
const root = new URL("..", import.meta.url).pathname;
const home = mkdtempSync(join(tmpdir(), "lazurio-bots-check-"));
const freePort = () => new Promise((resolve) => { const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
const port = await freePort();
const env = { PATH: process.env.PATH, HOME: home, TMPDIR: home, OMB_DATA_DIR: join(home, "data"), OMB_PORT: String(port), OMB_WEBHOOK_PORT: String(await freePort()),
  OMB_BROWSER_CONNECTION: join(home, "browser-connection.json"), LAZURIO_HOSTS_LOG: join(home, "hosts.txt"), FAKE_CLAUDE_DUMP: join(home, "turn.json") };
mkdirSync(env.OMB_DATA_DIR, { recursive: true });
// The Platform's command, which says that this Environment has a browser. The server asks nothing else of it here.
mkdirSync(join(home, ".local/bin"), { recursive: true });
writeFileSync(join(home, ".local/bin/lazurio"), `#!/bin/sh\necho '{"schema":"lazurio.browser-cli.v1","kind":"browser-link","session":null,"link":"https://browser.vm-01.example.lazurio.io/"}'\n`, { mode: 0o755 });
writeFileSync(join(env.OMB_DATA_DIR, "config.json"), JSON.stringify({ instances: { claude: { driver: "claudeAgent", displayName: "Fake", config: { cli: join(root, "server/testing/fake-claude-cli.ts") } } } }));
const server = spawn(process.execPath, ["--experimental-strip-types", "--no-warnings", "--import", "./lazurio/log-hosts.mjs", "server/index.ts"], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
let log = ""; server.stdout.on("data", (d) => { log += d; }); server.stderr.on("data", (d) => { log += d; });
const base = `http://127.0.0.1:${port}`;
// Each request on a connection of its own: the server closes an idle one, on a busy machine just as the next request takes it.
const fetch = (url, init = {}) => globalThis.fetch(url, { ...init, headers: { ...init.headers, connection: "close" } });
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
  // The Platform's screens let this origin place them (src/lazurio/LazurioScreens.tsx), so nothing a bot wrote may become a page of it.
  const page = await fetch(`${base}/api/page-files/${"a".repeat(43)}/index.html`);
  expect(/(^|;)\s*sandbox(?![^;]*allow-same-origin)/.test(page.headers.get("content-security-policy") ?? ""), "a bot's page is served without a sandbox");
  for (const type of ["text/html", "image/svg+xml", "application/xhtml+xml"]) {
    const kept = await fetch(`${base}/api/attachments?name=page`, { method: "POST", headers: { "content-type": type, origin: base }, body: '<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>' });
    expect(kept.status >= 400, `a file of ${type} is kept as an attachment, which is shown on this origin`);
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
  const main = bots?.filter((bot) => bot.defaultBot) ?? [];
  expect(main.length === 1 && main[0].chiefOfStaff && Boolean(main[0].pinned) === !without && main[0].name === mainBotName("MausBot"), `the main bot is ${JSON.stringify(main.map(({ name, chiefOfStaff }) => ({ name, chiefOfStaff })))}`);
  const gone = await fetch(`${base}/api/bots/${main[0]?.id}`, { method: "DELETE", headers: { origin: base } });
  expect(gone.status === 409, `the main bot can be deleted (${gone.status})`);

  if (!without) {
    // Upstream may reword its helper; the main bot must still be told its role here and nothing of upstream's.
    const [{ botPersona }, { lazurioPrompt, MAIN_BOT }] = await Promise.all([import("../server/system-prompt.ts"), import("../server/lazurio/prompt.ts")]);
    const { text } = lazurioPrompt([{ id: "persona", label: "Identity", text: botPersona({ name: mainBotName("MausBot"), defaultBot: {} }) }], "probe").find((part) => part.id === "persona");
    expect(text.includes(MAIN_BOT) && !/MausBot|\bapps\b/.test(text), `the main bot is told: ${text}`);
    const first = await fetch(`${base}/api/threads/${main[0]?.threadId}/messages`).then((r) => r.text());
    expect(first.includes("the main bot of this Environment") && !first.includes("MausBot"), `the main bot introduces itself: ${first.slice(0, 600)}`);
  }

  // One turn of a real bot on upstream's fake engine, which writes down what it was given.
  const send = (path, body) => fetch(base + path, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", origin: base } }).then((r) => r.json());
  const made = await send("/api/bots", { name: "Probe" });
  const bot = made.bot ?? made;
  await send(`/api/bots/${bot.id}/messages`, { text: "Hello" });
  for (let i = 0; i < 80 && !existsSync(env.FAKE_CLAUDE_DUMP); i++) await new Promise((r) => setTimeout(r, 250));
  const turn = existsSync(env.FAKE_CLAUDE_DUMP) ? JSON.parse(readFileSync(env.FAKE_CLAUDE_DUMP, "utf8")) : undefined;
  expect(turn, "the bot's turn never reached its engine");
  if (turn) {
    const { OFF_WORDS } = await import("../server/lazurio/prompt.ts");
    const named = turn.systemPrompt.match(new RegExp(OFF_WORDS, "g")) ?? [];
    expect(!named.length, `a bot is told about ${[...new Set(named)].join(", ")}`);
    expect(!/MausBot/.test(turn.systemPrompt), "a bot is told it works in MausBot");
    expect(turn.systemPrompt.includes(`agent-browser --cdp 9222 --session bot-${bot.id} `), "a bot is not told about the Environment browser");
    expect(turn.argv.includes("bypassPermissions"), "a bot does not start with full access");
    const servers = Object.keys(turn.mcpConfig?.mcpServers ?? {});
    expect(!servers.some((name) => /browser|computer|phone|composio|highlevel|email/i.test(name)), `a bot is given the servers ${servers}`);
    console.log(`a turn: ${turn.systemPrompt.length} characters of instructions, servers ${servers.join(", ")}`);
    if (!without) {
      const { HAND_OUT, MAIN_BOT, OWN_WORK } = await import("../server/lazurio/prompt.ts");
      expect(readFileSync(new URL("../server/chief-of-staff.ts", import.meta.url), "utf8").includes(OWN_WORK), "upstream reworded what a Chief does itself; look at OWN_WORK in server/lazurio/prompt.ts");
      rmSync(env.FAKE_CLAUDE_DUMP);
      await send(`/api/bots/${main[0].id}/messages`, { text: "Hello" });
      for (let i = 0; i < 80 && !existsSync(env.FAKE_CLAUDE_DUMP); i++) await new Promise((r) => setTimeout(r, 250));
      const told = existsSync(env.FAKE_CLAUDE_DUMP) ? JSON.parse(readFileSync(env.FAKE_CLAUDE_DUMP, "utf8")).systemPrompt : "";
      expect(told.includes(MAIN_BOT) && told.includes(HAND_OUT) && !told.includes(OWN_WORK), "the main bot's turn does not carry its role, or tells it to do the bots' work");
    }
  }

  // Engines run on the Environment's sign-ins: nothing here offers to sign one in, install it or take a key for it.
  const { instances = [] } = await fetch(`${base}/api/instances`).then((r) => r.json());
  expect(instances.length > 0, "no engine is listed");
  for (const engine of instances) {
    expect(engine.readOnly && !engine.install && !engine.authentication, `engine ${engine.instanceId} can be set up here`);
    expect(["claude", "codex"].includes(engine.instanceId) || engine.snapshot.unverified || (engine.snapshot.state === "available" && engine.snapshot.authenticated !== false), `engine ${engine.instanceId} is listed and not ready`);
  }

  const config = await fetch(`${base}/api/config`).then((r) => r.json());
  expect(config.features?.browser === false, "the built-in browser is on");
  expect(config.privacy?.offTheGrid === true || config.features?.offTheGrid === true, "data may be sent to upstream");
  const policy = config.managedPolicy ?? config.managed ?? config.policy;
  expect(policy && Object.values(policy.computers).every((on) => on === false), "a computer of upstream's is allowed");
  // Someone asks for it back through the ordinary settings call.
  await fetch(`${base}/api/config`, { method: "PATCH", body: JSON.stringify({ features: { browser: true } }), headers: { "content-type": "application/json", origin: base } });
  const after = await fetch(`${base}/api/config`).then((r) => r.json());
  expect(after.features?.browser === false, "the built-in browser can be turned on in the settings");
  // What leaves: two public lists are read, the models and the engines' versions. Nothing else is called.
  const hosts = existsSync(env.LAZURIO_HOSTS_LOG) ? readFileSync(env.LAZURIO_HOSTS_LOG, "utf8").trim().split("\n") : [];
  const reader = /\/server\/(?:model-manifest|drivers)\//;
  const readers = new Set(hosts.filter((line) => reader.test(line)).map((line) => line.split("\t")[0]));
  // A connection made for a fetch has only Node's own code on its stack: it goes where a known reader asked.
  for (const line of hosts) expect(line.includes("/server/") ? reader.test(line) : readers.has(line.split("\t")[0]), `the server called ${line.slice(0, 300)}`);

  if (without) for (const [route, answer] of Object.entries(answers)) console.log(answer.padEnd(18), route);
} finally {
  server.kill(); if (server.exitCode === null) await new Promise((r) => server.once("exit", r));
  rmSync(home, { recursive: true, force: true });
}
for (const failure of failures) console.error(`NOT OFF  ${failure}`);
console.log(failures.length ? `${failures.length} failures` : "everything switched off is off");
process.exit(failures.length ? 1 : 0);
