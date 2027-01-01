// @vitest-environment happy-dom
// The Environment pairs the browser it let in, and nothing else does.
import { beforeEach, expect, it } from "vitest";
import { enterPaired, SELF_PAIRING, selfPair } from "./self-pairing";

const CODE = "G8HB-J9Q8-ESF6", json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
let asked: string[], sent: unknown[], went: string[];
function server(answers: { pairing?: () => Response; session?: () => Response; pair?: () => Response } = {}): typeof fetch {
  return (async (input: string, init?: RequestInit) => {
    asked.push(String(input));
    if (input === SELF_PAIRING) return (answers.pairing ?? (() => json({ kind: "mausbot-pairing", code: CODE })))();
    if (input === "/api/auth/pair") { sent.push(JSON.parse(String(init?.body))); return (answers.pair ?? (() => json({ session: {} })))(); }
    return (answers.session ?? (() => json({ error: "sign in" }, 401)))();
  }) as unknown as typeof fetch;
}
const at = (path: string) => { const { pathname, search, hash } = new URL(path, "https://bots.example.test"); return { pathname, search, hash } as Location; };
/** Enters, and says where the page went; a page on its way never comes back from it. */
const enter = async (path: string, ask: typeof fetch) => { went = []; await Promise.race([enterPaired(at(path), ask, (to) => { went.push(to); }), new Promise((done) => setTimeout(done, 30))]); return went; };
beforeEach(() => { asked = []; sent = []; sessionStorage.clear(); });

it("pairs a browser without a session and loads the same address once more", async () => {
  expect(await enter("/?thread=t1#m2", server())).toEqual(["/?thread=t1#m2"]);
  expect(sent).toMatchObject([{ code: CODE }]);
  // The session did not hold, as with cookies refused: the page is not sent around for ever.
  expect(await enter("/?thread=t1#m2", server())).toEqual([]);
  expect(sent).toHaveLength(1);
});

it("leaves a connected browser alone, and takes it from the pairing page into the app", async () => {
  const connected = { session: () => json({ kind: "session", id: "s", scopes: ["admin", "client"] }) };
  expect(await enter("/", server(connected))).toEqual([]);
  expect(await enter("/pair", server(connected))).toEqual(["/"]);
  expect(asked).not.toContain(SELF_PAIRING);
});

it("goes on as upstream where the Environment gives no code", async () => {
  for (const pairing of [() => new Response("<!doctype html>", { headers: { "content-type": "text/html" } }), () => json({ error: "no" }, 404), () => json({ kind: "blocked" }), () => json({ kind: "mausbot-pairing", code: "<script>" }), () => { throw new Error("down"); }]) expect(await selfPair(server({ pairing }))).toBe(false);
  expect(sent).toEqual([]);
  expect(await selfPair(server({ pair: () => json({ error: "used" }, 401) }))).toBe(false);
  expect(await enter("/", server({ pairing: () => json({}, 404) }))).toEqual([]);
  expect(await enter("/pair#code=G8HB-J9Q8-ESF6", server({ pairing: () => json({}, 404) }))).toEqual([]);
});

it("does not stand in for a link that signs one person in", async () => {
  expect(await enter("/pair#signin=omb_pair_x", server())).toEqual([]);
  expect(asked).toEqual([]);
  expect(await enter("/pair?next=%2Fsettings", server())).toEqual(["/settings"]);
});

it("opens a conversation by the older MausBot's link, paired or not yet", async () => {
  const connected = { session: () => json({ kind: "session", id: "s", scopes: ["admin", "client"] }) };
  expect(await enter("/c/0f9a-1%20b", server(connected))).toEqual(["/?thread=0f9a-1%20b"]);
  expect(await enter("/c/0f9a", server())).toEqual(["/?thread=0f9a"]);
  for (const other of ["/c", "/c/a/b", "/canvas"]) expect(await enter(other, server(connected))).toEqual([]);
});
