// Our copy of the Environment browser's contract, run by the server's toolchain: the files are the release's, and every vector holds.
// The page's toolchain runs the pure part once more in a real browser (lazurio/check-contract.mjs).
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as node from "../../lazurio/browser-contract/node.js";
import * as pure from "../../lazurio/browser-contract/pure.js";
import { runNode } from "../../lazurio/contract/node-case.ts";
import { differs, incomplete, runPure, runPurePart, type Call, type Exports, type VectorFile } from "../../lazurio/contract/vectors.ts";

const COPY = join(import.meta.dirname, "..", "..", "lazurio", "browser-contract"), V1 = join(COPY, "vectors", "v1");
const files = Object.fromEntries(readdirSync(V1).sort().map((name) => [name, JSON.parse(readFileSync(join(V1, name), "utf8")) as VectorFile]));
const exported: Exports = { ...pure, ...node };

it("is the release's, file by file, and its vectors name every export", () => {
  const { files: digests } = JSON.parse(readFileSync(join(COPY, "provenance.json"), "utf8")) as { files: Record<string, string> };
  for (const [name, digest] of Object.entries(digests)) expect(createHash("sha256").update(readFileSync(join(COPY, name))).digest("hex"), name).toBe(digest);
  expect(Object.keys(digests).filter((name) => name.startsWith("vectors/v1/")).map((name) => name.slice("vectors/v1/".length)).sort()).toEqual(Object.keys(files));
  expect(incomplete(files, exported)).toEqual([]);
});

it("has a pure part that a page can run alone, and a broken one is named", () => {
  const held = runPurePart(files, pure);
  expect(held.wrong).toEqual([]);
  expect(held.ran).toBeGreaterThan(400);
  expect(runPurePart(files, { ...pure, isStrip: () => true, extra: 1 }).wrong).toEqual(expect.arrayContaining([expect.stringMatching(/^isStrip: /), "extra has no case"]));
});

it("is compared by what a case names, and by nothing less", () => {
  expect(differs({ a: 1, more: 2 }, { a: 1 })).toBeNull();
  expect(differs({ a: 1 }, { a: 2 })).toBe("result.a is 1, not 2");
  expect(differs([1, 2], [1])).not.toBeNull();
  expect(differs({}, { a: { b: 1 } })).not.toBeNull();
  expect(differs(undefined, { $map: {} })).not.toBeNull();
  expect(differs(new Map([["a", [1]]]), { $map: { a: [1] } })).toBeNull();
  expect(differs(new Map([["a", 1], ["b", 1]]), { $map: { a: 1 } })).not.toBeNull();
  expect(differs('{"a":1}', { $json: { a: 1 } })).toBeNull();
  expect(differs("{", { $json: {} })).not.toBeNull();
});

// A mode-000 file is read by root anyway, and Windows has neither modes nor these sockets.
for (const [name, file] of Object.entries(files)) {
  describe.skipIf(process.platform === "win32" || process.getuid?.() === 0)(name, () => {
    for (const entry of file.cases) {
      it(`${entry.call}: ${entry.name}`, async () => {
        const target = exported[entry.call];
        expect(entry.call in node && typeof target === "function" ? await runNode(entry, target as Call) : runPure(entry, target)).toBeNull();
      }, 30_000);
    }
  });
}
