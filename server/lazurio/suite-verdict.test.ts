// What lazurio/upstream/suite.sh makes of upstream's failed tests (suite-verdict.mjs), on made-up reports: nothing that failed goes unsaid,
// and what failed is asked again alone.
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, expect, test } from "vitest";

const folders: string[] = [];
afterEach(() => { for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true }); });
type Report = Record<string, Record<string, "passed" | "failed" | "skipped"> | "broken">;
function verdict(first: Report, ...again: Report[]) {
  const folder = mkdtempSync(join(tmpdir(), "suite-verdict-")); folders.push(folder);
  const write = (report: Report, at: number) => {
    const path = join(folder, `${at}.json`);
    writeFileSync(path, JSON.stringify({ testResults: Object.entries(report).map(([name, tests]) => ({ name: resolve(name), message: "it broke", status: tests === "broken" || Object.values(tests).includes("failed") ? "failed" : "passed", assertionResults: tests === "broken" ? [] : Object.entries(tests).map(([fullName, status]) => ({ fullName, status })) })) }));
    return path;
  };
  const files = join(folder, "failed"), ran = spawnSync(process.execPath, ["lazurio/upstream/suite-verdict.mjs", write(first, 0), ...(again.length ? ["--again", ...again.map((report, at) => write(report, at + 1))] : []), "--files", files], { encoding: "utf8" });
  return { code: ran.status, said: (ran.stdout + ran.stderr).split("\n").filter((line) => /^(FAILED|UNSTEADY)/.test(line)).map((line) => line.replace(/ \(failed, and.*/, "")).sort(), again: readFileSync(files, "utf8").split("\n").filter(Boolean) };
}

test("what fails counts until its file passes as a whole by itself", () => {
  const first: Report = { "server/a.test.ts": { one: "failed", two: "passed" }, "server/b.test.ts": "broken", "server/c.test.ts": { x: "passed" } };
  expect(verdict(first)).toEqual({ code: 1, said: ["FAILED  server/a.test.ts\tone", "FAILED  server/b.test.ts\t* (it broke)"], again: ["server/a.test.ts", "server/b.test.ts"] });
  const half: Report = { "server/a.test.ts": { one: "failed", two: "passed" }, "server/b.test.ts": { z: "passed" } };
  expect(verdict(first, half)).toEqual({ code: 1, said: ["FAILED  server/a.test.ts\tone", "UNSTEADY  server/b.test.ts\t* (it broke)"], again: ["server/a.test.ts"] });
  expect(verdict(first, half, { "server/a.test.ts": { one: "passed", two: "passed" } })).toMatchObject({ code: 0, said: ["UNSTEADY  server/a.test.ts\tone", "UNSTEADY  server/b.test.ts\t* (it broke)"], again: [] });
});

test("another test that fails when the file runs again counts, and one that did not run is no pass", () => {
  const first: Report = { "server/a.test.ts": { one: "failed", two: "passed" } }, other: Report = { "server/a.test.ts": { one: "passed", two: "failed" } };
  expect(verdict(first, other)).toEqual({ code: 1, said: ["FAILED  server/a.test.ts\tone", "FAILED  server/a.test.ts\ttwo"], again: ["server/a.test.ts"] });
  expect(verdict(first, other, { "server/a.test.ts": { one: "passed", two: "passed" } })).toMatchObject({ code: 0, said: ["UNSTEADY  server/a.test.ts\tone", "UNSTEADY  server/a.test.ts\ttwo"] });
  for (const unproven of [{ "server/a.test.ts": { one: "skipped", two: "passed" } }, { "server/a.test.ts": "broken" }, { "server/other.test.ts": { one: "passed" } }] as Report[]) expect(verdict(first, unproven).code).toBe(1);
});

/** Stands in for `npx vitest run …`: writes down what it was asked to run and fails as `plan` says, by the files and the turn. */
const RUNNER = `#!/usr/bin/env node
const { appendFileSync, readFileSync, writeFileSync } = require("node:fs"), { resolve } = require("node:path");
const args = process.argv.slice(2), files = args.slice(2, args.indexOf("--exclude")), out = args.find((arg) => arg.startsWith("--outputFile.json=")).slice(18);
appendFileSync("asked.txt", files.join(" ") + "\\n");
const asked = readFileSync("asked.txt", "utf8").trim().split("\\n"), plan = JSON.parse(readFileSync("plan.json", "utf8"));
writeFileSync(out, JSON.stringify({ testResults: files.map((name) => {
  const fails = files.length > 1 || asked.filter((line) => line === name).length <= plan[name];
  return { name: resolve(name), status: fails ? "failed" : "passed", message: "", assertionResults: [{ fullName: "works", status: fails ? "failed" : "passed" }] };
}) }));
`;
test.skipIf(process.platform === "win32")("each failed file runs again in a run of its own, and only as long as it fails", () => {
  const folder = mkdtempSync(join(tmpdir(), "suite-again-")); folders.push(folder);
  for (const file of ["lazurio/upstream/suite.sh", "lazurio/upstream/suite-verdict.mjs", "lazurio/upstream/known-failures.txt", "shared/lazurio/on.ts"]) cpSync(file, join(folder, file));
  const git = (...args: string[]) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", ...args], { cwd: folder, encoding: "utf8" });
  git("init", "-q"); git("add", "."); git("commit", "-qm", "x");
  mkdirSync(join(folder, "bin")); writeFileSync(join(folder, "bin/npx"), RUNNER, { mode: 0o755 });
  const go = (plan: Record<string, number>) => {
    rmSync(join(folder, "asked.txt"), { force: true }); writeFileSync(join(folder, "plan.json"), JSON.stringify(plan));
    const ran = spawnSync("bash", ["lazurio/upstream/suite.sh", ...Object.keys(plan)], { cwd: folder, encoding: "utf8", env: { ...process.env, PATH: `${join(folder, "bin")}:${process.env.PATH}` } });
    return { code: ran.status, asked: readFileSync(join(folder, "asked.txt"), "utf8").trim().split("\n") };
  };
  // Together they fail; alone the first passes at once and the other at its second turn.
  expect(go({ "a.test.ts": 0, "b.test.ts": 1 })).toEqual({ code: 0, asked: ["a.test.ts b.test.ts", "a.test.ts", "b.test.ts", "b.test.ts"] });
  expect(go({ "a.test.ts": 0, "b.test.ts": 9 })).toEqual({ code: 1, asked: ["a.test.ts b.test.ts", "a.test.ts", "b.test.ts", "b.test.ts", "b.test.ts"] });
});
