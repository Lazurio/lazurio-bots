// Who reaches a bot's tabs, through the running server and its own gate: nobody who does not see the bot, and only who may chat
// with it changes what it holds. An address outside `/api/bots/<bot>` would pass by that gate.
import { spawn, type ChildProcess } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { IncomingMessage } from "node:http";
import type { BotAccessLevel } from "../../shared/bot-access.ts";
import type { VisibleSet } from "../bot-visibility.ts";
import { createBotAccessGate, levelNeeded } from "../host/bot-access-gate.ts";
import { requiredScope, type RequestAuth } from "../request-auth.ts";
import { SessionRegistry } from "../sessions.ts";
import { removeTempDir, waitForExit } from "../testing/cleanup.ts";
import { freePortBlock } from "../testing/ports.ts";

const ROOT = join(import.meta.dirname, "..", ".."), BOSS = "boss@example.test", ADA = "ada@example.test", BOB = "bob@example.test", TAB = "A".repeat(31) + "1", KEY = "lazurio-browser-access-fixture";
const tokens: Record<string, string> = {};
let home = "", base = "", log = "", child: ChildProcess;

const ask = async (as: string, method: string, path: string, body?: unknown) => {
  const res = await fetch(base + path, { method, headers: { authorization: `Bearer ${tokens[as]}`, ...(body === undefined ? {} : { "content-type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => ({})) as Record<string, any> };
};
const bot = async (name: string, people?: string[]) => {
  const { id } = (await ask(BOSS, "POST", "/api/bots", { name })).body.bot as { id: string };
  if (people) expect((await ask(BOSS, "PATCH", `/api/bots/${id}`, { visibility: { people } })).status).toBe(200);
  return id;
};
/** The three addresses, asked one after another: reading the strip, holding a tab and letting it go. */
const reach = async (as: string, id: string) => [
  (await ask(as, "GET", `/api/bots/${id}/lazurio-browser`)).status,
  (await ask(as, "POST", `/api/bots/${id}/lazurio-browser/hold`, { tabId: TAB })).status,
  (await ask(as, "POST", `/api/bots/${id}/lazurio-browser/release`, { tabId: TAB })).status,
];

describe.skipIf(process.platform === "win32")("a bot's tabs on a server people share", () => {
  beforeAll(async () => {
    home = mkdtempSync(join(tmpdir(), "lazurio-browser-access-"));
    const data = join(home, "data"), bin = join(home, ".local", "bin");
    for (const folder of [data, bin]) mkdirSync(folder, { recursive: true });
    mkdirSync(join(home, "run"), { mode: 0o700 });
    writeFileSync(join(bin, "lazurio"), `#!/bin/sh\necho '{"schema":"lazurio.browser-cli.v1","kind":"browser-link","session":null,"link":"https://browser.vm-01.example.lazurio.io/"}'\n`);
    chmodSync(join(bin, "lazurio"), 0o755);
    writeFileSync(join(data, "config.json"), JSON.stringify({ signIn: { admins: [BOSS], members: [ADA, BOB] } }));
    const role = (email: string) => email === BOSS ? ["admin", "client"] as const : ["client"] as const;
    const registry = new SessionRegistry({ file: join(data, "sessions.json"), emailScopes: (email) => [...role(email)] });
    for (const email of [BOSS, ADA, BOB]) tokens[email] = registry.issue({ label: email, email, scopes: [...role(email)] }).token;
    registry.close();
    const port = await freePortBlock([0, 1]);
    base = `http://127.0.0.1:${port}`;
    child = spawn(process.execPath, ["--experimental-strip-types", "--no-warnings", "server/index.ts"], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"],
      env: { PATH: process.env.PATH, HOME: home, TMPDIR: home, XDG_RUNTIME_DIR: join(home, "run"), OMB_DATA_DIR: data, OMB_PORT: String(port), OMB_WEBHOOK_PORT: String(port + 1), OMB_BROWSER_CONNECTION: join(home, "b.json"), OMB_TEST_INTERNAL_CAPABILITY_KEY: KEY } });
    for (const stream of [child.stdout!, child.stderr!]) stream.on("data", (text) => { log += text; });
    for (const end = Date.now() + 40_000; !await fetch(`${base}/api/health`).then((res) => res.ok, () => false);) {
      if (Date.now() > end) throw new Error(`the server did not start:\n${log.slice(-2_000)}`);
      await new Promise((again) => setTimeout(again, 150));
    }
  }, 60_000);
  afterAll(async () => { child?.kill(); if (child) await waitForExit(child); await removeTempDir(home); });

  it("are nobody's who does not see the bot", async () => {
    const hidden = await bot("Payroll", [ADA]), shown = await bot("Helpdesk");
    expect(await reach(BOB, hidden), log.slice(-1_500)).toEqual([404, 404, 404]);
    for (const who of [ADA, BOSS]) expect(await reach(who, hidden), who).toEqual([200, 200, 200]);
    for (const who of [ADA, BOB, BOSS]) expect(await reach(who, shown), who).toEqual([200, 200, 200]);
    // A hidden bot answers exactly as one that does not exist.
    for (const [method, path] of [["GET", ""], ["POST", "/hold"], ["POST", "/release"]] as const) {
      const [secret, none] = [await ask(BOB, method, `/api/bots/${hidden}/lazurio-browser${path}`, method === "POST" ? { tabId: TAB } : undefined), await ask(BOB, method, `/api/bots/nobody/lazurio-browser${path}`, method === "POST" ? { tabId: TAB } : undefined)];
      expect([secret.status, secret.body.error], method + path).toEqual([none.status, none.body.error]);
      expect(secret.body, method + path).toEqual(none.body);
    }
  }, 60_000);

  it("are no business of a device paired without a person's sign-in", () => {
    for (const [method, path] of [["GET", ""], ["POST", "/hold"], ["POST", "/release"]] as const) {
      expect(requiredScope(method, `/api/bots/payroll/lazurio-browser${path}`, {}, false)).toBe("admin");
      expect(requiredScope(method, `/api/bots/payroll/lazurio-browser${path}`, {}, true)).toBe("client");
    }
  });

  it("get the card of a step the bot hands to the person, and no page with a Lazurio account does", async () => {
    const id = await bot("Clerk"), { threadId } = (await ask(BOSS, "GET", "/api/bots")).body.bots.find((one: { id: string }) => one.id === id) as { threadId: string };
    const minted = await fetch(`${base}/api/testing/internal-capability`, { method: "POST", headers: { "content-type": "application/json", "x-openmausbot-test-capability": KEY }, body: JSON.stringify({ botId: id, threadId }) });
    const { token } = await minted.json() as { token: string };
    const hand = async (body: Record<string, unknown>) => {
      const res = await fetch(`${base}/api/internal/request-sign-in`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body) });
      return { status: res.status, body: await res.json() as Record<string, any> };
    };
    const step = { instruction: "Sign in to the shop on the open page.", kind: "sign_in" };
    // Without a tab of its own there is nothing to show a person, and the bot hears how to open one.
    expect(await hand(step)).toMatchObject({ status: 409, body: { error: expect.stringContaining(`lazurio browser window --session bot-${id}`) } });
    expect((await hand({ site: "https://shop.example" })).status).toBe(400);
    expect((await hand({ ...step, target: "computer" })).status).toBe(409);
    const sockets = join(home, "run", "agent-browser");
    mkdirSync(sockets, { recursive: true });
    writeFileSync(join(sockets, `bot-${id}.target`), JSON.stringify({ targetId: TAB, url: "about:blank", pinned: true }));
    writeFileSync(join(sockets, `bot-${id}.pid`), String(process.pid));
    const asked = await hand({ ...step, site: "https://shop.example/login" });
    expect(asked, log.slice(-1_500)).toMatchObject({ status: 201, body: { place: "browser" } });
    const own = await hand({ ...step, site: "https://dashboard.lazurio.io/" });
    expect(own.status).toBe(201);
    const { body } = await ask(BOSS, "GET", `/api/threads/${threadId}/messages`);
    const card = (messageId: string) => (body.messages as Array<{ id: string; signIn?: Record<string, unknown> }>).find((one) => one.id === messageId)?.signIn;
    expect(card(asked.body.messageId)).toMatchObject({ tab: TAB, site: "shop.example", place: "browser", need: "sign_in", instruction: step.instruction });
    expect(card(own.body.messageId)).toMatchObject({ url: "https://dashboard.lazurio.io/" });
    expect(card(own.body.messageId)).not.toHaveProperty("tab");
    expect((await ask(BOSS, "POST", `/api/bots/${id}/sign-in-cards/${asked.body.messageId}/done`, { threadId })).status).toBe(200);
  }, 60_000);

  // Levels exist only on a team's Cloud, which is off here; the gate that weighs them is upstream's own.
  it("change only for who may chat with the bot, by upstream's own gate", () => {
    const gate = createBotAccessGate({ botName: () => "Payroll", roomBots: () => undefined, threadOwner: () => undefined, routine: () => undefined, run: () => undefined, routineWriter: () => undefined });
    const weigh = (level: BotAccessLevel, method: string, action = "") =>
      gate({} as IncomingMessage, { kind: "session" } as RequestAuth, method, `/api/bots/payroll/lazurio-browser${action}`, { member: true, filtersThreads: true, level: () => level } as unknown as VisibleSet);
    expect(weigh("view", "GET")).toBeNull();
    for (const action of ["/hold", "/release"]) {
      expect(weigh("view", "POST", action), action).toMatchObject({ error: expect.stringContaining("Payroll") });
      expect(levelNeeded("POST", `/api/bots/payroll/lazurio-browser${action}`)).toBe("chat");
    }
  });
});
