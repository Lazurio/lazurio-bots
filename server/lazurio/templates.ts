// Bots that come from a template of Lazurio's (templates/*.openmaus.json, upstream's package format, with the Czech beside it). What the
// template gave a bot stands in the bot's own record, so its texts and whose they are always reach the disk together. A newer release
// changes only what people left as it was: a field they wrote themselves, or emptied, is theirs from then on. Now that is the main bot,
// from CoordinatorBot.
import { z } from "zod";
import { layerOn } from "../../shared/lazurio/areas.ts";
import { mainBotName } from "../../shared/lazurio/name.ts";
import { readSectionContext, readSections, writeSectionContext } from "../section-context.ts";
import { keepHenry } from "./henry.ts";
import coordinator from "./templates/coordinator-bot.openmaus.json" with { type: "json" };
import czech from "./templates/coordinator-bot.cs.json" with { type: "json" };

const FIELDS = ["name", "title", "description", "soul"] as const;
type Field = (typeof FIELDS)[number];
type Texts = Record<Field, string>;
/** `given`: what the template gave and nobody has changed. */
const recordSchema = z.object({ template: z.string(), release: z.string(), language: z.enum(["en", "cs"]), given: z.partialRecord(z.enum(FIELDS), z.string()) });
type TemplateRecord = z.infer<typeof recordSchema>;

type Bot = { id: string; name: string; title?: string; description?: string; soul?: string; defaultBot?: unknown; lazurioTemplate?: unknown };
export interface TemplateDeps {
  /** Upstream's store: one call, one write of the whole record. */
  store: { readonly bots: readonly Bot[]; patchBotProfile(id: string, patch: Partial<Texts> & { lazurioTemplate?: TemplateRecord }): unknown; onChange(listener: (change: { type: string; botId?: string }) => void): unknown };
  /** The language set for this place. */
  language: () => string | undefined;
}

const agent = coordinator.package.agents[0]!;
const TEXTS: Record<"en" | "cs", Texts> = { en: { name: agent.name, title: agent.title, description: agent.description, soul: agent.soul }, cs: czech.coordinator };
export const COORDINATOR = { id: coordinator.package.id, release: coordinator.package.release, texts: TEXTS };
/** What a main bot has before any template: upstream's or our plain name and nothing else. */
const PLAIN = new Set(["MausBot", mainBotName("MausBot")]);

/** Keeps the main bot at its template. A field is the template's until somebody changes it, which is heard as it is saved, so writing the old
 * words again does not give it back. Saving it unchanged changes nothing. Only the language set for the place counts: what the pages of its
 * people show differs from person to person and day to day, and a bot needs one name. */
export function keepMainBot(deps: TemplateDeps, template = COORDINATOR) {
  const held = (bot: Bot, field: Field) => bot[field] ?? "";
  /** Null for a record nobody can read: that must not make a bot's texts ours again. */
  const recordOf = (bot: Bot): TemplateRecord | undefined | null => bot.lazurioTemplate === undefined ? undefined : recordSchema.safeParse(bot.lazurioTemplate).data ?? null;

  deps.store.onChange((change) => {
    const bot = change.type === "bot" ? deps.store.bots.find((one) => one.id === change.botId) : undefined, record = bot && recordOf(bot);
    if (!bot || !record) return;
    const given = Object.fromEntries(Object.entries(record.given).filter(([field, text]) => text === held(bot, field as Field)));
    if (Object.keys(given).length === Object.keys(record.given).length) return;
    const lazurioTemplate = { ...record, given };
    // In the live record first: if this write fails, the next one of anything in it carries it along. Until then the disk holds the changed
    // text, which says the same.
    bot.lazurioTemplate = lazurioTemplate;
    deps.store.patchBotProfile(bot.id, { lazurioTemplate });
  });

  return () => {
    const bot = deps.store.bots.find((one) => Boolean(one.defaultBot) && !(one.defaultBot as { person?: string }).person), record = bot && recordOf(bot);
    if (!bot || record === null) return;
    const language = /^cs(?:-|$)/i.test(deps.language()?.trim() ?? "") ? "cs" : "en", words = template.texts[language], given: Partial<Texts> = {}, patch: Partial<Texts> = {};
    for (const field of FIELDS) {
      const now = held(bot, field), ours = record ? record.given[field] === now : field === "name" ? PLAIN.has(now) : now === "";
      if (!ours) continue;
      // Two bots of one name would confuse whoever hands work on.
      const taken = field === "name" && now !== words.name && deps.store.bots.some((one) => one.id !== bot.id && one.name.trim().toLowerCase() === words.name.toLowerCase());
      given[field] = taken ? now : words[field];
      if (now !== given[field]) patch[field] = given[field]!;
    }
    const lazurioTemplate: TemplateRecord = { template: template.id, release: template.release, language, given };
    if (JSON.stringify(record) !== JSON.stringify(lazurioTemplate)) deps.store.patchBotProfile(bot.id, { ...patch, lazurioTemplate });
  };
}

/** At the start, and again each minute: the language of the place may be set at any time. */
export function lazurioTemplates(deps: TemplateDeps): void {
  if (!layerOn()) return;
  const keep = keepMainBot(deps);
  let told = "";
  const look = () => { try { keep(); told = ""; } catch (error) { const said = String(error); if (said !== told) console.error("[lazurio-templates] the main bot could not be brought to its template", error); told = said; } };
  look();
  try { keepHenry({ store: deps.store, teams: { names: readSections, brief: (team) => readSectionContext(team)?.text, write: writeSectionContext } }); } catch (error) { console.error("[lazurio-templates] a team from HenryBot could not be brought to its template", error); }
  setInterval(look, 60_000).unref();
}
