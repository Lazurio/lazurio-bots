// Henry, who takes work from GitHub for an Organization, and the workers he hands it to: a team that comes from HenryBot
// (templates/henry-bot.openmaus.json, upstream's package format). `openmausbot bot create --template HenryBot` makes one. A newer release
// of ours brings the texts of every such team up to date at the start, and only texts nobody has changed.
//
// What the template gave is known by its words: henry-bot.releases.json names every release's, the older MausBot's among them, so a team
// that moves here from it is kept up to date too. A text with other words is somebody's own and stays. So does what stands below LOCAL,
// where an Environment adds its own to ours; the older MausBot's tool for these teams writes it there.
import { createHash } from "node:crypto";
import henry from "./templates/henry-bot.openmaus.json" with { type: "json" };
import releases from "./templates/henry-bot.releases.json" with { type: "json" };

type Part = "brief" | "leader" | "worker";
type Bot = { id: string; soul?: string; chiefOfStaff?: boolean; movedTo?: unknown; installedPackage?: { id?: string } };
export interface HenryDeps {
  store: { readonly bots: readonly Bot[]; patchBotProfile(id: string, patch: { soul: string }): unknown };
  teams: { names(): readonly string[]; brief(team: string): string | undefined; write(team: string, text: string): unknown };
}

const { team, agents, release } = henry.package, soulOf = (leads: boolean) => agents.find((agent) => (agent.key === team.leader) === leads)!.soul;
const TEXTS: Record<Part, string> = { brief: team.brief, leader: soulOf(true), worker: soulOf(false) };
export const HENRY = { document: henry, release, texts: TEXTS };
export const LOCAL = "## Local additions (kept by henry-profile; where they differ from the text above, they win)";

export const wordsOf = (text: string) => createHash("sha256").update(text.trimEnd()).digest("hex");
const GIVEN = (part: Part) => new Set(Object.values(releases as Record<string, Record<Part, string>>).map((one) => one[part]));
const given: Record<Part, ReadonlySet<string>> = { brief: GIVEN("brief"), leader: GIVEN("leader"), worker: GIVEN("worker") };
function split(text: string): { ours: string; local: string } {
  const at = text.indexOf(LOCAL);
  return at < 0 ? { ours: text, local: "" } : { ours: text.slice(0, at), local: text.slice(at) };
}
/** Whether these words are the template's of any release, whatever an Environment added below them. */
const fromHenry = (text: string | undefined, part: Part) => Boolean(text) && given[part].has(wordsOf(split(text!).ours));
/** Whether a bot is of a team from this template, whatever somebody made of its words: the import leaves the package's id in its record,
 * the older MausBot's import did too. One without it is known by its words. */
const ofHenry = (bot: Bot) => /^(?:henry-bot$|lazurio-steward)/.test(bot.installedPackage?.id ?? "") || fromHenry(bot.soul, "leader") || fromHenry(bot.soul, "worker");
/** A bot of such a team, the one that leads it if there is more than one. */
export const henryAmong = <T extends Bot>(bots: readonly T[]): T | undefined => {
  const team = bots.filter((bot) => !bot.movedTo && ofHenry(bot));
  return team.find((bot) => bot.chiefOfStaff) ?? team[0];
};

/** The text as this release has it, or null when it is somebody's own or up to date. */
function newer(text: string | undefined, part: Part, texts: Record<Part, string>): string | null {
  if (!fromHenry(text, part)) return null;
  const { ours, local } = split(text!), now = texts[part].trimEnd();
  return ours.trimEnd() === now ? null : local ? `${now}\n\n${local}` : now;
}

/** Brings every team from the template to this release. Once at the start: a release changes only with the server. */
export function keepHenry({ store, teams }: HenryDeps, texts = TEXTS): void {
  for (const name of ["", ...teams.names()]) {
    const text = newer(teams.brief(name), "brief", texts);
    if (text !== null) teams.write(name, text);
  }
  for (const bot of store.bots) for (const part of ["leader", "worker"] as const) {
    const soul = bot.movedTo ? null : newer(bot.soul, part, texts);
    if (soul !== null) { store.patchBotProfile(bot.id, { soul }); break; }
  }
}
