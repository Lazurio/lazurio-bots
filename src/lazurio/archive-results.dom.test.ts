// @vitest-environment happy-dom
// What a person's search shows of the archive, and the conversation they open there.
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { initialState, StoreContext, type Bot } from "@/state/store";
import { ArchiveResults, archiveWords } from "./ArchiveResults";

const hit = { threadId: "t1", botId: "ada", botName: "Ada", title: "Review of the sign-in", createdAt: Date.UTC(2026, 11, 20), archivedAt: 1, snippet: "…the tests passed…" };
const conversation = { files: 2, messages: [{ id: "a", at: 1, role: "user", text: "Review it." }, { id: "b", at: 2, role: "bot", text: "I could not run them.", otherVersion: true }, { id: "c", at: 3, role: "bot", text: "The **tests passed**." }] };
let root: ReturnType<typeof createRoot>, container: HTMLElement, asked: string[], answer: (path: string) => Response;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const settle = () => act(async () => { await new Promise((done) => setTimeout(done, 320)); });
const search = async (query: string) => {
  const value = { state: { ...initialState, bots: [{ id: "ada", name: "Ada", threadId: "x", messages: [], tasks: [] } as unknown as Bot] }, dispatch: () => {}, flushBotPatches: async () => null, refreshInstances: async () => {} };
  await act(async () => { root.render(createElement(StoreContext.Provider, { value: value as never }, createElement(ArchiveResults, { query }))); });
  await settle();
};
const button = (words: string) => [...document.querySelectorAll("button")].find((one) => (one.getAttribute("aria-label") ?? one.textContent ?? "").includes(words))!;
beforeEach(() => {
  asked = []; answer = (path) => json(path.endsWith("/messages") ? conversation : { found: [hit] });
  vi.stubGlobal("fetch", vi.fn(async (input: string) => { asked.push(input); return answer(input); }));
  container = document.body.appendChild(document.createElement("div")); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

it("shows what the archive found and opens it to be read", async () => {
  await search("tests & more");
  expect(asked).toEqual(["/api/lazurio/archive/search?q=tests%20%26%20more"]);
  expect(container.textContent).toContain("In the archive · 1");
  await act(async () => button("Review of the sign-in").click());
  await settle();
  const dialog = document.querySelector("[role=dialog]")!;
  expect(asked.at(-1)).toBe("/api/lazurio/archive/t1/messages");
  expect(dialog.textContent).toContain("read only");
  expect([...dialog.querySelectorAll("article")].map((one) => one.textContent!.includes("another version"))).toEqual([false, true, false]);
  expect(dialog.textContent).toContain("Files kept in the archive: 2.");
  expect(dialog.querySelector("textarea,input,[contenteditable]")).toBeNull();
  await act(async () => button("Close").click());
  expect(document.querySelector("[role=dialog]")).toBeNull();
});

it("shows nothing when nothing is there or the person may not look, and a fault with a way to try again", async () => {
  answer = () => json({ found: [] });
  await search("one");
  expect(container.textContent).toBe("");
  answer = () => json({ error: "admins only" }, 403);
  await search("two");
  expect(container.textContent).toBe("");
  answer = () => json({ error: "busy" }, 500);
  await search("three");
  expect(container.textContent).toContain("could not be searched");
  answer = () => json({ found: [hit] });
  await act(async () => button("Try again").click());
  await settle();
  expect(container.textContent).toContain("Review of the sign-in");
});

it("speaks both languages of the shell", () => {
  const [cs, en] = [archiveWords(true), archiveWords(false)];
  expect(Object.keys(cs)).toEqual(Object.keys(en));
  expect([1, 2, 5].map(cs.files)).toEqual(["Je u ní jeden soubor, uložený v archivu.", "Jsou u ní soubory uložené v archivu: 2.", "Jsou u ní soubory uložené v archivu: 5."]);
});
