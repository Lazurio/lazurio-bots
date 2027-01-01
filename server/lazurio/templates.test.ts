// The main bot and its template: what the template gave follows it, what people wrote stays theirs.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { packageDocumentSchema } from "../../shared/package-format.ts";
import { COORDINATOR, keepMainBot, TEMPLATES_FILE, type TemplateDeps } from "./templates.ts";
import coordinator from "./templates/coordinator-bot.openmaus.json" with { type: "json" };

const folders: string[] = [];
afterEach(() => { for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true }); });
type Bot = TemplateDeps["store"]["bots"][number];
function place(main: Partial<Bot> = {}, others: Bot[] = []) {
  const dataDir = mkdtempSync(join(tmpdir(), "lazurio-templates-")), bot: Bot = { id: "main", name: "Coordinator", defaultBot: {}, ...main }, p = { set: undefined as string | undefined, shown: undefined as string | undefined, patches: 0 };
  folders.push(dataDir);
  const deps: TemplateDeps = { dataDir, configured: () => p.set, shown: () => p.shown, store: { bots: [...others, bot], patchBotProfile: (id, patch) => { p.patches++; expect(id).toBe("main"); return Object.assign(bot, patch); } } };
  return { p, bot, dataDir, keep: (template?: typeof COORDINATOR) => keepMainBot(deps, template) };
}
const { en, cs } = COORDINATOR.texts, newer = (soul: string): typeof COORDINATOR => ({ ...COORDINATOR, release: "1.1.0", texts: { en: { ...en, soul, title: "Newer title" }, cs: { ...cs, soul: `${soul} česky` } } });

test("is a package upstream takes, and says all of it in Czech", () => {
  expect(packageDocumentSchema.safeParse(coordinator).error).toBeUndefined();
  expect(Object.keys(cs).sort()).toEqual(["description", "name", "soul", "title"]);
  for (const text of Object.values(cs)) expect(text.trim()).not.toBe("");
  expect(cs.soul.split("\n")).toHaveLength(en.soul.split("\n").length);
});

test("the main bot gets it in English and is renamed once, by the first language a page shows", () => {
  const { p, bot, keep } = place();
  keep();
  expect(bot).toMatchObject(en);
  keep();
  expect(p.patches).toBe(1);
  p.shown = "cs-CZ";
  keep();
  expect(bot).toMatchObject({ ...cs, name: "Koordinátor" });
  // A colleague with an English page makes the pages differ, or alone shows English: the name stays.
  for (const shown of [undefined, "en"]) { p.shown = shown; keep(); }
  expect(bot.name).toBe("Koordinátor");
  p.set = "en";
  keep();
  expect(bot.name).toBe("Coordinator");
});

test("a newer release changes only what people left as it was, also what they emptied", () => {
  const { p, bot, keep } = place();
  p.set = "cs";
  keep();
  Object.assign(bot, { name: "Šéf", description: "" });
  keep(newer("New duties"));
  expect(bot).toMatchObject({ name: "Šéf", description: "", title: cs.title, soul: "New duties česky" });
  Object.assign(bot, { soul: "Mine." });
  keep(newer("Newest duties"));
  p.set = "en";
  keep(newer("Newest duties"));
  expect(bot).toMatchObject({ name: "Šéf", description: "", title: "Newer title", soul: "Mine." });
});

test("a main bot people had already written on keeps all of it, and one upstream named gets ours", () => {
  const theirs = place({ name: "Henry", title: "Boss", soul: "Be kind." });
  theirs.p.set = "cs";
  theirs.keep();
  expect(theirs.bot).toMatchObject({ name: "Henry", title: "Boss", soul: "Be kind.", description: cs.description });
  const plain = place({ name: "MausBot" });
  plain.keep();
  expect(plain.bot.name).toBe("Coordinator");
});

test("no name another bot has, no bot of a person's own, and nothing when the record cannot be read", () => {
  const taken = place({}, [{ id: "other", name: "koordinátor" }]);
  taken.p.set = "cs";
  taken.keep();
  expect(taken.bot).toMatchObject({ name: "Coordinator", title: cs.title });
  const own = place({ defaultBot: { person: "a@example.test" } });
  own.keep();
  expect(own.p.patches).toBe(0);
  const broken = place();
  writeFileSync(join(broken.dataDir, TEMPLATES_FILE), "{");
  broken.keep();
  expect(broken.p.patches).toBe(0);
  expect(readFileSync(join(broken.dataDir, TEMPLATES_FILE), "utf8")).toBe("{");
});
