import { expect, it, vi } from "vitest";
import { OFF_PAGES } from "../../../shared/lazurio/areas";

it("shows no page of what is switched off, in no layout", async () => {
  vi.stubEnv("LAZURIO_LAYER", "1");
  const { SETTINGS_PAGES, fullContext, visiblePages } = await import("./settings-index");
  expect(SETTINGS_PAGES.length).toBeGreaterThan(OFF_PAGES.size);
  for (const id of OFF_PAGES) expect(SETTINGS_PAGES.some((page) => page.id === id), id).toBe(true); // a page upstream renamed must not come back unseen
  for (const teamLayout of [false, true]) {
    const shown = visiblePages(fullContext({ teamLayout, customers: true, installations: true, voice: true })).map((page) => page.id);
    expect(shown.length).toBeGreaterThan(5);
    expect(shown.filter((id) => OFF_PAGES.has(id))).toEqual([]);
    expect(shown).toContain("appearance");
  }
});
