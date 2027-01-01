// What the address for teams refuses. Making one, and two at once, is tried on a running server (automations/automations.e2e.test.ts).
import { expect, test } from "vitest";
import { PASS } from "../routes/pass.ts";
import { lazurioTeams, TEAMS } from "./teams.ts";

test("one template, one way to ask, and no second team; what it holds meanwhile is let go", async () => {
  let held = 0;
  const bots = [{ id: "h", name: "Henry", soul: "Rewritten.", chiefOfStaff: true, installedPackage: { id: "lazurio-steward" } }];
  const route = lazurioTeams({ imports: async () => { expect(held).toBe(1); return { store: { bots } } as never; }, claim: () => { held += 1; return () => { held -= 1; }; } });
  const ask = async (method: string, body: unknown, path = TEAMS) => {
    let answer: [number, string?] | undefined;
    const went = await route({ path, method, readBody: async () => body, json: (_res: unknown, status: number, value: { code?: string }) => { answer = [status, value.code]; } } as never);
    return went === PASS ? "pass" : answer;
  };
  expect(await ask("POST", { template: "HenryBot" })).toEqual([409, "here"]);
  expect(await ask("GET", undefined)).toEqual([405, "method"]);
  for (const wrong of [null, {}, { template: "henrybot" }, { template: ["HenryBot"] }]) expect(await ask("POST", wrong)).toEqual([400, "template"]);
  expect(await ask("POST", { template: "HenryBot" }, `${TEAMS}/x`)).toBe("pass");
  expect([held, bots.length]).toEqual([0, 1]);
});
