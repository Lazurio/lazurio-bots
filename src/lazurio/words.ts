import { layerOn } from "../../shared/lazurio/areas";
import { LAZURIO_BOTS } from "../../shared/lazurio/name";

/** Upstream's name is its trademark; ours stands wherever its texts name the product, in every language. */
export function lazurioWords(text: string): string {
  return layerOn() && text.includes("MausBot") ? text.replace(/\b(?:Open)?MausBot\b(?! Cloud)/g, LAZURIO_BOTS) : text;
}

/** Upstream's own offers, tours and news: every one counts as seen. */
export const lazurioNoticeOff = (): boolean => layerOn();
