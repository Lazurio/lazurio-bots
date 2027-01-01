// What a bot hears when it hands a step to the person, and what its card carries. Through the running server, with a real strip:
// browser-access.e2e.test.ts.
import { afterEach, expect, test } from "vitest";
import { createHandoffRequests, type HandoffRequestDeps } from "../host/handoff-requests.ts";
import type { BotRecord, Message } from "../store.ts";
import { environmentBrowser } from "./environment-browser.ts";
import { lazurioHandoffs } from "./handoffs.ts";

const TAB = "A".repeat(32), ada = { id: "ada", name: "Ada" } as BotRecord, step = { instruction: "Sign in on the open page.", kind: "sign_in" };
afterEach(() => { environmentBrowser.running = null; });

function start(browser: { declared: boolean; tab: string | null } | null, group = false) {
  const cards: Message[] = [], synced: number[] = [];
  environmentBrowser.running = browser && { declared: async () => browser.declared, sync: async () => { synced.push(1); }, boundTab: () => synced.length ? browser.tab : null };
  const never = () => { throw new Error("upstream's own browser, computer and logins are not asked"); };
  const requests = lazurioHandoffs(createHandoffRequests, {
    store: { appendMessage: (_thread: string, message: object) => { const card = { id: `m${cards.length}`, ...message } as Message; cards.push(card); return card; }, activePath: () => cards, activePathBackTo: () => cards, patchMessage: () => null },
    owner: () => group ? { group: {} } : {}, place: never, computer: never, browserOn: never, pageNow: never, savedLoginFor: never,
    cardText: () => "", supersede: () => {}, requestHelp: () => {}, expire: () => {}, signInCards: () => new Map(), botOf: () => "ada", setTimer: () => ({ cancel: () => {} }),
  } as unknown as HandoffRequestDeps);
  return { ask: (ask: object) => requests.request(ada, "thread", ask), cards };
}

test.each([false, true])("the card names the tab the bot has open now, in a room too (%s)", async (group) => {
  const { ask, cards } = start({ declared: true, tab: TAB }, group);
  expect(await ask(step)).toMatchObject({ place: "browser" });
  expect(await ask({ ...step, site: "shop.example" })).toMatchObject({ site: "shop.example" });
  expect(cards.map((card) => card.signIn)).toEqual([expect.objectContaining({ tab: TAB, url: "" }), expect.objectContaining({ tab: TAB, site: "shop.example" })]);
});

test("a page with a Lazurio account is the person's own browser's, even where the Environment has none", async () => {
  for (const browser of [null, { declared: false, tab: null }, { declared: true, tab: TAB }]) {
    const { ask, cards } = start(browser);
    expect(await ask({ ...step, site: "dashboard.lazurio.io" })).toMatchObject({ site: "dashboard.lazurio.io" });
    expect(cards[0]!.signIn).not.toHaveProperty("tab");
  }
});

test("without a browser, a tab, a sentence or the browser as the place, the bot is told what to do and nobody is asked", async () => {
  for (const [browser, asked, said] of [
    [null, step, /no browser now/], [{ declared: false, tab: TAB }, step, /no browser now/],
    [{ declared: true, tab: null }, step, /lazurio browser window --session bot-ada/],
    [{ declared: true, tab: TAB }, { site: "shop.example" }, /instruction/], [{ declared: true, tab: TAB }, { ...step, target: "computer" }, /only in the Environment's browser/],
  ] as const) {
    const { ask, cards } = start(browser);
    expect(await ask(asked)).toMatchObject({ error: expect.stringMatching(said) });
    expect(cards).toEqual([]);
  }
});
