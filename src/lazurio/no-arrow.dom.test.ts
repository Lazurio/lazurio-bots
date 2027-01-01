// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { DEFAULT_SILHOUETTE } from "@/components/CursorAvatar";
import { steelBodyImage } from "@/lib/steel-body";
import { botBodyId, EVERYDAY_BODY_IDS } from "../../shared/bot-body";
import { MASCOT_BODIES, MASCOT_BODY_IDS } from "../../shared/mascot-bodies";
import { engineBody, SHAPE_BODIES } from "../../shared/object-bodies";

const flat = MASCOT_BODIES.cursor.body, solid = JSON.stringify(SHAPE_BODIES.cursor.body), choices = MASCOT_BODY_IDS.length;
const upstream = [flat, solid, MASCOT_BODIES.cursor.clip];

it("draws upstream's arrow nowhere, whatever a bot has saved", async () => {
  expect(steelBodyImage("cursor", 64, 1)).toBeTruthy();
  await import("./no-arrow");
  const drawn = JSON.stringify([MASCOT_BODIES, SHAPE_BODIES, DEFAULT_SILHOUETTE, engineBody(botBodyId("cursor")), engineBody(botBodyId(undefined))]);
  for (const arrow of upstream) expect(drawn.includes(arrow) || drawn.includes(JSON.stringify(arrow).slice(1, -1))).toBe(false);
  expect(MASCOT_BODIES.cursor.body).toBe(MASCOT_BODIES.squircle.body);
  expect(engineBody("cursor")?.body).toEqual(engineBody("squircle")?.body);
  expect(steelBodyImage("cursor", 64, 1)).toBeNull();
});

it("offers one square and every other shape, and still knows a bot that saved the other id", async () => {
  await import("./no-arrow");
  expect(MASCOT_BODY_IDS).toHaveLength(choices - 1);
  expect(EVERYDAY_BODY_IDS).toContain("cursor");
  expect(EVERYDAY_BODY_IDS as readonly string[]).not.toContain("squircle");
  expect(botBodyId("squircle")).toBe("squircle");
});
