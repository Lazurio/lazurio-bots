// What a bot or a person can reach in this tree: tools, addresses, commands, settings pages, offers, switches, MCP servers.
// Usage: node lazurio/upstream/surface.mjs --write    writes surface.json, after someone decided about what is new
//        node lazurio/upstream/surface.mjs --check    fails while the tree has something surface.json does not know
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
globalThis.lazurioLayer = false; // everything upstream has, before the layer takes anything away
const root = new URL("../..", import.meta.url).pathname;
const file = join(root, "lazurio/upstream/surface.json");
const read = (path) => readFileSync(join(root, path), "utf8");
const all = (text, pattern) => [...text.matchAll(pattern)].map((match) => match[1]);
const sorted = (values) => [...new Set(values)].sort();

const sources = execFileSync("git", ["ls-files", "server/*.ts"], { cwd: root, encoding: "utf8" }).split("\n")
  .filter((path) => path && !/\.test\.ts$|\/testing\/|\/lazurio\//.test(path)).map(read).join("\n");
// A tool may be offered only in one kind of place, so each kind is asked.
const everything = ([cloudHome, team, chief]) => new Proxy({ botId: "probe", toolsOff: [], cloudHome, team, chief }, { get: (target, key) => key in target ? target[key] : key !== "room" });
const { availableTools } = await import(join(root, "server/drivers/agents-catalog.ts"));
const { HEADLESS_VERBS } = await import(join(root, "server/headless/args.ts"));
const { OFF_AREAS, routeOff } = await import(join(root, "shared/lazurio/areas.ts"));
const surface = {
  tools: sorted([0, 1, 2, 3, 4, 5, 6, 7].flatMap((kind) => availableTools(everything([kind & 1, kind & 2, kind & 4].map(Boolean))).map((tool) => tool.name))),
  // Two segments behind /api/internal, one elsewhere: finer than that, an address belongs to a part already known.
  routes: sorted(all(sources, /["'`](\/api\/(?:internal\/)?[a-z0-9][a-z0-9-]*)/g)),
  commands: sorted([...HEADLESS_VERBS, ...all(read("server/cli-usage.ts"), /argv\[0\] === "([a-z-]+)"/g), ...all(/command: ("[^;]+);/.exec(read("server/cli.ts"))[1], /"([a-z-]+)"/g)]),
  pages: sorted(all(/SETTINGS_PAGE_IDS = \[([^\]]+)\]/.exec(read("src/components/settings/settings-pages.ts"))[1], /"([a-z-]+)"/gi)),
  notices: sorted(all(/export const NOTICES = \[([^\]]+)\]/.exec(read("src/lib/notices.ts"))[1], /([A-Z_]{4,})/g)),
  servers: sorted(all(/SPAWNED_PROXIES = \{([^}]+)\}/.exec(read("server/proxy-paths.ts"))[1], /^\s*([a-zA-Z]+):/gm)),
};
for (const [kind, names] of Object.entries(surface)) if (names.length < 5) throw new Error(`${kind}: only ${names.length} found, upstream changed how it lists them`);

if (process.argv.includes("--write")) { writeFileSync(file, `${JSON.stringify(surface, null, 1)}\n`); console.log(`surface.json: ${Object.entries(surface).map(([kind, names]) => `${names.length} ${kind}`).join(", ")}`); process.exit(0); }
const known = JSON.parse(readFileSync(file, "utf8"));
let fresh = 0;
for (const [kind, names] of Object.entries(surface)) {
  const added = names.filter((name) => !known[kind].includes(name)), gone = known[kind].filter((name) => !names.includes(name));
  fresh += added.length + gone.length;
  if (added.length) console.log(`new ${kind}: ${added.map((name) => kind === "routes" && routeOff(name) ? `${name} (off)` : name).join(", ")}`);
  if (gone.length) console.log(`gone ${kind}: ${gone.join(", ")}`);
}
// A name on the list that upstream no longer has switches nothing off: it was renamed, or it can go.
const has = { tools: new Set(surface.tools), pages: new Set(surface.pages), commands: new Set(surface.commands) };
for (const area of OFF_AREAS) for (const kind of ["tools", "pages", "commands"]) for (const name of area[kind] ?? []) if (!has[kind].has(name)) { fresh++; console.log(`${area.id}: ${kind} ${name} is not in upstream any more`); }
console.log(fresh ? `${fresh} differences: put what does not belong here into shared/lazurio/areas.ts, then run surface.mjs --write` : "nothing new that nobody decided about");
process.exit(fresh ? 1 : 0);
