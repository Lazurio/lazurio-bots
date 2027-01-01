// Bots that come from a template of Lazurio's (templates/*.openmaus.json, upstream's package format, with the Czech beside it). What the
// template gave a bot is written down, so a newer release of it changes only what people left as it was: a field they wrote
// themselves, or emptied, is theirs from then on. Now that is the main bot, from CoordinatorBot.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { layerOn } from "../../shared/lazurio/areas.ts";
import { mainBotName } from "../../shared/lazurio/name.ts";
import { writeFileAtomic } from "../atomic.ts";
import coordinator from "./templates/coordinator-bot.openmaus.json" with { type: "json" };
import czech from "./templates/coordinator-bot.cs.json" with { type: "json" };

export const TEMPLATES_FILE = "lazurio-templates.json";
const FIELDS = ["name", "title", "description", "soul"] as const;
type Field = (typeof FIELDS)[number];
type Texts = Record<Field, string>;
/** `given`: what the template gave and nobody has changed. `was`: what stood there before, while it is being given: a stop in the middle finds
 * the one or the other, and both are the template's to replace. */
const texts = z.partialRecord(z.enum(FIELDS), z.string());
const ledgerSchema = z.object({ v: z.literal(1), bots: z.record(z.string(), z.object({ template: z.string(), release: z.string(), language: z.enum(["en", "cs"]), given: texts, was: texts.optional() })) });
type Ledger = z.infer<typeof ledgerSchema>;

type Bot = { id: string; name: string; title?: string; description?: string; soul?: string; defaultBot?: unknown };
export interface TemplateDeps {
  dataDir: string;
  store: { readonly bots: readonly Bot[]; patchBotProfile(id: string, patch: Partial<Texts>): unknown; onChange(listener: (change: { type: string; botId?: string }) => void): unknown };
  /** The language set for this place. */
  language: () => string | undefined;
  write?: typeof writeFileAtomic;
}

const agent = coordinator.package.agents[0]!;
const TEXTS: Record<"en" | "cs", Texts> = { en: { name: agent.name, title: agent.title, description: agent.description, soul: agent.soul }, cs: czech.coordinator };
export const COORDINATOR = { id: coordinator.package.id, release: coordinator.package.release, texts: TEXTS };
/** What a main bot has before any template: upstream's or our plain name and nothing else. */
const PLAIN = new Set(["MausBot", mainBotName("MausBot")]);
const isMain = (bot: Bot): boolean => Boolean(bot.defaultBot) && !(bot.defaultBot as { person?: string }).person;

/** Keeps the main bot at its template. A field is the template's until somebody changes it, which is heard as it is saved, so writing the old
 * words again does not give it back. Saving it unchanged changes nothing. Only the language set for the place counts: what the pages of its
 * people show differs from person to person and day to day, and a bot needs one name. */
export function keepMainBot(deps: TemplateDeps, template = COORDINATOR) {
  const file = join(deps.dataDir, TEMPLATES_FILE), write = deps.write ?? writeFileAtomic;
  let ledger: Ledger = { v: 1, bots: {} }, giving = false, unsaved = false;
  // A record nobody can read must not make a bot's texts ours again.
  if (existsSync(file)) { try { ledger = ledgerSchema.parse(JSON.parse(readFileSync(file, "utf8"))); } catch (error) { console.error(`[lazurio-templates] ${file} cannot be read, so the main bot stays as it is`, error); return () => {}; } }
  const save = () => { unsaved = true; write(file, JSON.stringify(ledger), { mode: 0o600 }); unsaved = false; };
  const held = (bot: Bot, field: Field) => bot[field] ?? "";

  deps.store.onChange((change) => {
    const entry = change.type === "bot" && !giving && change.botId ? ledger.bots[change.botId] : undefined, bot = entry && deps.store.bots.find((one) => one.id === change.botId);
    if (!entry || !bot) return;
    const taken = FIELDS.filter((field) => entry.given[field] !== undefined && entry.given[field] !== held(bot, field) && entry.was?.[field] !== held(bot, field));
    if (!taken.length) return;
    for (const field of taken) { delete entry.given[field]; delete entry.was?.[field]; }
    // Known here at once; what the disk would not take is written at the next look.
    try { save(); } catch (error) { console.error("[lazurio-templates] a change of the main bot could not be written down yet", error); }
  });

  return () => {
    const bot = deps.store.bots.find(isMain);
    if (!bot) return;
    const known = ledger.bots[bot.id], language = /^cs(?:-|$)/i.test(deps.language()?.trim() ?? "") ? "cs" : "en", words = template.texts[language];
    const given: Partial<Texts> = {}, was: Partial<Texts> = {}, patch: Partial<Texts> = {};
    for (const field of FIELDS) {
      const now = held(bot, field), ours = known ? known.given[field] === now || known.was?.[field] === now : field === "name" ? PLAIN.has(now) : now === "";
      if (!ours) continue;
      // Two bots of one name would confuse whoever hands work on.
      const taken = field === "name" && now !== words.name && deps.store.bots.some((one) => one.id !== bot.id && one.name.trim().toLowerCase() === words.name.toLowerCase());
      given[field] = taken ? now : words[field];
      if (now !== given[field]) { was[field] = now; patch[field] = given[field]!; }
    }
    const next = { template: template.id, release: template.release, language, given } as const;
    if (Object.keys(patch).length) {
      ledger.bots[bot.id] = { ...next, was };
      save();
      giving = true;
      try { deps.store.patchBotProfile(bot.id, patch); } finally { giving = false; }
    }
    if (!unsaved && JSON.stringify(ledger.bots[bot.id]) === JSON.stringify(next)) return;
    ledger.bots[bot.id] = next;
    save();
  };
}

/** At the start, and again each minute: the language of the place may be set at any time. */
export function lazurioTemplates(deps: TemplateDeps): void {
  if (!layerOn()) return;
  const keep = keepMainBot(deps);
  let told = "";
  const look = () => { try { keep(); told = ""; } catch (error) { const said = String(error); if (said !== told) console.error("[lazurio-templates] the main bot could not be brought to its template", error); told = said; } };
  look();
  setInterval(look, 60_000).unref();
}
