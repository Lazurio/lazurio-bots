import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { atRunningServer } from "../cli-ports.ts";
import { listenUrlPath } from "../listen-url.ts";

const undo: Array<() => unknown> = [];
afterEach(async () => { for (const step of undo.splice(0)) await step(); });

/** A server that says it is OpenMausBot with this pid, and a data folder that names it as `recorded`. */
async function answering(pid: number, recorded: number) {
  const server = createServer((_req, res) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ app: "openmausbot", pid })); });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const dataDir = mkdtempSync(join(tmpdir(), "lazurio-own-server-")), { port } = server.address() as AddressInfo;
  undo.push(() => new Promise((done) => { server.closeAllConnections(); server.close(done); }), () => rmSync(dataDir, { recursive: true, force: true }));
  writeFileSync(listenUrlPath(dataDir), JSON.stringify({ url: `http://127.0.0.1:${port}`, pid: recorded }));
  return { port, options: { port: 8799, dataDir } };
}

test("a command goes to the server of its own data folder", async () => {
  const { port, options } = await answering(process.pid, process.pid);
  expect((await atRunningServer(options)).port).toBe(port);
});

test("another OpenMausBot on the recorded port gets no command", async () => {
  // The recorded pid is alive, as when the system has given the number to another program.
  const { options } = await answering(process.pid + 1, process.pid);
  expect(await atRunningServer(options)).toBe(options);
});
