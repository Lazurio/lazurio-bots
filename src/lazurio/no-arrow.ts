// The arrow is OpenMausBot's trademark (LICENSING.md there), so no bot wears it here. Every picture of a bot is drawn from the
// tables below, so the shape is changed in them and no component of upstream's is touched. A bot keeps the id it has saved,
// `cursor`: one that comes from the older MausBot gets the new shape by itself and keeps its colour, face and finish.
import { DEFAULT_SILHOUETTE } from "@/components/CursorAvatar";
import { STEEL_IMAGES, type SteelImage } from "@/lib/steel-body";
import { EVERYDAY_BODY_IDS } from "../../shared/bot-body";
import { layerOn } from "../../shared/lazurio/areas";
import { MASCOT_BODIES, MASCOT_BODY_IDS } from "../../shared/mascot-bodies";
import { SHAPE_BODIES } from "../../shared/object-bodies";

/** What stands in for the arrow, as the prototype shows it. */
const STAND_IN = "squircle";

const without = (list: readonly unknown[], drop: (entry: never) => boolean) => {
  const open = list as unknown[];
  for (let at = open.length - 1; at >= 0; at--) if (drop(open[at] as never)) open.splice(at, 1);
};

export function takeArrowAway(): void {
  const { id: _flat, ...flat } = MASCOT_BODIES[STAND_IN];
  Object.assign(MASCOT_BODIES.cursor, flat);
  Object.assign(DEFAULT_SILHOUETTE, flat);
  const { id: _solid, ...solid } = SHAPE_BODIES[STAND_IN];
  Object.assign(SHAPE_BODIES.cursor, solid);
  // The finished chrome pictures are of the arrow; the drawn finish takes over.
  without(STEEL_IMAGES, (image: SteelImage) => image.body === "cursor");
  // One square is enough in the editors: the one new bots start with.
  for (const ids of [MASCOT_BODY_IDS, EVERYDAY_BODY_IDS]) without(ids, (id: string) => id === STAND_IN);
}

if (layerOn()) takeArrowAway();
