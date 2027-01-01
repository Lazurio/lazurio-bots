// Reads vitest's JSON reports and tells the failures nobody has explained from the ones in known-failures.txt.
// Usage: suite-verdict.mjs <reports…> [--again <reports…>] [--files <file>]
// `--again` are runs of the failed files by themselves, for upstream has tests that read what an earlier one left. A file is unsteady,
// told and not counted, once it ran again with nothing failing and all that had failed passing. `--files` gets the files that count.
import { readFileSync, writeFileSync } from "node:fs";
import { relative } from "node:path";

const known = new Map(readFileSync(new URL("known-failures.txt", import.meta.url), "utf8").split("\n").filter((line) => line && !line.startsWith("#"))
  .map((line) => { const [file, test, why] = line.split("\t"); if (!why) throw new Error(`no reason given: ${line}`); return [`${file}\t${test}`, why]; }));
const words = process.argv.slice(2), after = (flag) => { const at = words.indexOf(flag); return at < 0 ? [] : words.slice(at + 1, words.findIndex((word, place) => place > at && word.startsWith("--")) >>> 0); };
const first = words.slice(0, words.findIndex((word) => word.startsWith("--")) >>> 0), read = (reports) => reports.flatMap((report) => JSON.parse(readFileSync(report, "utf8")).testResults ?? []);
const testResults = read(first), again = read(after("--again")), nameOf = (file) => relative(process.cwd(), file.name);
if (!testResults.length) { console.error("suite: no test ran"); process.exit(1); }
const namesOf = (file, status) => file.assertionResults.filter((test) => test.status === status).map((test) => test.fullName);
/** What failed in this run of a file without an explanation; "*" when the file did without one of its tests. */
const failuresOf = (file) => {
  const name = nameOf(file), explained = (test) => known.has(`${name}\t${test}`) || known.has(`${name}\t*`), failed = namesOf(file, "failed");
  return file.status === "failed" && !failed.length && !explained("*") ? ["*"] : failed.filter((test) => !explained(test));
};
const all = new Map();
for (const file of [...testResults, ...again]) for (const test of failuresOf(file)) { const name = nameOf(file); all.set(name, (all.get(name) ?? new Map()).set(test, test === "*" ? `* (${(file.message ?? "").split("\n")[0].slice(0, 160)})` : test)); }
const clean = (name, tests) => again.some((file) => { const passed = namesOf(file, "passed"); return nameOf(file) === name && passed.length > 0 && !failuresOf(file).length && tests.every((test) => test === "*" || passed.includes(test)); });
let counts = 0, unsteady = 0; const stays = [];
for (const file of testResults) for (const test of namesOf(file, "passed")) if (known.has(`${nameOf(file)}\t${test}`)) console.log(`PASSES AGAIN  ${nameOf(file)}\t${test}`);
for (const [name, tests] of all) {
  if (clean(name, [...tests.keys()])) { unsteady += tests.size; for (const told of tests.values()) console.log(`UNSTEADY  ${name}\t${told} (failed, and its file passed when it ran again by itself)`); }
  else { counts += tests.size; stays.push(name); for (const told of tests.values()) console.error(`FAILED  ${name}\t${told}`); }
}
console.log(`${testResults.length} files, ${testResults.reduce((sum, file) => sum + namesOf(file, "passed").length, 0)} tests passed, ${counts} failures nobody has explained${unsteady ? `, ${unsteady} unsteady` : ""}`);
for (const file of after("--files")) writeFileSync(file, stays.join("\n"));
process.exit(counts ? 1 : 0);
