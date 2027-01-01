// What a release changed in the words we have in Czech (src/lazurio/cs.json for the page, server/lazurio/cs.json for what the server writes).
// Usage: node lazurio/upstream/czech.mjs <ref of the release before> [--drop]
// It never fails: a text without Czech reads in English. `NEW` are texts beside ones that have Czech, `CHANGED` are ours that may now say
// something else. Those gone from upstream are counted, and taken out with --drop.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const [before, drop] = process.argv.slice(2), EN = "src/locales/en.json", OURS = ["src/lazurio/cs.json", "server/lazurio/cs.json"];
const old = JSON.parse(execFileSync("git", ["show", `${before}:${EN}`], { encoding: "utf8", maxBuffer: 64 << 20 })), now = JSON.parse(readFileSync(EN, "utf8"));
const packs = OURS.map((file) => [file, JSON.parse(readFileSync(file, "utf8"))]), czech = Object.assign({}, ...packs.map(([, pack]) => pack));
// An area belongs to us when most of it has Czech; what is off here has none and is not asked for.
const area = (key) => key.split(".").slice(0, -1).join("."), share = new Map();
for (const key of Object.keys(old)) { const one = share.get(area(key)) ?? [0, 0]; one[0]++; if (key in czech) one[1]++; share.set(area(key), one); }
const ours = (key) => { for (let at = area(key); at; at = at.includes(".") ? at.slice(0, at.lastIndexOf(".")) : "") { const one = share.get(at); if (one) return one[1] * 2 > one[0]; } return false; };
const added = Object.keys(now).filter((key) => !(key in old) && !(key in czech)), fresh = added.filter(ours), aside = new Map();
for (const key of added) if (!ours(key)) aside.set(key.split(".")[0], (aside.get(key.split(".")[0]) ?? 0) + 1);
const changed = Object.keys(czech).filter((key) => key in old && key in now && old[key] !== now[key]), gone = Object.keys(czech).filter((key) => !key.startsWith("lazurio:") && !(key in now));
for (const key of fresh) console.log(`NEW      ${key}\t${now[key]}`);
// A new area belongs to nobody yet: whoever takes the release decides, as about a new address.
if (aside.size) console.log(`ASIDE    ${[...aside].map(([name, count]) => `${name} ${count}`).join(", ")}`);
for (const key of changed) console.log(`CHANGED  ${key}\t${now[key]}\t(now: ${czech[key]})`);
if (drop === "--drop") for (const [file, pack] of packs) writeFileSync(file, `${JSON.stringify(Object.fromEntries(Object.entries(pack).filter(([key]) => !gone.includes(key))), null, 2)}\n`);
console.log(`czech: ${fresh.length} texts to add, ${changed.length} to look at, ${gone.length} gone${drop === "--drop" ? " and taken out" : ""}`);
