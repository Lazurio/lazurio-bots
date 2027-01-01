// @vitest-environment happy-dom
// The Czech of the page and of the server (server/lazurio/cs.json): every text fills in what the English one does, and the words for a
// number come out right. A key upstream has dropped does no harm; a text it has changed shows here by its placeholders.
import { afterEach, expect, it } from "vitest";
import lines from "../../server/lazurio/cs.json";
import "../../server/lazurio/layer.ts";
import { initialGreeting, makerGreeting, setupChoices } from "../../server/initial-greeting";
import { unsafeStep } from "../../server/saved-steps/rules";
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
  const press = (label: string, windowTitle = "Okno") => unsafeStep({ tool: "click", args: {}, window: { title: windowTitle }, element: { role: "button", label, path: [`window:${windowTitle}`, `button:${label}`] } });
  for (const label of ["Odeslat", "Odešlete zprávu", "Odeslání objednávky", "Pošlete nám dotaz", "Smazat", "Smažte vše", "Smazání účtu", "Odstraňte položku", "Odebrání z košíku", "Přesunout do koše", "Neukládat", "Zahoďte změny", "Zaplatit 1 200 Kč", "Zaplaťte kartou", "Platba kartou",
    "Objednávka zavazující k platbě", "Závazně objednat", "Objednejte hned", "Koupit", "Kupte nyní", "Dokončení nákupu", "Předplaťte si", "Rezervujte termín", "Zveřejněte příspěvek", "Publikování", "Sdílejte", "Odpovězte", "Potvrďte", "Potvrzení platby", "Potvrzuji", "Souhlasím s podmínkami", "Převod peněz", "Převeďte částku", "Nahrajte soubor", "Schválení", "Odinstalujte", "Restartujte počítač"]) expect(press(label), label).toBe("final-action");
  for (const label of ["Zobrazit další", "Hledat", "Otevřít soubor", "Výběr data", "Vybrat", "Kupón", "Obnovit stránku", "Zpět", "Nová složka", "Uložit", "Nastavení"]) expect(press(label), label).toBeNull();
  expect(press("Ano", "Opravdu smazat konverzaci?")).toBe("final-action");
  const fill = (label: string) => unsafeStep({ tool: "set_value", args: { value: "x" }, window: { title: "Okno" }, element: { role: "text field", label, path: [`text field:${label}`] } });
  for (const label of ["Heslo", "Hesla", "Zadejte své heslo", "Potvrzení hesla", "Heslem chráněno", "Zadejte PIN", "Kód PINu", "Bezpečnostní kód", "Bezpečnostního kódu", "Ověřovací kód", "Zadání ověřovacího kódu", "Jednorázový kód", "Přístupové údaje", "Číslo karty", "Čísla karty", "Platební karta", "Údaje platební karty", "Tajný klíč", "API klíč", "Rodné číslo"]) expect(fill(label), label).toBe("secret-field");
  for (const label of ["Jméno", "Město", "Číslo domu", "Poznámka", "Hledat"]) expect(fill(label), label).toBeNull();
});
