// @vitest-environment happy-dom
// The panel Browser as a person meets it: in a bot's chat and in a room, through a link, a tab the bot has just opened and the card of a
// step it hands over; and what it says while the server does not answer.
import { act, createElement, Fragment } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { initialState, StoreContext, type Bot, type Message } from "@/state/store";
import { SignInRequestCard } from "@/components/SignInRequestCard";
import { LazurioBrowser, useRoomBrowser } from "./Browser";
import { announceBotBrowserTab, askForBrowserPanel, forgetBrowserPanelBot } from "./browser-panel";

vi.mock("@/components/ComputerFilesPane", () => ({ ComputerFilesPane: () => null }));
vi.mock("@/components/bot-settings/RoutinesSection", () => ({ RoutinesSection: () => null }));

const VIEW = "https://browser.vm-01.example.lazurio.io", TAB_A = "A".repeat(32), TAB_B = "B".repeat(32);
const bots = ["ada", "bob"].map((id) => ({ id, name: id, threadId: `thread-${id}`, messages: [], tasks: [] }) as unknown as Bot);
const room = { id: "room", name: "Room", threadId: "thread-room", memberIds: ["ada", "bob"], messages: [] };
const held: Record<string, string[]> = { ada: [TAB_A], bob: [TAB_B] };
const strip = (id: string) => ({ available: true, strip: `bot-${id}`, viewOrigin: VIEW, current: held[id]![0], tabs: held[id]!.map((tabId) => ({ tabId, view: `${VIEW}/t/${tabId}`, agent: false, alsoHeldBy: [], alsoHeldElsewhere: false })) });

let root: ReturnType<typeof createRoot>, container: HTMLElement, open = false, selectedId = "ada";
let answer: (path: string) => Response | Promise<Response>;
const dispatched: Array<Record<string, unknown>> = [];
const dispatch = (action: Record<string, unknown>) => {
  dispatched.push(action);
  if (action.type === "toggleComputer") open = action.open === true;
  if (action.type === "select") selectedId = String(action.id);
  draw();
};
let beside: unknown = null, roomWide = false;
function App() {
  const group = selectedId === "room" ? room : null, bot = group ? null : bots.find((one) => one.id === selectedId)!;
  roomWide = useRoomBrowser(group?.memberIds, open);
  return createElement(Fragment, null, beside as never, createElement(LazurioBrowser, { bot, botIds: group ? group.memberIds : [bot!.id], open }));
}
const draw = () => {
  const value = { state: { ...initialState, bots, groups: [room], selectedId, activeView: "chat", computerOpen: open }, dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  root.render(createElement(StoreContext.Provider, { value: value as never }, createElement(App)));
};
const show = async (where: string, what: unknown = null) => { selectedId = where; beside = what; await act(async () => draw()); await settle(); };
const settle = () => act(async () => { await vi.dynamicImportSettled(); await new Promise((done) => setTimeout(done, 0)); });
const click = async (selector: string) => { const at = container.querySelector<HTMLElement>(selector); expect(at, selector).not.toBeNull(); await act(async () => at!.click()); await settle(); };
const shownTab = () => container.querySelector("[data-testid=bot-browser] [role=tab][aria-selected=true]")?.getAttribute("data-tab-id");

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  answer = (path) => Response.json(strip(/bots\/(\w+)\//.exec(path)![1]!));
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => answer(String(input instanceof Request ? input.url : input)));
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  open = false;
  dispatched.length = 0;
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); forgetBrowserPanelBot(); vi.unstubAllGlobals(); });

it("opens in a room on the member whose tab a link names, and closes again", async () => {
  await show("room", createElement("a", { href: `${VIEW}/t/${TAB_B}` }, "the page"));
  expect(container.querySelector("[data-lazurio-browser-panel]")).toBeNull();
  await click("a");
  expect(shownTab()).toBe(TAB_B);
  expect([selectedId, roomWide]).toEqual(["room", true]);
  await click("button[aria-label=Close]");
  expect(container.querySelector("[data-lazurio-browser-panel]")).toBeNull();
  expect(roomWide).toBe(false);
});

it("opens in a room by itself on a tab a member has just opened", async () => {
  await show("room");
  await act(async () => announceBotBrowserTab("ada", TAB_A));
  await settle();
  expect(shownTab()).toBe(TAB_A);
});

it("is nobody's in a room until somebody asks for it, nor a bot's who is no member", async () => {
  open = true;
  await show("room");
  expect(container.querySelector("[data-lazurio-browser-panel]")).toBeNull();
  await act(async () => askForBrowserPanel("stranger"));
  await settle();
  expect(container.querySelector("[data-lazurio-browser-panel]")).toBeNull();
});

const card = (signIn: Record<string, unknown>, threadId = "thread-ada", botId = "ada") => createElement(SignInRequestCard, { botId, botName: botId, threadId,
  message: { id: "m1", kind: "signin", signIn: { url: "", site: "", place: "browser", instruction: "Sign in on the open page.", need: "sign_in", ...signIn } } as unknown as Message });

it("opens from the card of a handed step on the tab the card names", async () => {
  await show("ada", card({ tab: TAB_A }));
  expect(container.textContent).toContain("Sign in on the open page.");
  await click("[data-lazurio-show-tab]");
  expect(shownTab()).toBe(TAB_A);
  expect(container.textContent).not.toMatch(/save|take over/i);
});

it("stays in the room when a member's card opens it, and goes to the room from elsewhere", async () => {
  await show("room", card({ tab: TAB_B }, "thread-room", "bob"));
  await click("[data-lazurio-show-tab]");
  expect([selectedId, shownTab()]).toEqual(["room", TAB_B]);
  expect(dispatched.some((action) => action.type === "select")).toBe(false);
  open = false;
  await show("ada", card({ tab: TAB_B }, "thread-room", "bob"));
  await click("[data-lazurio-show-tab]");
  expect([selectedId, shownTab()]).toEqual(["room", TAB_B]);
});

it("is not where a person signs in with a Lazurio account: that card leads to their own browser", async () => {
  await show("ada", card({ url: "https://dashboard.lazurio.io/", site: "dashboard.lazurio.io" }));
  expect(container.querySelector("[data-lazurio-show-tab]")).toBeNull();
  const link = container.querySelector<HTMLAnchorElement>("a[data-lazurio-own-browser]")!;
  expect([link.href, link.target]).toEqual(["https://dashboard.lazurio.io/", "_blank"]);
});

it.each([["an error", () => Response.json({ error: "broken" }, { status: 500 })], ["no network", () => Promise.reject(new TypeError("Failed to fetch"))], ["no strip", () => Response.json({})]])(
  "says so when the first reading fails with %s, and recovers when asked again", async (_what, broken) => {
    // A bot whose strip was never read: the module keeps the last one of each.
    const fresh = { ...bots[0]!, id: `fresh${Math.random().toString(36).slice(2)}` } as Bot;
    bots.push(fresh); held[fresh.id] = [TAB_A];
    answer = broken;
    open = true;
    await show(fresh.id);
    await vi.waitFor(async () => { await settle(); expect(container.querySelector("[data-testid=browser-failed]")).not.toBeNull(); }, { timeout: 15_000, interval: 50 });
    expect(container.textContent).not.toContain("Loading");
    answer = () => Response.json(strip(fresh.id));
    await click("[data-testid=browser-failed] button");
    await vi.waitFor(async () => { await settle(); expect(shownTab()).toBe(TAB_A); }, { timeout: 15_000, interval: 50 });
    // A later failure leaves the tabs in view.
    expect(container.querySelector("[data-testid=browser-failed]")).toBeNull();
  }, 40_000);
