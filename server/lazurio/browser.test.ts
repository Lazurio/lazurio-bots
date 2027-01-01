import { expect, test } from "vitest";
import type { ServerResponse } from "node:http";
import { PASS, type RouteContext } from "../routes/table.ts";
import type { StripBot, StripChange } from "./environment-browser.ts";
import { lazurioBrowser } from "./browser.ts";

test("the browser panel answers for a bot that lives, hides an archived one and leaves every other address alone", async () => {
  const bots: StripBot[] = [{ id: "ada", name: "Ada" }, { id: "old", name: "Old", hidden: true }];
  const route = lazurioBrowser({
    store: { bots, bot: (id) => bots.find((bot) => bot.id === id), onChange: (_listener: (change: StripChange) => void) => () => {} },
    broadcast: () => {}, viewer: () => ({ kind: "all" }), visible: () => ({ bot: () => true }),
  });
  const ask = async (path: string, method = "GET") => {
    let answer: [number, unknown] | undefined;
    const context = { path, method, auth: {}, req: {}, res: { setHeader() {} } as unknown as ServerResponse, readBody: async () => ({}), json: (_res: unknown, status: number, body: unknown) => { answer = [status, body]; } };
    return await route(context as unknown as RouteContext) === PASS ? "left" : answer;
  };
  expect(await ask("/api/bots/ada")).toBe("left");
  expect(await ask("/api/lazurio/bots/old/browser")).toEqual([404, { error: "bot-not-found" }]);
  expect((await ask("/api/lazurio/bots/ada/browser"))?.[0]).toBe(200);
  expect((await ask("/api/lazurio/bots/ada/browser", "POST"))?.[0]).toBe(405);
});
