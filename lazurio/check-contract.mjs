// Runs the pure part of the Environment browser's contract the way the page gets it: bundled by Vite, in a real browser.
// The server's toolchain runs every vector in server/lazurio/browser-contract.test.ts.
// Usage: CHROME=<chrome> node lazurio/check-contract.mjs
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite";

const root = new URL("..", import.meta.url).pathname, home = mkdtempSync(join(tmpdir(), "lazurio-contract-"));
const page = `import * as pure from "/lazurio/browser-contract/pure.js";
import { runPurePart } from "/lazurio/contract/vectors.ts";
const files = import.meta.glob("/lazurio/browser-contract/vectors/v1/*.json", { eager: true, import: "default" });
void fetch("/held", { method: "POST", body: JSON.stringify(runPurePart(Object.fromEntries(Object.entries(files).map(([path, file]) => [path.split("/").pop(), file])), pure)) });`;
const entry = join(root, "lazurio/contract/page.js");
const built = await build({ configFile: false, root, logLevel: "error", plugins: [{ name: "page", enforce: "pre", resolveId: (id) => id === entry ? id : null, load: (id) => id === entry ? page : null }],
  build: { write: false, lib: { entry, formats: ["iife"], name: "contract" } } });
const script = [built].flat()[0].output[0].code;
let held;
const said = new Promise((done) => { held = done; });
const server = createServer(async (req, res) => {
  if (req.url === "/held") { let body = ""; for await (const chunk of req) body += chunk; res.end(); held(JSON.parse(body)); return; }
  const first = req.url === "/";
  res.writeHead(first || req.url === "/page.js" ? 200 : 404, { "content-type": first ? "text/html" : "text/javascript" }).end(first ? '<!doctype html><meta charset="utf-8"><script src="/page.js"></script>' : script);
}).listen(0, "127.0.0.1");
await once(server, "listening");
const browser = spawn(process.env.CHROME ?? "google-chrome", ["--headless=new", "--no-sandbox", "--no-first-run", "--disable-gpu", `--user-data-dir=${join(home, "chrome")}`, `http://127.0.0.1:${server.address().port}/`], { stdio: "ignore" });
const gone = once(browser, "exit");
const answer = await Promise.race([said, gone.then(() => null, () => null), new Promise((late) => setTimeout(late, 45_000, null).unref())]);
browser.kill();
await Promise.race([gone.catch(() => {}), new Promise((late) => setTimeout(late, 5_000).unref())]);
server.closeAllConnections();
server.close();
rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
if (!answer) throw new Error("the browser never said whether the contract holds");
for (const one of answer.wrong) console.error(one);
if (answer.wrong.length || !answer.ran) process.exit(1);
console.log(`the contract's ${answer.ran} cases for a page hold in a browser`);
