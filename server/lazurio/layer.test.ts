import { expect, test } from "vitest";
import { lazurioMainSees } from "./layer.ts";

const now = Date.now(), old = now - 3 * 86_400_000, main = { defaultBot: {} };

test("the main bot sees what waits for a person or moved in the last day, and no other bot does", () => {
  expect(lazurioMainSees(main, { createdAt: old, updatedAt: now })).toBe(true);
  expect(lazurioMainSees(main, { createdAt: old, activity: "waiting-on-you" })).toBe(true);
  expect(lazurioMainSees(main, { createdAt: old, updatedAt: old })).toBe(false);
  expect(lazurioMainSees(main, { createdAt: now, archivedAt: now })).toBe(false);
  expect(lazurioMainSees(main, { createdAt: now, closedBy: { name: "Ben" } })).toBe(false);
  expect(lazurioMainSees({}, { createdAt: now })).toBe(false);
});
