// The main bot and its template: what the template gave follows it, what people wrote stays theirs, whenever the server stops.
import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { packageDocumentSchema } from "../../shared/package-format.ts";
import { removeTempDir, waitForExit } from "../testing/cleanup.ts";
import { freePortBlock } from "../testing/ports.ts";
import { COORDINATOR, keepMainBot, type TemplateDeps } from "./templates.ts";
import coordinator from "./templates/coordinator-bot.openmaus.json" with { type: "json" };

type Bot = TemplateDeps["store"]["bots"][number];
/** Upstream's store in small: the whole record is written first, then it is so in memory, then everyone is told. */
function place(main: Partial<Bot> = {}, others: Bot[] = []) {
  const p = { set: undefined as string | undefined, writes: 0, failing: [] as number[] };
  let disk = JSON.stringify([...others, { id: "main", name: "Coordinator", defaultBot: {}, ...main }]);
  /** The server as it starts over what the disk holds. */
  const start = (template?: typeof COORDINATOR) => {
    const bots = JSON.parse(disk) as Bot[], bot = bots.find((one) => one.id === "main")!;
    let hear = (_change: { type: string; botId?: string }) => {};
    const patchBotProfile = (id: string, patch: object) => {
      const next = { ...bots.find((one) => one.id === id)!, ...patch };
      if (p.failing.includes(++p.writes)) throw new Error("no space");
      disk = JSON.stringify(bots.map((one) => one.id === id ? next : one));
      Object.assign(bots.find((one) => one.id === id)!, next);
      try { hear({ type: "bot", botId: id }); } catch { /* upstream's store tells the log and goes on */ }
    };
    return { bot, bots, keep: keepMainBot({ language: () => p.set, store: { bots, patchBotProfile, onChange: (listener) => { hear = listener; } } }, template), person: (patch: Partial<Bot>) => patchBotProfile("main", patch) };
  };
  return { p, start, disk: () => (JSON.parse(disk) as Bot[]).find((one) => one.id === "main")! };
}
const { en, cs } = COORDINATOR.texts, newer = (soul: string): typeof COORDINATOR => ({ ...COORDINATOR, release: "1.1.0", texts: { en: { ...en, soul, title: "Newer title" }, cs: { ...cs, soul: `${soul} česky` } } });

test("is a package upstream takes, and says all of it in Czech", () => {
  expect(packageDocumentSchema.safeParse(coordinator).error).toBeUndefined();
  expect(Object.keys(cs).sort()).toEqual(["description", "name", "soul", "title"]);
  for (const text of Object.values(cs)) expect(text.trim()).not.toBe("");
  expect(cs.soul.split("\n")).toHaveLength(en.soul.split("\n").length);
});

test("the main bot gets it in the language set for the place, and follows when that is changed", () => {
  const { p, start } = place(), { bot, keep } = start();
  keep();
  expect(bot).toMatchObject(en);
  keep();
  expect(p.writes).toBe(1);
  p.set = "cs-CZ";
  keep();
  expect(bot).toMatchObject({ ...cs, name: "Koordinátor" });
  p.set = undefined;
  keep();
  expect(bot.name).toBe("Coordinator");
});

test("a newer release changes only what people left as it was, also what they emptied", () => {
  const { p, start } = place(), first = start();
  p.set = "cs";
  first.keep();
  first.person({ name: "Šéf", description: "" });
  const second = start(newer("New duties"));
  second.keep();
  expect(second.bot).toMatchObject({ name: "Šéf", description: "", title: cs.title, soul: "New duties česky" });
  second.person({ soul: "Mine." });
  p.set = "en";
  const third = start(newer("Newest duties"));
  third.keep();
  expect(third.bot).toMatchObject({ name: "Šéf", description: "", title: "Newer title", soul: "Mine." });
});

test("what a person changed is theirs also after they write the template's words back, and saving it unchanged is no change", () => {
  const { start } = place(), { keep, person } = start();
  keep();
  person({ soul: "" });
  person({ soul: en.soul });
  person({ title: en.title });
  const later = start(newer("New duties"));
  later.keep();
  expect(later.bot).toMatchObject({ soul: en.soul, title: "Newer title" });
});

test("whichever write fails and wherever the server stops, a changed field stays the person's", () => {
  // The template is write 1, clearing the field 2, whose it is 3, the words back 4, and whose it is once more where that was lost.
  for (const failing of [[], [2], [3], [4], [5], [3, 5]]) for (let stop = 1; stop <= 3; stop++) {
    const { p, start, disk } = place(), { keep, person } = start(), said = `failing ${failing.join()} stopped after ${stop}`;
    p.failing = failing;
    keep();
    const steps = [() => person({ soul: "" }), () => person({ soul: en.soul })], done: boolean[] = [];
    for (const step of steps.slice(0, stop - 1)) { try { step(); done.push(true); } catch { done.push(false); } }
    // A change that was refused was none, and saving the same words after it is none either.
    const changed = done[0] === true, before = disk().soul, later = start(newer("New duties"));
    p.failing = [];
    later.keep();
    expect(later.bot.soul, said).toBe(changed ? before : "New duties");
    expect(later.bot.title, said).toBe("Newer title");
  }
});

test("a write of the template that fails changes nothing, and is made at the next look", () => {
  const { p, start, disk } = place(), { bot, keep } = start();
  p.failing = [1];
  expect(keep).toThrow("no space");
  expect(bot.title).toBeUndefined();
  expect(disk().lazurioTemplate).toBeUndefined();
  keep();
  expect(disk()).toMatchObject(en);
});

test("a main bot people had already written on keeps all of it, and one upstream named gets ours", () => {
  const theirs = place({ name: "Henry", title: "Boss", soul: "Be kind." });
  theirs.p.set = "cs";
  const run = theirs.start();
  run.keep();
  expect(run.bot).toMatchObject({ name: "Henry", title: "Boss", soul: "Be kind.", description: cs.description });
  const plain = place({ name: "MausBot" }).start();
  plain.keep();
  expect(plain.bot.name).toBe("Coordinator");
});

test("no name another bot has, no bot of a person's own, and nothing when the record cannot be read", () => {
  const taken = place({}, [{ id: "other", name: "koordinátor" }]);
  taken.p.set = "cs";
  const run = taken.start();
  run.keep();
  expect(run.bot).toMatchObject({ name: "Coordinator", title: cs.title });
  for (const main of [{ defaultBot: { person: "a@example.test" } }, { lazurioTemplate: { given: 1 } }]) {
    const other = place(main);
    other.start().keep();
    expect(other.p.writes).toBe(0);
  }
});

test.skipIf(process.platform === "win32")("on the running server it holds over a kill right after the words were written back", async () => {
  const home = mkdtempSync(join(tmpdir(), "lazurio-templates-")), port = await freePortBlock([0, 1]), base = `http://127.0.0.1:${port}`, config = (language: string) => writeFileSync(join(home, "data", "config.json"), JSON.stringify({ language }));
  mkdirSync(join(home, "data"));
  let server: ChildProcess | undefined;
  const start = async () => {
    server = spawn(process.execPath, ["--experimental-strip-types", "--no-warnings", "server/index.ts"], { cwd: join(import.meta.dirname, "..", ".."), stdio: "ignore", env: { PATH: process.env.PATH, HOME: home, TMPDIR: home, OMB_DATA_DIR: join(home, "data"), OMB_PORT: String(port), OMB_WEBHOOK_PORT: String(port + 1), OMB_BROWSER_CONNECTION: join(home, "b.json") } });
    for (const end = Date.now() + 40_000; !await fetch(`${base}/api/health`).then((res) => res.ok, () => false); await new Promise((again) => setTimeout(again, 100))) if (Date.now() > end) throw new Error("the server did not start");
  };
  const main = async () => (await (await fetch(`${base}/api/bots`)).json() as { bots: Bot[] }).bots.find((bot) => bot.defaultBot)!;
  const write = async (soul: string) => expect((await fetch(`${base}/api/bots/${(await main()).id}`, { method: "PATCH", headers: { "content-type": "application/json", origin: base }, body: JSON.stringify({ soul }) })).status).toBe(200);
  try {
    config("cs");
    await start();
    expect(await main()).toMatchObject({ name: "Koordinátor", soul: cs.soul });
    await write("");
    await write(cs.soul);
    server!.kill("SIGKILL");
    await waitForExit(server!);
    config("en");
    await start();
    expect(await main()).toMatchObject({ name: "Coordinator", title: en.title, soul: cs.soul });
  } finally { server?.kill("SIGKILL"); if (server) await waitForExit(server); await removeTempDir(home); }
}, 90_000);
