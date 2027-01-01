// The commands as an agent types them, against a running server: a bot with its instructions, a routine and a webhook for it, all of it
// changed, read and taken away again. What the fakes of automations.test.ts only assume about the addresses is seen here.
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, test } from "vitest";
import { removeTempDir, waitForExit } from "../../testing/cleanup.ts";
import { freePortBlock } from "../../testing/ports.ts";

const ROOT = join(import.meta.dirname, "..", "..", ".."), NODE = ["--experimental-strip-types", "--no-warnings"];
const home = mkdtempSync(join(tmpdir(), "lazurio-commands-"));
let child: ChildProcess | undefined;
afterAll(async () => { child?.kill(); if (child) await waitForExit(child); await removeTempDir(home); });

test.skipIf(process.platform === "win32")("an agent makes, changes, reads and takes away a bot's automations", async () => {
  const port = await freePortBlock([0, 1]), env = { PATH: process.env.PATH, HOME: home, TMPDIR: home, OMB_DATA_DIR: join(home, "data"), OMB_BROWSER_CONNECTION: join(home, "b.json"), OMB_DEFAULT_BOT_CWD: home };
  child = spawn(process.execPath, [...NODE, "server/index.ts"], { cwd: ROOT, stdio: "ignore", env: { ...env, OMB_PORT: String(port), OMB_WEBHOOK_PORT: String(port + 1) } });
  for (const end = Date.now() + 40_000; !await fetch(`http://127.0.0.1:${port}/api/health`).then((res) => res.ok, () => false);) {
    if (Date.now() > end) throw new Error("the server did not start");
    await new Promise((again) => setTimeout(again, 100));
  }
  /** No port is named: the command finds the server of its own data folder. */
  const cli = (...argv: string[]) => new Promise<{ code: number; out: string }>((done) => execFile(process.execPath, [...NODE, "server/openmausbot.ts", ...argv], { cwd: ROOT, env },
    (error, stdout, stderr) => done({ code: error ? Number(error.code) : 0, out: stdout + stderr })));
  const json = async (...argv: string[]) => { const { code, out } = await cli(...argv, "--json"); expect(code, out).toBe(0); return JSON.parse(out); };
  const soul = async () => (await (await fetch(`http://127.0.0.1:${port}/api/bots`)).json() as { bots: { name: string; soul?: string; title?: string }[] }).bots.find((bot) => bot.name === "Scout");

  await json("bot", "create", "Scout", "--title", "Release scout", "--prompt", "Check each release.");
  expect(await soul()).toMatchObject({ title: "Release scout", soul: "Check each release." });
  await json("bot", "update", "scout", "--prompt", "Check twice.");
  expect(await soul()).toMatchObject({ title: "Release scout", soul: "Check twice." });

  const { routine } = await json("routine", "create", "Morning", "--bot", "Scout", "--prompt", "Look around.", "--cron", "0 9 * * 1-5", "--tz", "Europe/Prague", "--timeout", "45m");
  expect(routine).toMatchObject({ enabled: true, timeoutMinutes: 45, schedule: { type: "cron", expression: "0 9 * * 1-5", timeZone: "Europe/Prague" } });
  expect((await json("routine", "update", "morning", "--pause", "--every", "30m", "--window", "9:00-17:00", "--no-timeout")).routine).toMatchObject({ enabled: false, schedule: { type: "interval", everyMinutes: 30, window: { start: "09:00", end: "17:00" } } });
  expect(await json("routine", "show", "Morning")).toMatchObject({ routine: { prompt: "Look around." }, runs: [] });

  const file = join(home, "hook.secret"), { webhook, credential } = await json("webhook", "create", "Deploys", "--bot", "Scout", "--prompt", "Check it.", "--event-types", "push", "--paused", "--secret-file", file);
  const first = readFileSync(file, "utf8");
  expect(webhook).toMatchObject({ enabled: false, eventTypes: ["push"] });
  expect([credential.secretFile, credential.secret]).toEqual([file, undefined]);
  const shown = await cli("webhook", "rotate", "Deploys", "--show-secret", "--secret-file", file, "--force"), second = readFileSync(file, "utf8").trim();
  expect([shown.code, second === first.trim(), shown.out.includes(second)]).toEqual([0, false, true]);
  const listed = (await cli("bot", "show", "Scout")).out;
  for (const one of ["Morning", "Deploys", "Release scout"]) expect(listed).toContain(one);
  expect(listed).not.toContain(second);

  const { team, bots } = await json("bot", "create", "--template", "HenryBot"), names = ["Henry", "Steward 1", "Steward 2", "Steward 3"];
  expect([team, bots.map((bot: { name: string }) => bot.name)]).toEqual(["Steward", names]);
  const all = (await (await fetch(`http://127.0.0.1:${port}/api/bots`)).json() as { bots: { name: string; section?: string; chiefOfStaff?: boolean; cwd?: string; soul: string }[] }).bots.filter((bot) => names.includes(bot.name)).sort((a, b) => a.name.localeCompare(b.name));
  expect(all.map((bot) => [bot.section, Boolean(bot.chiefOfStaff), bot.cwd])).toEqual(names.map((name) => ["Steward", name === "Henry", home]));
  expect(all[0]!.soul).toContain("result line");
  // Somebody rewrites every one of them: it is the same team still, and the same work would come to both.
  for (const name of names) await json("bot", "update", name, "--prompt", `${name} works our way.`);
  const again = await cli("bot", "create", "--template", "HenryBot");
  expect([again.code, again.out]).toEqual([6, expect.stringContaining("here already, with Henry")]);
  // Two who ask at once get one team between them.
  for (const name of [...names].reverse()) await json("bots", "delete", name, "--yes", "--port", String(port));
  const both = await Promise.all([1, 2].map(() => fetch(`http://127.0.0.1:${port}/api/lazurio/teams`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ template: "HenryBot" }) }).then((res) => res.status)));
  expect(both.sort()).toEqual([201, 409]);
  expect((await json("bots", "list")).bots.filter((bot: { name: string }) => bot.name.startsWith("Steward")).length).toBe(3);

  await json("routine", "delete", "Morning");
  await json("webhook", "delete", "Deploys");
  expect([(await json("routine", "list")).routines, (await json("webhook", "list")).webhooks]).toEqual([[], []]);
  expect((await cli("routine", "show", "Morning")).code).toBe(2);
}, 120_000);
