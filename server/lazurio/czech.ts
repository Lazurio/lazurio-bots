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

/** By the stems: a button may say "Odeslat", "Odešlete" or "Odeslání". Too much costs one request more to the AI, too little a payment nobody
 * confirmed. Where a stem would take in everyday words ("výběr", "kupón", "obnovit stránku"), the forms stand by themselves. */
const SCREEN = {
  final: [
    // send
    "odesl*", "odešl*", "odesíl*", "poslat", "pošl*", "posíl*", "poslán*", "rozesl*", "rozešl*", "přeposl*", "přepošl*",
    // delete, throw away, do not save
    "smaz*", "smaž*", "mazat", "mažu", "vymaz*", "vymaž*", "odstran*", "odstraň*", "odeber*", "odebr*", "zahod*", "zahoď*", "zahaz*", "zlikvid*", "vysyp*", "vyprázdn*", "do koše", "koše", "neuklád*", "neulož*", "bez uložení", "zrušit změny",
    // buy, order, pay, subscribe, give
    "koupit", "koupi", "koupí", "kup", "kupte", "kupit", "kupuj*", "nakoup*", "nakupte", "zakoup*", "dokončit nákup", "dokončení nákupu", "k pokladně", "pokladna", "objedn*", "zaplat*", "zaplať*", "plať*", "platit", "platím", "platb*", "uhrad*", "uhraď*", "úhrad*",
    "předplat*", "předplať*", "odebírat", "odběr", "odběru", "zrušit předplatné", "rezerv*", "zarezerv*", "darovat", "daruj*", "darujte", "přispět", "přispějte", "přispívat", "vsadit",
    // publish, answer, hand in
    "zveřejn*", "publik*", "sdíl*", "nasdíl*", "odpově*", "odpovíd*", "okoment*", "komentovat", "komentuj*", "přidat komentář", "přidat příspěvek", "odevzd*", "podat", "podejte", "podání", "předlož*",
    // confirm, agree, move money, upload, approve
    "potvrd*", "potvrď*", "potvrz*", "souhlas*", "přijmout", "přijměte", "přijímám", "podeps*", "podepiš*", "převést", "převeďte", "převod*", "vybrat peníze", "výběr hotovosti", "nahrát", "nahrajte", "nahrání", "nahrávat", "schvál*", "schval*", "autoriz*",
    // the computer
    "odinstal*", "resetov*", "resetuj*", "obnovit nastavení", "tovární nastavení", "vypnout", "vypněte", "vypnutí", "restart*", "naformát*", "formátovat",
  ],
  secret: [
    "hesl*", "pinu", "pinem", "bezpečnostní*", "ověřovac*", "autorizačn*", "potvrzovac*", "přístupov*", "přihlašovací kód*", "jednorázov*", "kód z sms", "sms kód*", "smskód*", "číslo karty", "čísla karty", "číslem karty", "číslo platební*", "čísla platební*",
    "platební kart*", "platebních karet", "kreditní kart*", "debetní kart*", "tajn*", "api klíč*", "klíč api", "klíče api", "soukromý klíč", "soukromého klíče", "privátní klíč*", "obnovovací*", "záchrann*", "rodné číslo", "rodného čísla", "rodným číslem",
  ],
};
export const withCzech = <Words extends Readonly<Record<string, { words: readonly string[] }>>>(table: Words, which: keyof typeof SCREEN): Words => layerOn() ? { ...table, cs: { words: SCREEN[which] } } : table;
