import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { probeBaseUrls, resolveBaseUrl } from "../../scripts/mcp-base-url.ts";
import { atRunningServer } from "../cli-ports.ts";
import { listenUrlPath } from "../listen-url.ts";
import { lazurioConnect } from "./own-server.ts";

const mine = process.pid, OTHER = process.pid + 1, ENDED = 2 ** 30;
let dataDir = ""; const undo: Array<() => unknown> = [];
beforeEach(() => { dataDir = mkdtempSync(join(tmpdir(), "lazurio-own-server-")); vi.stubEnv("OMB_DATA_DIR", dataDir); });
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

test("the tool server and the other commands ask only the recorded server, and a token goes nowhere else", async () => {
  const own = await server(mine), other = await server(OTHER);
  await expect(probeBaseUrls([other.url])).rejects.toThrow("Could not find");
  expect(other.asked).toEqual([]);
  record(own.port, mine);
  expect(await probeBaseUrls([other.url])).toBe(own.url);
  record(other.port, mine);
  await expect(probeBaseUrls([own.url])).rejects.toThrow("Could not find");
  vi.stubEnv("OPENMAUSBOT_TOKEN", "secret");
  await expect(resolveBaseUrl(dataDir)).rejects.toThrow();
  expect(other.asked.join()).not.toContain("secret");
});

test("connect makes a sign-in only on the recorded server", async () => {
  const own = await server(mine), other = await server(OTHER);
  await expect(lazurioConnect({ positionals: [] })).rejects.toThrow("is running");
  record(other.port, mine);
  await expect(lazurioConnect({ positionals: [] })).rejects.toThrow("is running");
  record(own.port, mine);
  expect(await lazurioConnect({ positionals: [] })).toEqual({ positionals: [own.url] });
});
