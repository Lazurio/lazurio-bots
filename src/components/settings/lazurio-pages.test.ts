import { expect, it } from "vitest";
import { accessPartOff, OFF_AREAS, OFF_PAGES } from "../../../shared/lazurio/areas";

it("shows no page of what is switched off, in no layout", async () => {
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

it("names only parts and keys upstream still has, and shows none of them", async () => {
  const { readFileSync } = await import("node:fs");
  const parts = /export type AccessPart = ([^;]+);/.exec(readFileSync("src/components/bot-settings/AccessSection.tsx", "utf8"))![1];
  const { KEY_CATALOG, keyHidden } = await import("../keys/key-catalog");
  for (const part of OFF_AREAS.flatMap((area) => area.access ?? [])) { expect(parts).toContain(`"${part}"`); expect(accessPartOff(part)).toBe(true); }
  for (const id of OFF_AREAS.flatMap((area) => area.keys ?? [])) { const entry = KEY_CATALOG.find((one) => one.id === id); expect(entry, id).toBeDefined(); expect(keyHidden(entry!.id, null), id).toBe(true); }
  expect(accessPartOff("folder")).toBe(false);
});
