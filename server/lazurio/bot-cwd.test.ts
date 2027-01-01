// Where a new bot works when nobody says: the folder set for all, unless it is asked to keep one of its own.
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { removeTempDir, waitForExit } from "../testing/cleanup.ts";
import { freePortBlock } from "../testing/ports.ts";
import { boxEnvironmentAllows } from "../bot-box/env.ts";
import { defaultBotCwd, newBotCwd } from "./bot-cwd.ts";

const folders: string[] = [];
afterEach(() => { for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true }); });

test("the folder set for all is where a new bot starts; one it is given, or none, goes ahead", () => {
  const folder = mkdtempSync(join(tmpdir(), "lazurio-cwd-")), env = { OMB_DEFAULT_BOT_CWD: folder };
  folders.push(folder);
  expect(newBotCwd(undefined, env)).toBe(folder);
  expect(newBotCwd("/somewhere", env)).toBe("/somewhere");
  expect(newBotCwd("", env)).toBe("");
  for (const unset of [{}, { OMB_DEFAULT_BOT_CWD: " " }]) expect(newBotCwd(undefined, unset)).toBeUndefined();
  expect(() => defaultBotCwd({ OMB_DEFAULT_BOT_CWD: join(folder, "missing") })).toThrow("OMB_DEFAULT_BOT_CWD");
});

test("no variable of ours goes into a bot's box; upstream's own test decides for every other", () => {
  const root = join(import.meta.dirname, "..", ".."), ours = (path: string) => /(?:^|\/)lazurio\//.test(path);
  const files = execFileSync("git", ["ls-files", "server", "shared"], { cwd: root, encoding: "utf8" }).split("\n").filter((file) => file.endsWith(".ts") && !/\.test\.|\/testing\//.test(file));
  const names = (from: string[]) => new Set(from.flatMap((file) => readFileSync(join(root, file), "utf8").match(/\bOMB_[A-Z0-9_]+\b/g) ?? []));
  const theirs = names(files.filter((file) => !ours(file))), added = [...names(files.filter(ours))].filter((name) => !theirs.has(name));
  expect(added).toEqual(["OMB_DEFAULT_BOT_CWD"]);
  expect(added.filter((name) => boxEnvironmentAllows(name))).toEqual([]);
});

test.skipIf(process.platform === "win32")("so does one made through the running server, and the main bot; a folder that is gone stops it, whatever bots it has", async () => {
  const home = mkdtempSync(join(tmpdir(), "lazurio-cwd-")), port = await freePortBlock([0, 1]), base = `http://127.0.0.1:${port}`, all = join(home, "all"), own = join(home, "own");
  for (const folder of [join(home, "data"), all, own]) mkdirSync(folder);
  const start = () => spawn(process.execPath, ["--experimental-strip-types", "--no-warnings", "server/index.ts"], { cwd: join(import.meta.dirname, "..", ".."), stdio: ["ignore", "ignore", "pipe"],
    env: { PATH: process.env.PATH, HOME: home, TMPDIR: home, OMB_DATA_DIR: join(home, "data"), OMB_PORT: String(port), OMB_WEBHOOK_PORT: String(port + 1), OMB_BROWSER_CONNECTION: join(home, "b.json"), OMB_DEFAULT_BOT_CWD: all } });
  let server = start();
  try {
    for (const end = Date.now() + 40_000; !await fetch(`${base}/api/health`).then((res) => res.ok, () => false); await new Promise((again) => setTimeout(again, 100))) if (Date.now() > end) throw new Error("the server did not start");
    const make = async (settings?: object) => (await (await fetch(`${base}/api/bots`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Ada", ...(settings ? { settings } : {}) }) })).json() as { bot: { cwd?: string } }).bot.cwd;
    expect([await make(), await make({ cwd: own }), await make({ cwd: "" })]).toEqual([all, own, undefined]);
    const { bots } = await (await fetch(`${base}/api/bots`)).json() as { bots: Array<{ cwd?: string; defaultBot?: unknown }> };
    expect(bots.find((bot) => bot.defaultBot)?.cwd).toBe(all);
    server.kill();
    await waitForExit(server);
    rmSync(all, { recursive: true });
    server = start();
    let said = "";
    server.stderr.on("data", (text) => { said += text; });
    await waitForExit(server);
    expect([server.exitCode, said]).toEqual([1, expect.stringContaining(`OMB_DEFAULT_BOT_CWD: that folder doesn't exist: ${all}`)]);
  } finally { server.kill(); await waitForExit(server); await removeTempDir(home); }
}, 60_000);
