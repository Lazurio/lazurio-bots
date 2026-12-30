// @vitest-environment happy-dom
import { expect, it } from "vitest";
import en from "@/locales/en.json";
import { OFF_AREAS, OFF_BLOCKS, OFF_STEPS } from "../../shared/lazurio/areas";
import { hideOffControls, OFF_CONTROLS, offParts, PUT_AWAY } from "./off-controls";

const sources = import.meta.glob("../components/**/*.tsx", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const index = import.meta.glob("../components/settings/settings-index.ts", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

it("knows every label it hides", () => {
  for (const [key] of OFF_CONTROLS) expect((en as Record<string, string>)[key], key).toBeTruthy();
});

it("knows every offer of the main bot it hides", () => {
  const offers = Object.values(import.meta.glob("../lib/default-bot.ts", { query: "?raw", import: "default", eager: true }) as Record<string, string>).join("");
  for (const id of OFF_STEPS) expect(offers, id).toContain(`"${id}" as const`);
});

it("knows every way to put the main bot away", () => {
  const text = Object.values(sources).join("\n");
  for (const selector of PUT_AWAY) for (const [, mark] of selector.matchAll(/\[(data-(?!setting-row)[^\]]+)\]/g)) expect(text, mark).toContain(mark);
});

it("hides a control by its label and leaves what a person named alike", () => {
  document.body.innerHTML = `<button id="apps"><span>Connect apps</span></button><button id="bot">Computer</button><button role="tab" id="tab">Computer</button>`;
  hideOffControls(document, new Map([["Connect apps", "button"], ["Computer", "[role=tab]"]]));
  expect([...document.querySelectorAll("[data-lazurio-off]")].map((element) => element.id)).toEqual(["apps", "tab"]);
});

it("keeps the Platform's screens that share a name with what is off", () => {
  document.body.innerHTML = `<button role="menuitem" id="upstream" data-menu-key="apps">Apps</button><button role="menuitem" id="ours" data-menu-key="lazurio-apps">Apps</button>`;
  hideOffControls(document, new Map([["Apps", "[role=menuitem]"]]));
  expect([...document.querySelectorAll("[data-lazurio-off]")].map((element) => element.id)).toEqual(["upstream"]);
});

it("hides a label that carries a name", () => {
  document.body.innerHTML = `<button id="grok">Sign in to Grok</button><button id="bare">Sign in to </button><button id="other">Sign out</button>`;
  hideOffControls(document, new Map([["Sign in to {name}", "button"]]));
  expect([...document.querySelectorAll("[data-lazurio-off]")].map((element) => element.id)).toEqual(["grok"]);
});

it("knows every part and every search entry it hides", () => {
  const text = Object.values(sources).join("\n");
  // The account's group and the features' switches are written with a variable; the types and texts beside them name the word.
  for (const id of OFF_BLOCKS) expect(new RegExp(`(?:\\bid=|block=|data-settings-block=|data-import-section=|"data-glance": |owner === |FeatureRow name=)"${id}"`).test(text), id).toBe(true);
  for (const id of OFF_AREAS.flatMap((area) => area.search ?? [])) expect(Object.values(index).join(""), id).toContain(`{ id: "${id}", page:`);
});

it("hides a part by its mark and leaves its neighbours", () => {
  document.body.innerHTML = `<section data-settings-block="version"></section><section data-settings-block="glance"><div data-glance="devices"></div><div data-glance="ai"></div></section>`;
  expect([...document.querySelectorAll(offParts().filter((part) => !part.includes(":has")).join(","))].map((element) => Object.values((element as HTMLElement).dataset).join())).toEqual(["version", "devices"]);
});
