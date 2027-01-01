// Reads vitest's JSON reports and tells the failures nobody has explained from the ones in known-failures.txt.
// Usage: suite-verdict.mjs <reports…> [--again <reports…>] [--files <file>]
// A failure that did not come back when its file ran again by itself (`--again`) is told and does not count: upstream has tests that read
// what an earlier one left. `--files` gets the files that still count.
import { readFileSync, writeFileSync } from "node:fs";
import { relative } from "node:path";

const known = new Map(readFileSync(new URL("known-failures.txt", import.meta.url), "utf8").split("\n").filter((line) => line && !line.startsWith("#"))
  .map((line) => { const [file, test, why] = line.split("\t"); if (!why) throw new Error(`no reason given: ${line}`); return [`${file}\t${test}`, why]; }));
const words = process.argv.slice(2), after = (flag) => { const at = words.indexOf(flag); return at < 0 ? [] : words.slice(at + 1, words.findIndex((word, place) => place > at && word.startsWith("--")) >>> 0); };
const first = words.slice(0, words.findIndex((word) => word.startsWith("--")) >>> 0), read = (reports) => reports.flatMap((report) => JSON.parse(readFileSync(report, "utf8")).testResults ?? []);
const testResults = read(first), nameOf = (file) => relative(process.cwd(), file.name), steady = new Set();
for (const file of read(after("--again"))) { if (file.status === "passed") steady.add(nameOf(file)); for (const test of file.assertionResults) if (test.status === "passed") steady.add(`${nameOf(file)}\t${test.fullName}`); }
if (!testResults.length) { console.error("suite: no test ran"); process.exit(1); }
let passed = 0; const unexplained = [], back = [];
for (const file of testResults) {
  const name = nameOf(file);
  const explained = (test) => known.has(`${name}\t${test}`) || known.has(`${name}\t*`);
  const failed = file.assertionResults.filter((test) => test.status === "failed");
  passed += file.assertionResults.filter((test) => test.status === "passed").length;
  for (const test of failed) if (!explained(test.fullName)) unexplained.push(`${name}\t${test.fullName}`);
  if (file.status === "failed" && !failed.length && !explained("*")) unexplained.push(`${name}\t* (${(file.message ?? "").split("\n")[0].slice(0, 160)})`);
  for (const test of file.assertionResults) if (test.status === "passed" && known.has(`${name}\t${test.fullName}`)) back.push(`${name}\t${test.fullName}`);
}
const unsteady = unexplained.filter((line) => steady.has(line) || (line.includes("\t* (") && steady.has(line.split("\t")[0]))), counts = unexplained.filter((line) => !unsteady.includes(line));
for (const line of back) console.log(`PASSES AGAIN  ${line}`);
for (const line of unsteady) console.log(`UNSTEADY  ${line} (failed, and passed when its file ran again by itself)`);
for (const line of counts) console.error(`FAILED  ${line}`);
console.log(`${testResults.length} files, ${passed} tests passed, ${counts.length} failures nobody has explained${unsteady.length ? `, ${unsteady.length} unsteady` : ""}`);
for (const file of after("--files")) writeFileSync(file, [...new Set(counts.map((line) => line.split("\t")[0]))].join("\n"));
process.exit(counts.length ? 1 : 0);
