// What lazurio/upstream/suite.sh makes of upstream's failed tests (suite-verdict.mjs), on made-up reports: nothing that failed goes unsaid.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
