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
const ledgerSchema = z.object({ v: z.literal(1), bots: z.record(z.string(), z.object({ template: z.string(), release: z.string(), /** Absent while nobody knows it: the texts are English until then. */ language: z.enum(["en", "cs"]).optional(), given: z.partialRecord(z.enum(FIELDS), z.string()) })) });
type Ledger = z.infer<typeof ledgerSchema>;

type Bot = { id: string; name: string; title?: string; description?: string; soul?: string; defaultBot?: unknown };
export interface TemplateDeps {
  dataDir: string;
  store: { readonly bots: readonly Bot[]; patchBotProfile(id: string, patch: Partial<Texts>): unknown };
  /** The language set for this place; undefined while nobody set one. */
  configured: () => string | undefined;
  /** The one every page here shows, while nobody set one; undefined when they differ or none was open yet. */
  shown: () => string | undefined;
}

const agent = coordinator.package.agents[0]!;
const TEXTS: Record<"en" | "cs", Texts> = { en: { name: agent.name, title: agent.title, description: agent.description, soul: agent.soul }, cs: czech.coordinator };
export const COORDINATOR = { id: coordinator.package.id, release: coordinator.package.release, texts: TEXTS };
const spoken = (tag: string | undefined): "en" | "cs" | undefined => tag?.trim() ? /^cs(?:-|$)/i.test(tag.trim()) ? "cs" : "en" : undefined;
/** What a main bot has before any template: upstream's or our plain name and nothing else. */
const PLAIN = new Set(["MausBot", mainBotName("MausBot")]);

/** Brings the main bot to the template. Until somebody sets a language or a page shows one it is English; then the first one stays, so that a
 * colleague with another language does not rename the bot. Only a language set for the place changes it later. */
export function keepMainBot(deps: TemplateDeps, template = COORDINATOR): void {
  const bot = deps.store.bots.find((one) => one.defaultBot && !(one.defaultBot as { person?: string }).person), file = join(deps.dataDir, TEMPLATES_FILE);
  if (!bot) return;
  let ledger: Ledger = { v: 1, bots: {} };
  // A record nobody can read must not make a bot's texts ours again.
  if (existsSync(file)) { try { ledger = ledgerSchema.parse(JSON.parse(readFileSync(file, "utf8"))); } catch (error) { console.error(`[lazurio-templates] ${file} cannot be read, so the main bot stays as it is`, error); return; } }
  const known = ledger.bots[bot.id], set = spoken(deps.configured()), language = set ?? known?.language ?? spoken(deps.shown());
  const texts = template.texts[language ?? "en"], given: Partial<Texts> = { ...known?.given }, patch: Partial<Texts> = {};
  for (const field of FIELDS) {
    const now = bot[field] ?? "", ours = known ? given[field] === now : field === "name" ? PLAIN.has(now) : now === "";
    if (!ours) { delete given[field]; continue; }
    // Two bots of one name would confuse whoever hands work on.
    if (field === "name" && now !== texts.name && deps.store.bots.some((one) => one.id !== bot.id && one.name.trim().toLowerCase() === texts.name.toLowerCase())) { given.name = now; continue; }
    if (now !== texts[field]) patch[field] = texts[field];
    given[field] = texts[field];
  }
  if (Object.keys(patch).length) deps.store.patchBotProfile(bot.id, patch);
  const next = { template: template.id, release: template.release, ...(language ? { language } : {}), given };
  if (JSON.stringify(known) !== JSON.stringify(next)) writeFileAtomic(file, JSON.stringify({ v: 1, bots: { ...ledger.bots, [bot.id]: next } }), { mode: 0o600 });
}

/** At the start, and again each minute: the language may be set, or first shown by a page, at any time. */
export function lazurioTemplates(deps: TemplateDeps): void {
  if (!layerOn()) return;
  let told = "";
  const look = () => { try { keepMainBot(deps); } catch (error) { const said = String(error); if (said !== told) console.error("[lazurio-templates] the main bot could not be brought to its template", error); told = said; } };
  look();
  setInterval(look, 60_000).unref();
}
