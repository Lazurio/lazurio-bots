// Teams from HenryBot: a release brings up to date what nobody has changed, and nothing else.
import { expect, test } from "vitest";
import { packageDocumentSchema } from "../../shared/package-format.ts";
import { HENRY, henryAmong, keepHenry, LOCAL, wordsOf } from "./henry.ts";
import releases from "./templates/henry-bot.releases.json" with { type: "json" };

const { brief, leader, worker } = HENRY.texts, NEWER = { brief: "Newer rules.\n", leader: "Newer leader.", worker: "Newer worker." };
function place(souls: string[], briefs: Record<string, string>) {
  const bots = souls.map((soul, i) => ({ id: `b${i}`, soul })), writes: string[] = [];
  return { bots, briefs, writes, deps: {
    store: { bots, patchBotProfile: (id: string, { soul }: { soul: string }) => { writes.push(id); bots.find((bot) => bot.id === id)!.soul = soul; } },
    teams: { names: () => Object.keys(briefs).filter(Boolean), brief: (team: string) => briefs[team], write: (team: string, text: string) => { writes.push(team); briefs[team] = text; } },
  } };
}

test("is a package upstream takes, and its release is named with its own words", () => {
  expect(packageDocumentSchema.safeParse(HENRY.document).error).toBeUndefined();
  expect(Object.keys(releases).at(-1)).toBe(HENRY.release);
  expect((releases as Record<string, object>)[HENRY.release]).toEqual({ brief: wordsOf(brief), leader: wordsOf(leader), worker: wordsOf(worker) });
  // Every worker works by the same words; the next release knows only one text of theirs.
  const { agents, team } = HENRY.document.package;
  expect(new Set(agents.filter((agent) => agent.key !== team.leader).map((agent) => agent.soul)).size).toBe(1);
  // The words of the releases that teams out there may have, from the older MausBot on: none may ever go.
  expect(Object.keys(releases).slice(0, 12)).toEqual(["1.0.0", "1.1.0", "1.1.1", "1.1.2", "1.1.3", "1.1.4", "1.1.5", "1.1.6", "1.1.7", "1.1.8", "1.1.9", "1.2.0"]);
});

test("a newer release changes what the template gave, in every team, and writes nothing twice", () => {
  const p = place([leader, worker, worker, "Somebody's bot."], { Steward: brief, "Steward 2": `${brief}\n`, Shop: "Be kind." });
  keepHenry(p.deps, NEWER);
  expect(p.bots.map((bot) => bot.soul)).toEqual([NEWER.leader, NEWER.worker, NEWER.worker, "Somebody's bot."]);
  expect(p.briefs).toEqual({ Steward: "Newer rules.", "Steward 2": "Newer rules.", Shop: "Be kind." });
  const same = place([leader, worker], { Steward: brief });
  keepHenry(same.deps);
  expect(same.writes).toEqual([]);
});

test("what somebody changed or emptied stays, and so does what an Environment added below our text", () => {
  const added = `${LOCAL}\n\nAsk about invoices first.`, mine = `${leader}\nNever on Fridays.`;
  const p = place([mine, "", `${worker}\n\n${added}`], { Steward: `${brief}\n\n${added}`, Other: `${brief.slice(1)}` });
  keepHenry(p.deps, NEWER);
  expect(p.bots.map((bot) => bot.soul)).toEqual([mine, "", `${NEWER.worker}\n\n${added}`]);
  expect(p.briefs).toEqual({ Steward: `Newer rules.\n\n${added}`, Other: brief.slice(1) });
});

test("knows a team that is there by its mark, whatever became of its words, and by its words where it has none", () => {
  const steward = { installedPackage: { id: "lazurio-steward" } }, ours = { installedPackage: { id: "henry-bot" } };
  for (const mark of [steward, ours, { installedPackage: { id: "lazurio-steward-large" } }]) expect(henryAmong([{ id: "x" }, { id: "a", soul: "Mine.", ...mark }, { id: "b", soul: "", chiefOfStaff: true, ...mark }])?.id).toBe("b");
  expect(henryAmong([{ id: "a", soul: worker }, { id: "b", soul: leader, chiefOfStaff: true }])?.id).toBe("b");
  expect(henryAmong([{ id: "a", soul: worker }, { id: "b", soul: "Mine." }])?.id).toBe("a");
  expect(henryAmong([{ id: "a", soul: leader, movedTo: {} }, { id: "b", soul: "" }, { id: "c", installedPackage: { id: "henry-bot-of-somebody" } }])).toBeUndefined();
});
