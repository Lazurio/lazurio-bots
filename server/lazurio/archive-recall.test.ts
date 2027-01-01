// A bot's own search through upstream's route, with the archive behind it: what it adds, and to whom it says nothing.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { afterEach, expect, test } from "vitest";
import { createInternalSessionHistoryRoutes } from "../routes/internal-session-history.ts";
import type { ArchivedTask } from "./archive.ts";
import { archiveReadBy, lazurioRecall } from "./archive-recall.ts";

const folders: string[] = [];
afterEach(() => { for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true }); });

function world({ room = false, live = 0 } = {}) {
  const root = mkdtempSync(join(tmpdir(), "lazurio-recall-")); folders.push(root);
  const row = (id: string, text: string, more: object = {}, kind = "text") => ({ thread_id: "old", id, at: 5, role: "bot", kind, text, json: JSON.stringify({ id, text, ...more }) });
  const path = join(root, "old.json.gz"), long = "x".repeat(9_000);
  writeFileSync(path, gzipSync(JSON.stringify({ version: 1, archivedAt: 9, threadId: "old", bot: { id: "ada", name: "Ada" }, task: { title: "Review acme/app#7" }, origin: {}, files: [], digest: "d",
    tables: { messages: [row("m1", "Please look"), row("m2", "the tool ran", {}, "activity"), row("m3", `${"Before. ".repeat(40)}Žluťoučký kůň broke the parser. ${"After. ".repeat(40)}`, { from: { name: "Bob" } }), row("m4", long)] } })));
  const asked: Array<[string, object]> = [], hit: ArchivedTask = { threadId: "old", botId: "ada", botName: "Ada", title: "Review acme/app#7", archivedAt: 9, createdAt: 1, path };
  archiveReadBy({ search: (query, options) => { asked.push([query, options]); return options.botId === "ada" ? [hit].slice(0, options.limit) : []; }, pathOf: (threadId) => threadId === "old" ? path : undefined });
  const route = lazurioRecall(createInternalSessionHistoryRoutes)({
    fromThreadId: "now", bot: (id) => ["ada", "bob"].includes(id) ? { id, name: id, color: "blue" } as never : null, connectorThread: () => true, groupByThread: () => room, taskByThread: () => ({ title: "Live", createdAt: 1 }), activePath: () => [],
    recallThreads: () => ({ roomByThread: new Map(), ownThreads: ["now"] }), memoryIds: () => [], teamMemory: { scopedRecall: () => ({ memoryHits: [], teamHits: [] }), search: () => [] } as never, threadLanguage: () => "en" as never, appendRecallActivity: () => {},
    recallMessagesImpl: () => Array.from({ length: live }, (_, n) => ({ threadId: "now", messageId: `l${n}`, at: 1, role: "bot", snippet: "live" })), recentMessagesImpl: () => [], readMessageTextImpl: () => null, searchMemoryFilesImpl: () => [],
  });
  const ask = async (address: string) => { let said: { status: number; body: any } | undefined; const url = new URL(`http://x/api/internal/${address}`); await route({ url, path: url.pathname, method: "GET", res: {}, json: (_res: unknown, status: number, body: unknown) => { said = { status, body }; } } as never); return said!; };
  return { ask, asked };
}

test("archived work stands behind what is live, with its best message, and is read by that hit's ids", async () => {
  const { ask, asked } = world({ live: 2 }), { status, body } = await ask("session-search?fromBotId=ada&q=zlutoucky+parser");
  expect([status, body.hits.map((hit: { threadId: string }) => hit.threadId)]).toEqual([200, ["now", "now", "old"]]);
  expect(asked).toEqual([["zlutoucky parser", { botId: "ada", limit: 10 }]]);
  expect(body.hits[2]).toMatchObject({ messageId: "m3", from: "Bob", task: "Review acme/app#7 (archived)", current: false, snippet: expect.stringMatching(/^….*Žluťoučký kůň broke the parser.*…$/s) });
  expect((await ask("session-read?fromBotId=ada&threadId=old&messageId=m3")).body).toMatchObject({ role: "bot", from: "Bob", text: expect.stringContaining("kůň"), task: "Review acme/app#7 (archived)" });
  expect((await ask("session-read?fromBotId=ada&threadId=old&messageId=m4")).body.text).toHaveLength(8_001);
});

test("nothing is added for another bot, an unknown one, in a room, past the limit, for a span of time or for another scope", async () => {
  for (const [address, options] of [["fromBotId=bob&q=parser", {}], ["fromBotId=ada&q=parser", { room: true }], ["fromBotId=ada&q=parser&limit=2", { live: 2 }], ["fromBotId=ada&q=parser&since=2d", {}], ["fromBotId=ada&since=2d", {}]] as const) {
    const { body } = await world(options).ask(`session-search?${address}`);
    expect([address, body.hits.some((hit: { threadId: string }) => hit.threadId === "old")]).toEqual([address, false]);
  }
  expect((await world().ask("session-search?fromBotId=ada&q=parser&scope=memory")).body).not.toHaveProperty("hits");
  expect((await world().ask("session-search?fromBotId=eve&q=parser")).status).toBe(403);
  // Read: another bot's, an activity, and an unknown id read the same.
  const { ask } = world();
  for (const address of ["fromBotId=bob&threadId=old&messageId=m3", "fromBotId=ada&threadId=old&messageId=m2", "fromBotId=ada&threadId=old&messageId=none", "fromBotId=ada&threadId=other&messageId=m3"]) expect(await ask(`session-read?${address}`), address).toEqual({ status: 404, body: { error: "no such message in your conversations" } });
  expect((await ask("session-read?fromBotId=eve&threadId=old&messageId=m3")).status).toBe(403);
  expect((await world({ room: true }).ask("session-read?fromBotId=ada&threadId=old&messageId=m3")).status).toBe(404);
});
