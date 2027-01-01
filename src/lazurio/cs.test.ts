// @vitest-environment happy-dom
// The Czech of the page and of the server (server/lazurio/cs.json): every text fills in what the English one does, and the words for a
// number come out right. A key upstream has dropped does no harm; a text it has changed shows here by its placeholders.
import { afterEach, expect, it } from "vitest";
import lines from "../../server/lazurio/cs.json";
import "../../server/lazurio/layer.ts";
import { initialGreeting, makerGreeting, setupChoices } from "../../server/initial-greeting";
import { namesFinalAction, namesSecret } from "../../server/saved-steps/screen-words";
import { serverLine } from "../../server/server-lines";
import { loadLocale, setLocale, t } from "@/lib/i18n";
import { en, localeChoices } from "@/locales";
import page from "./cs.json";
import { OWN_WORDS } from "./words";

afterEach(() => { setLocale("en"); });
const english: Record<string, string> = { ...en, ...Object.fromEntries(Object.entries(OWN_WORDS).map(([key, text]) => [`lazurio:${key}`, text])) };
const names = (text: string) => [...new Set([...text.matchAll(/\{(\w+)[|}]/g)].map((one) => one[1]))].sort();

it("fills in the same as the English", () => {
  const wrong = Object.entries({ ...page, ...lines }).filter(([key, text]) => !text.trim() || (english[key] !== undefined && names(text).join() !== names(english[key]).join())).map(([key]) => key);
  expect(wrong).toEqual([]);
  // The server fills its lines in by itself and knows no forms for a number.
  expect(Object.entries(lines).filter(([key, text]) => !key.startsWith("server.") || text.includes("|")).map(([key]) => key)).toEqual([]);
  expect(Object.keys(page).filter((key) => key.startsWith("server."))).toEqual([]);
  expect(Object.entries(page).flatMap(([key, text]) => [...text.matchAll(/\{\w+\|[^}]*\}/g)].filter((one) => one[0].split("|").length !== 4).map(() => key))).toEqual([]);
});

it("is offered, and speaks with the three forms and our own words", async () => {
  expect(localeChoices.map((one) => one.code)).toContain("cs");
  expect(await loadLocale("cs-CZ")).toBe("cs");
  expect([1, 3, 5, 0].map((count) => t("canvas.botCount", { count }))).toEqual(["1 bot", "3 boti", "5 botů", "0 botů"]);
  expect(t("chat.computer")).toBe("Prohlížeč");
  expect(document.documentElement.lang).toBe("cs");
  expect(serverLine("cs-CZ", "server.mausbot.downloadStopped", { bot: "Ada" })).toBe(lines["server.mausbot.downloadStopped"].replaceAll("{bot}", "Ada"));
  setLocale("en");
  expect(t("chat.computer")).toBe("Browser");
});

it("greets a new bot's person, and knows a Czech button that must never be a saved step", () => {
  expect(initialGreeting("Ada", "cs-CZ", "Marie")).toBe("Dobrý den, jsem Ada. Co pro vás mám udělat?");
  expect(makerGreeting("Ada", true, "cs")).toContain("nový bot vašeho týmu");
  expect(setupChoices("cs")).toHaveLength(setupChoices("en").length);
  expect(["Odeslat", "Zaplatit 1 200 Kč", "Smazat zprávu", "Závazně objednat"].map((label) => namesFinalAction(label))).toEqual([true, true, true, true]);
  expect(["Zobrazit další", "Hledat", "Send"].map((label) => namesFinalAction(label))).toEqual([false, false, true]);
  expect(namesSecret("Heslo")).toBe(true);
});
