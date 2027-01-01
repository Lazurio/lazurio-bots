// The archive's addresses on an empty server; what they give of real work: archive.e2e.test.ts.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { PASS } from "../routes/table.ts";
import { lazurioArchive, liveLimit } from "./archive-host.ts";
import { ARCHIVE_LIMIT } from "./archive.ts";

test("the limit is the default unless the environment gives a whole number", () => {
  expect(["", "0", "4000", "-1", "1e3", "12 "].map((value) => liveLimit({ LAZURIO_BOTS_LIVE_LIMIT: value }))).toEqual([ARCHIVE_LIMIT, 0, 4_000, ARCHIVE_LIMIT, ARCHIVE_LIMIT, ARCHIVE_LIMIT]);
  expect(liveLimit({})).toBe(ARCHIVE_LIMIT);
});

test("an admin sees how it stands and gets no conversation that is not there, and a backup holds it off", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "lazurio-archive-"));
  let claims = 0, busy = false;
  const routes = lazurioArchive({ dataDir, store: { bots: [], patchTask: () => null, setTaskClosedBy: () => null }, coordinator: { job: () => ({ rows: [] }) }, waits: () => [], claim: () => { if (busy) throw new Error("a backup runs"); claims++; return () => { claims--; }; } });
  const ask = async (method: string, address: string) => { let said: unknown = null; const url = new URL(`http://x${address}`), result = await routes({ method, path: url.pathname, url, res: { setHeader: () => {} }, json: (_res: unknown, status: number, body: unknown) => { said = { status, body: JSON.parse(JSON.stringify(body)) }; } } as never); return result === PASS ? PASS : said; };
  try {
    expect(await ask("GET", "/api/bots")).toBe(PASS);
    expect(await ask("GET", "/api/lazurio/archive")).toEqual({ status: 200, body: { limit: ARCHIVE_LIMIT, live: 0, archived: 0 } });
    busy = true;
    expect(await ask("POST", "/api/lazurio/archive/pass")).not.toHaveProperty("body.lastPassAt");
    busy = false;
    expect(await ask("POST", "/api/lazurio/archive/pass")).toMatchObject({ body: { lastPassAt: expect.any(Number) } });
    expect(claims).toBe(0);
    expect(await ask("GET", "/api/lazurio/archive/search?q=anything")).toEqual({ status: 200, body: { found: [] } });
    for (const address of ["/api/lazurio/archive/nobody", "/api/lazurio/archive/..%2Fconfig", "/api/lazurio/archive/a/b"]) expect(await ask("GET", address), address).toMatchObject({ status: 404 });
  } finally { rmSync(dataDir, { recursive: true, force: true }); }
});
