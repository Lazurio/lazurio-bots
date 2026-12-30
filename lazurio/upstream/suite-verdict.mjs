// Reads vitest's JSON reports and tells the failures nobody has explained from the ones in known-failures.txt.
import { readFileSync } from "node:fs";
import { relative } from "node:path";

const known = new Map(readFileSync(new URL("known-failures.txt", import.meta.url), "utf8").split("\n").filter((line) => line && !line.startsWith("#"))
  .map((line) => { const [file, test, why] = line.split("\t"); if (!why) throw new Error(`no reason given: ${line}`); return [`${file}\t${test}`, why]; }));
const testResults = process.argv.slice(2).flatMap((report) => JSON.parse(readFileSync(report, "utf8")).testResults ?? []);
if (!testResults.length) { console.error("suite: no test ran"); process.exit(1); }
let passed = 0; const unexplained = [], back = [];
for (const file of testResults) {
  const name = relative(process.cwd(), file.name);
  const explained = (test) => known.has(`${name}\t${test}`) || known.has(`${name}\t*`);
  const failed = file.assertionResults.filter((test) => test.status === "failed");
  passed += file.assertionResults.filter((test) => test.status === "passed").length;
  for (const test of failed) if (!explained(test.fullName)) unexplained.push(`${name}\t${test.fullName}`);
  if (file.status === "failed" && !failed.length && !explained("*")) unexplained.push(`${name}\t* (${(file.message ?? "").split("\n")[0].slice(0, 160)})`);
  for (const test of file.assertionResults) if (test.status === "passed" && known.has(`${name}\t${test.fullName}`)) back.push(`${name}\t${test.fullName}`);
}
for (const line of back) console.log(`PASSES AGAIN  ${line}`);
for (const line of unexplained) console.error(`FAILED  ${line}`);
console.log(`${testResults.length} files, ${passed} tests passed, ${unexplained.length} failures nobody has explained`);
process.exit(unexplained.length ? 1 : 0);
