import { layerOn } from "../../shared/lazurio/areas";
import { localeChoices, localePacks } from "@/locales";
import { LAZURIO_BOTS } from "../../shared/lazurio/name";

// Czech is ours (cs.json): upstream has none. What is not in it yet reads in English. lazurio/check-off-ui.mjs --words finds what a person meets.
if (layerOn() && !localePacks.cs) {
  Object.assign(localePacks, { cs: "cs" });
  (localeChoices as Array<(typeof localeChoices)[number]>).splice(1, 0, { code: "cs", label: "Čeština" });
}

/** Where the Environment keeps its sign-ins; upstream sends people to forms that are not here. */
const SIGN_INS = "Lazurio's Settings (Tools)";
const SIGN_IN_PLACE = /(?<=\bsign in\b[^.]*)Settings → AI(?: → Providers)?/gi;
/** What upstream says about an engine an organization manages, said about the Environment. */
export const OWN_WORDS: Readonly<Record<string, string>> = {
  "chat.computer": "Browser",
  "noEngines.title": "No AI is signed in",
  "organization.managedEngine": `It runs on this Environment's own sign-in. Sign in, switch the account or sign out in ${SIGN_INS}.`,
  "organization.engineUnavailable": "It is not ready now, so bots cannot use it.",
  // The page for pairing shows only where Lazurio could not let the browser in by itself (self-pairing.ts).
  "pair.intro.code": "Lazurio lets this browser in by itself. This time it did not, so reload the page or open Bots from Lazurio again. With a pairing code you can go on here.",
  "pair.noCode": "Whoever looks after this Environment can make a code:",
  "pair.sessionEnded": "You were signed out here. Reload the page or open Bots from Lazurio again.",
  "serverError.auth.browserNotSignedIn": "This browser is not signed in here. Reload the page or open Bots from Lazurio again.",
  "serverError.auth.sessionExpired": "You were signed out here. Reload the page or open Bots from Lazurio again.",
  "serverError.pair.oldCodeDevices": "That is not a code for this place. A pairing code has 12 characters, like 7KQ2-M9XD-H4TP.",
  "noEngines.intro": `Bots use the sign-ins of this Environment. Sign in to Claude or Codex in ${SIGN_INS}, then check again.`,
};

/** The shape that stands in for upstream's arrow (no-arrow.ts) is called what it is, in the person's language. */
export const lazurioKey = <Key extends string>(key: Key): Key => !layerOn() ? key : key === "mascot.body.cursor" ? "mascot.body.squircle" as Key : key in OWN_WORDS ? `${OURS}${key}` as Key : key;
/** What we say in place of upstream's words has a key of its own, so cs.json holds it in Czech and OWN_WORDS for every other language. */
const OURS = "lazurio:";

/** In a build made for lazurio/check-off-ui.mjs --words each text carries the key it came from, in characters nobody sees. */
const MARKED = import.meta.env?.VITE_LAZURIO_MARKED === "1";
const mark = (key: string): string => `\u2060${[...key].map((one) => { const code = one.charCodeAt(0); return [6, 4, 2, 0].map((shift) => String.fromCharCode(0x2061 + ((code >> shift) & 3))).join(""); }).join("")}\u2060`;

/** Upstream knows one and many; Czech has a third form. In our own language file `{count|úkol|úkoly|úkolů}` is the word for the number. */
const CZECH = new Intl.PluralRules("cs");
const counted = (text: string, params: Record<string, string | number>): string => text.replace(/\{(\w+)\|([^|{}]*)\|([^|{}]*)\|([^|{}]*)\}/g, (whole, name: string, one: string, few: string, many: string) =>
  name in params ? ({ one, few, many } as Record<string, string>)[CZECH.select(Number(params[name]))] ?? many : whole);

/** Upstream's name is its trademark; ours stands wherever its texts name the product, in every language. */
export function lazurioWords(text: string, key?: string, params?: Record<string, string | number>): string {
  if (params && text.includes("|")) text = counted(text, params);
  if (!layerOn()) return text;
  const said = (text === key && text.startsWith(OURS) ? OWN_WORDS[text.slice(OURS.length)]! : text).replace(SIGN_IN_PLACE, SIGN_INS).replace(/\b(?:Open)?MausBot\b(?! Cloud)/g, LAZURIO_BOTS);
  return MARKED && key ? said + mark(key) : said;
}

/** Upstream's own offers, tours and news: every one counts as seen. */
export const lazurioNoticeOff = (): boolean => layerOn();
