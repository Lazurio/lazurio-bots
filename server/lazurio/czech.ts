// Czech for the few tables of words upstream keeps outside its language packs: what a new bot says first, and the words by which saved
// steps know a button that sends, pays or deletes, and a field for a secret, on a Czech screen. Upstream's own languages stay as they are.
import { layerOn } from "../../shared/lazurio/areas.ts";

/** A name cannot be put into the Czech form of address, so the person is greeted without it. */
const GREETING = {
  first: (name: string) => `Dobrý den, jsem ${name}. Co pro vás mám udělat?`,
  maker: {
    own: (name: string) => `Dobrý den, jsem ${name}. S čím vám mám pomáhat? Stačí jedna věta, třeba „každé ráno roztřiď moji poštu“ nebo „hlídej moje účtenky“.`,
    team: (name: string) => `Dobrý den, jsem ${name}, nový bot vašeho týmu. S čím mám týmu pomáhat? Stačí jedna věta, třeba „odpovídej na otázky o dovolené a výdajích“ nebo „každý pátek shrň hovory se zákazníky“.`,
  },
  setup: "Dobře. Napište vlastními slovy, s čím chcete pomáhat, a podle toho se nastavím. Třeba: „každé ráno roztřiď moji poštu“ nebo „každý týden zjisti, co dělá konkurence“.",
  choices: ["Rešerše a zjišťování podrobností", "Hlídání věcí, na kterých mi záleží", "E-mail, kalendář a zprávy", "Rezervace, nákupy a pochůzky", "Data, tabulky a přehledy"],
};
type Greetings = { first: Record<string, (name: string, person?: string) => string>; maker: Record<string, { own(name: string): string; team(name: string): string }>; setup: Record<string, string>; choices: Record<string, readonly string[]> };
export function greetInCzech(tables: Greetings): void {
  if (layerOn()) for (const key of ["first", "maker", "setup", "choices"] as const) (tables[key] as Record<string, unknown>).cs = GREETING[key];
}

const SCREEN = {
  final: ["odeslat", "odešli", "poslat", "pošli", "znovu odeslat", "smazat", "smaž", "vymazat", "odstranit", "odebrat", "zahodit", "vysypat koš", "vyprázdnit koš", "přesunout do koše", "do koše", "neukládat",
    "koupit", "kup", "nakoupit", "dokončit nákup", "k pokladně", "objednat", "odeslat objednávku", "závazně objednat", "zaplatit", "platit", "předplatit", "odebírat", "odhlásit odběr", "zrušit předplatné", "rezervovat", "darovat", "přispět",
    "zveřejnit", "publikovat", "sdílet", "odpovědět", "komentovat", "okomentovat", "přidat komentář", "odevzdat", "podat", "potvrdit", "potvrzuji", "souhlasím", "převést", "poslat platbu", "provést platbu", "vybrat peníze", "nahrát", "schválit",
    "odinstalovat", "obnovit nastavení", "resetovat", "vypnout", "restartovat"],
  secret: ["heslo", "heslo znovu", "pin kód", "bezpečnostní kód", "ověřovací kód", "číslo karty", "platební karta", "kód z sms", "rodné číslo"],
};
export const withCzech = <Words extends Readonly<Record<string, { words: readonly string[] }>>>(table: Words, which: keyof typeof SCREEN): Words => layerOn() ? { ...table, cs: { words: SCREEN[which] } } : table;
