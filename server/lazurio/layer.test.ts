import { expect, test } from "vitest";
import type { BotRecord, TaskRecord } from "../store.ts";
import { loadHelperWords } from "../helper-words.ts";
import { lazurioWelcome } from "./layer.ts";
import { createInternalThreadRoutes } from "../routes/internal-threads.ts";

const now = Date.now(), old = now - 3 * 86_400_000;
const main = { id: "main", name: "Coordinator", chiefOfStaff: true, defaultBot: {} } as unknown as BotRecord;
const ben = { id: "ben", name: "Ben", section: "Web" } as BotRecord, iva = { id: "iva", name: "Iva", section: "Stock" } as BotRecord;
const task = (threadId: string, more: object = {}) => ({ threadId, title: threadId, createdAt: old, updatedAt: now - 1000, ...more }) as TaskRecord;
const byIva = { openedBy: { botId: "iva", name: "Iva", at: old } };
const tasks: Record<string, TaskRecord[]> = {
  main: [task("own", { updatedAt: now })],
  ben: [
    task("from a person"),
    task("from a bot", byIva),
    task("from the main bot", { openedBy: { botId: "main", name: "Coordinator", at: old } }),
    task("a routine's run", { routineRunId: "run-1" }),
    task("a routine's run from a bot", { routineRunId: "run-2", ...byIva }),
    task("waits since long ago", { updatedAt: old, activity: "waiting-on-you" }),
    task("idle since long ago", { updatedAt: old }),
    task("archived", { archivedAt: now }),
    task("closed", { closedBy: { botId: "ben", name: "Ben", at: now } }),
    task("not to be shown"),
  ],
  iva: [task("another bot's own")],
};

async function list(from: BotRecord) {
  const bots = [main, ben, iva];
  const route = createInternalThreadRoutes({
    store: { bot: (id: string) => bots.find((bot) => bot.id === id), bots, tasks: (id: string) => tasks[id] ?? [] } as never,
    coordinator: { requestedFrom: () => [], awaitingAnswer: () => false, activeDirect: () => false, releaseParkedIn: () => {},
      threadActivity: () => ({ awaitingAnswer: new Set(), activeDirect: new Set(), queued: new Map() }) } as never,
    roomFeedsBot: () => true, from, fromThreadId: "own", ownsThread: () => true, shown: (threadId) => threadId !== "not to be shown", mainThreadTasks: () => [],
    threadBusy: () => false, queuedThreadPosition: () => null, queuedReason: () => "", readBody: async () => ({}),
  });
  let threads: Array<{ threadId: string; openedAt: number; openedBy?: string }> = [];
  await route({ res: {}, url: new URL("http://x/api/internal/threads"), path: "/api/internal/threads", method: "GET", json: (_res: unknown, _status: number, value: { threads: typeof threads }) => { threads = value.threads; } } as never);
  return threads;
}

test("the main bot sees once whatever waits for a person or moved in the last day, whoever started it", async () => {
  const seen = await list(main), names = seen.map((thread) => thread.threadId);
  expect([...names].sort()).toEqual(["a routine's run", "a routine's run from a bot", "another bot's own", "from a bot", "from a person", "from the main bot", "own", "waits since long ago"]);
  expect(names[0]).toBe("waits since long ago");
  expect(seen[0]?.openedAt).toBe(old);
  expect(seen.every((thread) => thread.openedAt <= now)).toBe(true);
  expect(seen.find((thread) => thread.threadId === "from a bot")?.openedBy).toBe("Iva");
  expect(seen.find((thread) => thread.threadId === "from the main bot")).not.toHaveProperty("openedBy");
});

test("another bot sees no more than upstream shows it", async () => {
  expect((await list(iva)).map((thread) => thread.threadId).sort()).toEqual(["another bot's own", "from a bot", "a routine's run from a bot"].sort());
});

test("a bot is told of the browser there is, and never to open a person's Lazurio account in it", async () => {
  const { environmentPrompt } = await import("./prompt.ts"), { environmentBrowser } = await import("./environment-browser.ts");
  expect(environmentPrompt("ada")).toMatch(/lazurio browser window --session bot-ada/);
  expect(environmentPrompt("ada")).toMatch(/Lazurio account .* never opens in that browser/);
  environmentBrowser.declared = false;
  try {
    expect(environmentPrompt("ada")).toMatch(/has no browser now/);
    expect(environmentPrompt("ada")).not.toMatch(/agent-browser|browser window/);
  } finally { environmentBrowser.declared = null; }
});

test("the main bot says our words unless an operator gave a file", () => {
  expect(JSON.parse(lazurioWelcome({}) ?? "{}")).toMatchObject({ en: { intro: [expect.stringContaining("Coordinator"), expect.anything(), expect.anything()] }, cs: {} });
  expect(lazurioWelcome({ OMB_WELCOME_FILE: "/etc/words.json" })).toBeUndefined();
  expect(loadHelperWords({}).words).toMatchObject({ cs: { intro: [expect.stringContaining("Koordinátor"), expect.anything(), expect.anything()] } });
});
