// @vitest-environment happy-dom
import { expect, it } from "vitest";
import en from "@/locales/en.json";
import { hideOffControls, OFF_CONTROLS } from "./off-controls";

it("knows every label it hides", () => {
  for (const [key] of OFF_CONTROLS) expect((en as Record<string, string>)[key], key).toBeTruthy();
});

it("hides a control by its label and leaves what a person named alike", () => {
  document.body.innerHTML = `<button id="apps"><span>Connect apps</span></button><button id="bot">Computer</button><button role="tab" id="tab">Computer</button>`;
  hideOffControls(document, new Map([["Connect apps", "button"], ["Computer", "[role=tab]"]]));
  expect([...document.querySelectorAll("[data-lazurio-off]")].map((element) => element.id)).toEqual(["apps", "tab"]);
});
