import { layerOn } from "../../shared/lazurio/areas";
import { LAZURIO_BOTS } from "../../shared/lazurio/name";

/** Where the Environment keeps its sign-ins; upstream sends people to forms that are not here. */
const SIGN_INS = "Lazurio's Settings (Tools)";
const SIGN_IN_PLACE = /(?<=\bsign in\b[^.]*)Settings → AI(?: → Providers)?/gi;
/** What upstream says about an engine an organization manages, said about the Environment. */
export const OWN_WORDS: Readonly<Record<string, string>> = {
  "chat.computer": "Browser",
  "noEngines.title": "No AI is signed in",
  "organization.managedEngine": `It runs on this Environment's own sign-in. Sign in, switch the account or sign out in ${SIGN_INS}.`,
  "organization.engineUnavailable": "It is not ready now, so bots cannot use it.",
  "noEngines.intro": `Bots use the sign-ins of this Environment. Sign in to Claude or Codex in ${SIGN_INS}, then check again.`,
};

/** The shape that stands in for upstream's arrow (no-arrow.ts) is called what it is, in the person's language. */
export const lazurioKey = <Key extends string>(key: Key): Key => layerOn() && key === "mascot.body.cursor" ? "mascot.body.squircle" as Key : key;

/** Upstream's name is its trademark; ours stands wherever its texts name the product, in every language. */
export function lazurioWords(text: string, key?: string): string {
  if (!layerOn()) return text;
  return (OWN_WORDS[key ?? ""] ?? text).replace(SIGN_IN_PLACE, SIGN_INS).replace(/\b(?:Open)?MausBot\b(?! Cloud)/g, LAZURIO_BOTS);
}

/** Upstream's own offers, tours and news: every one counts as seen. */
export const lazurioNoticeOff = (): boolean => layerOn();
