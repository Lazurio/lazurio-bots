import { expect, test } from "vitest";
import { addressOf, placeOf, sectionOf } from "./screens";

test("an address names a screen and a place in it, and comes back the same", () => {
  for (const place of [{ screen: "apps", at: "" }, { screen: "files", at: "Rozpočet 2027/a?b&c=1#d" }, { screen: "settings", at: "agents" }] as const) expect(placeOf(addressOf(place))).toEqual(place);
});

test("anything else stays upstream's", () => {
  for (const hash of ["", "#", "#code=ABC", "#/lazurio/", "#/lazurio/vault", "#/lazurio/apps/x", "#//evil.example/lazurio/apps"]) expect(placeOf(hash)).toBeNull();
  expect(placeOf("#/lazurio/files?at=%E0%A4%A")).toEqual({ screen: "files", at: "" });
});

test("a place in Settings belongs to one of their parts", () => {
  expect(["", "vault", "vault/items?q=1", "nonsense"].map(sectionOf)).toEqual(["start", "vault", "vault", "start"]);
});
