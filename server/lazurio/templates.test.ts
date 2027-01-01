// The main bot and its template: what the template gave follows it, what people wrote stays theirs.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { writeFileAtomic } from "../atomic.ts";
import { packageDocumentSchema } from "../../shared/package-format.ts";
import { COORDINATOR, keepMainBot, TEMPLATES_FILE, type TemplateDeps } from "./templates.ts";
import coordinator from "./templates/coordinator-bot.openmaus.json" with { type: "json" };

const folders: string[] = [];
afterEach(() => { for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true }); });
type Bot = TemplateDeps["store"]["bots"][number];
type Change = { type: string; botId?: string };
function place(main: Partial<Bot> = {}, others: Bot[] = [], dataDir = mkdtempSync(join(tmpdir(), "lazurio-templates-"))) {
  const bot: Bot = { id: "main", name: "Coordinator", defaultBot: {}, ...main }, p = { set: undefined as string | undefined, patches: 0, patchFails: false, diskFails: 0 };
  if (!folders.includes(dataDir)) folders.push(dataDir);
  /** The server over this data, as it starts; a later one is the same data after a restart. */
  const start = (template?: typeof COORDINATOR) => {
    let hear = (_change: Change) => {};
    const store: TemplateDeps["store"] = { bots: [...others, bot], onChange: (listener) => { hear = listener; }, patchBotProfile: (id, patch) => { if (p.patchFails) throw new Error("stopped"); p.patches++; expect(id).toBe("main"); Object.assign(bot, patch); hear({ type: "bot", botId: "main" }); } };
    const keep = keepMainBot({ dataDir, language: () => p.set, store, write: (path, text, options) => { if (p.diskFails-- > 0) throw new Error("no space"); writeFileAtomic(path, text, options); } }, template);
    return { keep, person: (patch: Partial<Bot>) => { Object.assign(bot, patch); hear({ type: "bot", botId: "main" }); } };
  };
  return { p, bot, dataDir, start, record: () => JSON.parse(readFileSync(join(dataDir, TEMPLATES_FILE), "utf8")).bots.main };
}
const { en, cs } = COORDINATOR.texts, newer = (soul: string): typeof COORDINATOR => ({ ...COORDINATOR, release: "1.1.0", texts: { en: { ...en, soul, title: "Newer title" }, cs: { ...cs, soul: `${soul} česky` } } });

test("is a package upstream takes, and says all of it in Czech", () => {
  expect(packageDocumentSchema.safeParse(coordinator).error).toBeUndefined();
  expect(Object.keys(cs).sort()).toEqual(["description", "name", "soul", "title"]);
  for (const text of Object.values(cs)) expect(text.trim()).not.toBe("");
  expect(cs.soul.split("\n")).toHaveLength(en.soul.split("\n").length);
});

test("the main bot gets it in the language set for the place, and follows when that is changed", () => {
  const { p, bot, start } = place(), { keep } = start();
  keep();
  expect(bot).toMatchObject(en);
  keep();
  expect(p.patches).toBe(1);
  p.set = "cs-CZ";
  keep();
  expect(bot).toMatchObject({ ...cs, name: "Koordinátor" });
  p.set = undefined;
  keep();
  expect(bot.name).toBe("Coordinator");
});

test("a newer release changes only what people left as it was, also what they emptied", () => {
  const { p, bot, start } = place(), first = start();
  p.set = "cs";
  first.keep();
  first.person({ name: "Šéf", description: "" });
  const second = start(newer("New duties"));
  second.keep();
  expect(bot).toMatchObject({ name: "Šéf", description: "", title: cs.title, soul: "New duties česky" });
  second.person({ soul: "Mine." });
  p.set = "en";
  start(newer("Newest duties")).keep();
  expect(bot).toMatchObject({ name: "Šéf", description: "", title: "Newer title", soul: "Mine." });
});

test("what a person changed is theirs also after they write the template's words back, and saving it unchanged is no change", () => {
  const { bot, start } = place(), { keep, person } = start();
  keep();
  person({ soul: "" });
  person({ soul: en.soul });
  person({ title: en.title });
  keep();
  start(newer("New duties")).keep();
  expect(bot).toMatchObject({ soul: en.soul, title: "Newer title" });
});

test("a change the disk did not take is known at once and written at the next look", () => {
  const { p, bot, start, record } = place(), { keep, person } = start();
  keep();
  p.diskFails = 1;
  person({ soul: "Mine." });
  person({ soul: en.soul });
  expect(record().given.soul).toBe(en.soul);
  keep();
  expect(record().given.soul).toBeUndefined();
  start(newer("New duties")).keep();
  expect(bot.soul).toBe(en.soul);
});

test("a stop between the two writes loses nothing: the next start gives it, and the bot is still the template's", () => {
  // Before the bot was changed.
  const before = place();
  before.p.patchFails = true;
  expect(() => before.start().keep()).toThrow("stopped");
  expect(before.bot.name).toBe("Coordinator");
  expect(before.bot.title).toBeUndefined();
  before.p.patchFails = false;
  before.start().keep();
  expect(before.bot).toMatchObject(en);
  // After it was, before the record said that it is done.
  const after = place();
  let writes = 0;
  const { bot, dataDir } = after, stopping = keepMainBot({ dataDir, language: () => undefined, store: { bots: [bot], onChange: () => {}, patchBotProfile: (_id, patch) => Object.assign(bot, patch) }, write: (path, text, options) => { if (++writes === 2) throw new Error("killed"); writeFileAtomic(path, text, options); } });
  expect(stopping).toThrow("killed");
  expect(bot).toMatchObject(en);
  expect(after.record().was).toBeDefined();
  after.start(newer("New duties")).keep();
  expect(bot).toMatchObject({ soul: "New duties", title: "Newer title" });
  expect(after.record().was).toBeUndefined();
  // Nothing could be written at all: the bot is not touched.
  const full = place();
  full.p.diskFails = 1;
  expect(() => full.start().keep()).toThrow("no space");
  expect(full.p.patches).toBe(0);
});

test("a main bot people had already written on keeps all of it, and one upstream named gets ours", () => {
  const theirs = place({ name: "Henry", title: "Boss", soul: "Be kind." });
  theirs.p.set = "cs";
  theirs.start().keep();
  expect(theirs.bot).toMatchObject({ name: "Henry", title: "Boss", soul: "Be kind.", description: cs.description });
  const plain = place({ name: "MausBot" });
  plain.start().keep();
  expect(plain.bot.name).toBe("Coordinator");
});

test("no name another bot has, no bot of a person's own, and nothing when the record cannot be read", () => {
  const taken = place({}, [{ id: "other", name: "koordinátor" }]);
  taken.p.set = "cs";
  taken.start().keep();
  expect(taken.bot).toMatchObject({ name: "Coordinator", title: cs.title });
  const own = place({ defaultBot: { person: "a@example.test" } });
  own.start().keep();
  expect(own.p.patches).toBe(0);
  const broken = place();
  writeFileSync(join(broken.dataDir, TEMPLATES_FILE), "{");
  broken.start().keep();
  expect(broken.p.patches).toBe(0);
  expect(readFileSync(join(broken.dataDir, TEMPLATES_FILE), "utf8")).toBe("{");
});
