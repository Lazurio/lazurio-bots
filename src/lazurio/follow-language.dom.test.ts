// @vitest-environment happy-dom
// The page learns its language a moment after it is drawn, and a person may change it: our own parts have to follow, as upstream's do.
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import { loadLocale, setLocale } from "@/lib/i18n";
import { initialState, StoreContext } from "@/state/store";
import { LazurioNav } from "./LazurioScreens";

afterEach(() => { setLocale("en"); });

it("says the shared parts in the language the page shows now", async () => {
  const container = document.body.appendChild(document.createElement("div")), root = createRoot(container), value = { state: initialState, dispatch: () => {} };
  await act(async () => root.render(createElement(StoreContext.Provider, { value: value as never }, createElement(LazurioNav, { iconsOnly: false }))));
  expect(container.textContent).toContain("Files");
  await act(async () => { await loadLocale("cs"); });
  expect(container.textContent).toContain("Soubory");
  expect(container.textContent).not.toContain("Files");
  await act(async () => root.unmount());
  container.remove();
});
