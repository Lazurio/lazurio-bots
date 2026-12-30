import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { atRunningServer } from "../cli-ports.ts";
import { listenUrlPath } from "../listen-url.ts";
import { lazurioConnect } from "./own-server.ts";

const mine = process.pid, OTHER = process.pid + 1, ENDED = 2 ** 30;
let dataDir = ""; const undo: Array<() => unknown> = [];
beforeEach(() => { dataDir = mkdtempSync(join(tmpdir(), "lazurio-own-server-")); vi.stubEnv("OMB_DATA_DIR", dataDir);
  for (const name of ["OPENMAUSBOT_URL", "OMB_PORT", "OPENMAUSBOT_TOKEN"]) vi.stubEnv(name, "");
});
/** The tool server reads which server was named when it loads. */
const toolServer = async (env: Record<string, string> = {}) => { for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value); vi.resetModules(); return import("../../scripts/mcp-base-url.ts"); };
afterEach(async () => { vi.unstubAllEnvs(); for (const step of undo.splice(0)) await step(); rmSync(dataDir, { recursive: true, force: true }); });

/** A server that says it is OpenMausBot with this pid, and writes down everything it is asked. */
async function server(pid: number) {
  const asked: string[] = [];
  const http = createServer((req, res) => { asked.push(`${req.url} ${req.headers.authorization ?? ""}`.trim()); res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ app: "openmausbot", pid })); });
  await new Promise<void>((done) => http.listen(0, "127.0.0.1", done));
  undo.push(() => new Promise((done) => { http.closeAllConnections(); http.close(done); }));
  const { port } = http.address() as AddressInfo;
  return { port, url: `http://127.0.0.1:${port}`, asked };
}
const record = (port: number, pid: number) => writeFileSync(listenUrlPath(dataDir), JSON.stringify({ url: `http://127.0.0.1:${port}`, pid }));
const silent = async () => { const gone = await server(mine); await undo.pop()!(); return gone.port; };

test("a command goes to the server of its own data folder, on the usual port and on another", async () => {
  const own = await server(mine), other = await server(OTHER);
  record(own.port, mine);
  expect(await atRunningServer({ port: other.port, dataDir })).toEqual({ port: own.port, dataDir });
  expect(await atRunningServer({ port: own.port, dataDir })).toEqual({ port: own.port, dataDir });
});

test.each([
  ["no record", () => {}],
  ["a record that cannot be read", () => writeFileSync(listenUrlPath(dataDir), "{")],
  ["a record of a server that has ended", (port: number) => record(port, ENDED)],
  ["a record on the usual port with another process there", (port: number) => record(port, mine)],
])("with %s, another server on the usual port gets no command", async (_case, write) => {
  const other = await server(OTHER);
  write(other.port);
  await expect(atRunningServer({ port: other.port, dataDir })).rejects.toThrow("nothing was sent to it");
  expect(other.asked.every((path) => path === "/api/health")).toBe(true);
});

test("a recorded port another server took does not send the command to the usual port either", async () => {
  const taken = await server(OTHER), usual = await server(OTHER);
  record(taken.port, mine);
  await expect(atRunningServer({ port: usual.port, dataDir })).rejects.toThrow("nothing was sent to it");
});

test("with nobody there the command says so itself, and a named server is taken at its word", async () => {
  const options = { port: await silent(), dataDir };
  expect(await atRunningServer(options)).toBe(options);
  const named = { port: (await server(OTHER)).port, portChosen: true, dataDir };
  expect(await atRunningServer(named)).toBe(named);
});

test("the tool server and the other commands ask only the recorded server", async () => {
  const own = await server(mine), other = await server(OTHER), { probeBaseUrls } = await toolServer();
  await expect(probeBaseUrls([other.url])).rejects.toThrow("Could not find");
  expect(other.asked).toEqual([]);
  record(own.port, mine);
  expect(await probeBaseUrls([other.url])).toBe(own.url);
});

test("another server on the recorded port never sees the token, however it is looked for", async () => {
  const other = await server(OTHER), { probeBaseUrls, resolveBaseUrl, request } = await toolServer({ OPENMAUSBOT_TOKEN: "secret" });
  record(other.port, mine);
  await expect(probeBaseUrls([other.url])).rejects.toThrow("Could not find");
  await expect(resolveBaseUrl(dataDir)).rejects.toThrow();
  await expect(request("/api/bots")).rejects.toThrow();
  expect(other.asked.length).toBeGreaterThan(0);
  expect(other.asked.every((line) => line === "/api/health")).toBe(true);
});

test("the recorded server gets the request with its token", async () => {
  const own = await server(mine), { request } = await toolServer({ OPENMAUSBOT_TOKEN: "secret" });
  record(own.port, mine);
  await request("/api/bots");
  expect(own.asked.at(-1)).toBe("/api/bots Bearer secret");
});

test.each(["OPENMAUSBOT_URL", "OMB_PORT"])("a server named by %s is the one asked, whatever is recorded", async (name) => {
  const own = await server(mine), named = await server(OTHER);
  record(own.port, mine);
  const { request, resolveBaseUrl } = await toolServer({ [name]: name === "OMB_PORT" ? String(named.port) : named.url, OPENMAUSBOT_TOKEN: "secret" });
  expect(await resolveBaseUrl(dataDir)).toBe(named.url);
  await request("/api/bots");
  expect(named.asked.at(-1)).toBe("/api/bots Bearer secret");
  expect(own.asked).toEqual([]);
});

test("connect makes a sign-in only on the recorded server", async () => {
  const own = await server(mine), other = await server(OTHER);
  await expect(lazurioConnect({ positionals: [] })).rejects.toThrow("is running");
  record(other.port, mine);
  await expect(lazurioConnect({ positionals: [] })).rejects.toThrow("is running");
  record(own.port, mine);
  expect(await lazurioConnect({ positionals: [] })).toEqual({ positionals: [own.url] });
});
