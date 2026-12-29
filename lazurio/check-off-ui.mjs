// Clicks through the running interface and fails when something in sight leads to what is switched off.
// Usage: CHROME=<chrome> node --experimental-strip-types lazurio/check-off-ui.mjs [folder of the built interface, dist by default]
// A control is dead when its click asks an address of shared/lazurio/areas.ts. The list of controls it met goes to stdout with --list.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { routeOff } from "../shared/lazurio/areas.ts";

const root = new URL("..", import.meta.url).pathname;
const args = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
const list = process.argv.includes("--list");
const dist = resolve(args[0] ?? join(root, "dist"));
if (!existsSync(join(dist, "index.html"))) throw new Error(`no built interface in ${dist}`);
const chrome = process.env.CHROME ?? "google-chrome";
const home = mkdtempSync(join(tmpdir(), "lazurio-bots-ui-"));
const freePort = () => new Promise((done) => { const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => done(port)); }); });
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const until = async (what, probe, ms = 60_000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(100)) { const got = await probe().catch(() => undefined); if (got) return got; } throw new Error(`${what} did not come up`); };

const [port, hooks, debug] = [await freePort(), await freePort(), await freePort()];
const env = { PATH: process.env.PATH, HOME: home, TMPDIR: home, OMB_DATA_DIR: join(home, "data"), OMB_STATIC_DIR: dist, OMB_PORT: String(port), OMB_WEBHOOK_PORT: String(hooks), OMB_BROWSER_CONNECTION: join(home, "browser-connection.json") };
mkdirSync(env.OMB_DATA_DIR, { recursive: true });
writeFileSync(join(env.OMB_DATA_DIR, "config.json"), JSON.stringify({ instances: { claude: { driver: "claudeAgent", displayName: "Fake", config: { cli: join(root, "server/testing/fake-claude-cli.ts") } } } }));
const server = spawn(process.execPath, ["--experimental-strip-types", "--no-warnings", "server/index.ts"], { cwd: root, env, stdio: "ignore" });
const browser = spawn(chrome, ["--headless=new", "--no-sandbox", "--no-first-run", "--disable-gpu", "--disable-renderer-backgrounding", "--disable-background-timer-throttling", "--disable-backgrounding-occluded-windows", "--window-size=1400,1000", `--user-data-dir=${join(home, "chrome")}`, `--remote-debugging-port=${debug}`, "about:blank"], { stdio: "ignore" });
const base = `http://127.0.0.1:${port}`;

// Runs in the page before its own code: writes down every address asked for, and answers questions about what is in sight.
const inPage = `(() => {
  try { localStorage.setItem("omb-advanced-mode", "1"); } catch {}
  window.__asked = []; const real = window.fetch;
  window.fetch = function (input, init) { try { window.__asked.push(new URL(typeof input === "string" ? input : input.url ?? String(input), location.href).pathname); } catch {} return real.apply(this, arguments); };
  window.open = () => null;
  const shown = (el) => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 1 && r.height > 1 && s.visibility !== "hidden" && s.display !== "none" && !el.disabled && el.getAttribute("aria-disabled") !== "true"; };
  const name = (el) => (el.getAttribute("aria-label") || el.innerText || el.getAttribute("title") || "").replace(/\\s+/g, " ").trim().slice(0, 80);
  const top = () => [...document.querySelectorAll("[role=menu],[role=dialog],[role=alertdialog]")].filter((el) => shown(el)).pop();
  window.__controls = () => [...(top() ?? document).querySelectorAll("button,[role=menuitem],[role=tab],[role=switch],a[href]")].filter(shown)
    .map((el) => { const card = el.closest("[data-settings-block]"); return { el, key: (card ? card.dataset.settingsBlock + " > " : "") + name(el) }; }).filter((c) => !/^$|> $/.test(c.key));
  window.__click = (key) => { const c = window.__controls().find((c) => c.key === key); if (!c) return false; if (c.el.tagName === "A") c.el.addEventListener("click", (e) => e.preventDefault(), { once: true }); c.el.click(); return true; };
})()`;

const connect = async (address) => { const socket = new WebSocket(address); await new Promise((done, fail) => { socket.onopen = done; socket.onerror = fail; }); return socket; };
/** A signed-in tab with a profile of its own: tabs of one profile share six connections to a server and each keeps one open. */
async function tab() {
  const { webSocketDebuggerUrl } = await fetch(`http://127.0.0.1:${debug}/json/version`).then((r) => r.json());
  const control = await connect(webSocketDebuggerUrl);
  const ask = (id, method, params) => new Promise((done) => { control.addEventListener("message", ({ data }) => { const m = JSON.parse(data); if (m.id === id) done(m.result); }); control.send(JSON.stringify({ id, method, params })); });
  const { browserContextId } = await ask(1, "Target.createBrowserContext", {});
  const { targetId } = await ask(2, "Target.createTarget", { url: "about:blank", browserContextId });
  const socket = await connect(`ws://127.0.0.1:${debug}/devtools/page/${targetId}`);
  let id = 0; const waiting = new Map();
  socket.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.id) { waiting.get(m.id)?.(m); waiting.delete(m.id); } else if (m.method === "Page.javascriptDialogOpening") void send("Page.handleJavaScriptDialog", { accept: m.params.type === "beforeunload" }); };
  const send = (method, params = {}) => new Promise((done) => {
    const own = ++id, late = setTimeout(() => { waiting.delete(own); if (list) console.log(`no answer to ${method} ${String(params.expression ?? "").slice(0, 80)}`); done({}); }, 10_000);
    waiting.set(own, (m) => { clearTimeout(late); done(m); }); socket.send(JSON.stringify({ id: own, method, params }));
  });
  const run = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result?.result?.value;
  await send("Page.enable"); await send("Page.addScriptToEvaluateOnNewDocument", { source: inPage });
  const keys = async () => (await run("window.__controls?.().map((c) => c.key)")) ?? [];
  /** The page has settled once what is in sight stops changing. */
  const settle = async () => { let last = ""; for (let i = 0; i < 25; i++) { await wait(120); const now = JSON.stringify(await keys()); if (now === last && now !== "[]") return; last = now; } };
  const open = async (path) => {
    // A machine that changes its network under way interrupts a load; the load is asked for again.
    for (let i = 0; ; i++) {
      await send("Page.navigate", { url: base });
      if (await until("the page", () => run("window.__controls?.().length > 3"), 12_000).catch(() => false)) break;
      if (i === 4) throw new Error(`the page did not come up: ${await run("document.body.innerText.slice(0, 400)")}`);
    }
    await settle();
    for (const step of path) { if (!await run(`window.__click(${JSON.stringify(step)})`)) return false; await settle(); }
    return true;
  };
  const offer = await fetch(`${base}/api/auth/pairing`, { method: "POST", body: JSON.stringify({ scopes: ["admin", "client"] }), headers: { "content-type": "application/json", origin: base } }).then((r) => r.json());
  await send("Page.navigate", { url: `${base}/pair#code=${offer.code ?? offer.pairing?.code}` });
  await until("the pairing page", () => run("window.__click?.('Connect')")); await until("the paired page", () => run("location.pathname === '/' && window.__controls?.().length > 3"), 15_000).catch(async (error) => { throw new Error(`${error.message}: ${await run("location.href + ' ' + document.body.innerText.slice(0, 300) + ' | ' + window.__controls?.().map((c) => c.key) + ' | ' + window.__asked")}`); });
  return { run, keys, settle, open };
}

const dead = new Map(), seen = new Set(), met = [];
try {
  await until("the server", () => fetch(`${base}/api/health`).then((r) => r.ok)); await until("the browser", () => fetch(`http://127.0.0.1:${debug}/json/version`).then((r) => r.ok));
  // From the first screen into every menu, page and dialog; the same control in the same place is tried once.
  // A click is followed only into what it newly brought into sight, so the menus around a page are not tried again on every page.
  const queue = [{ path: [], fresh: null }]; let busy = 0;
  const DEPTH = 4;
  const claim = (path, keys, fresh) => keys.filter((key) => { const id = path.length > 1 ? `${path.at(-1)} / ${key}` : key; if (fresh && !fresh.includes(key) || seen.has(id)) return false; seen.add(id); met.push([...path, key].join(" › ")); return true; });
  // What the page asks by itself, with nobody clicking, is not the doing of a control.
  const byItself = new Set();
  const watcher = await tab(); await watcher.open([]); await wait(8_000); for (const path of await watcher.run("window.__asked") ?? []) byItself.add(path);
  const click = (page, key) => page.run(`window.__asked.length = 0; window.__click(${JSON.stringify(key)})`);
  const worker = async () => {
    const page = await tab();
    for (;;) {
      const next = queue.shift();
      if (!next) { if (!busy) return; await wait(100); continue; }
      const { path, fresh } = next; busy++;
      if (list) console.log(`${Math.round(performance.now() / 1000)} s  ${met.length} tried, ${queue.length} waiting  ${path.join(" › ") || "the first screen"}`);
      try {
        if (!await page.open(path)) continue;
        for (const key of claim(path, await page.keys(), fresh)) {
          // Signing out ends the visit; everything else happens on data made for this check.
          if (/^(Sign out|Close|Close settings)$/.test(key)) continue;
          let before = await page.keys();
          if (!before.includes(key)) { if (!await page.open(path)) break; before = await page.keys(); }
          if (!await click(page, key)) continue;
          await page.settle();
          const off = [...new Set((await page.run("window.__asked") ?? []).filter((asked) => routeOff(asked) && !byItself.has(asked)))];
          if (off.length) { dead.set([...path, key].join(" › "), off); console.error(`DEAD  ${[...path, key].join(" › ")}  →  ${off.join(" ")}`); }
          const after = await page.keys(), added = after.filter((k) => !before.includes(k));
          if (added.length && path.length + 1 < DEPTH) queue.push({ path: [...path, key], fresh: added });
          if (JSON.stringify(after) !== JSON.stringify(before) && !await page.open(path)) break;
        }
      } finally { busy--; }
    }
  };
  await Promise.all(Array.from({ length: Number(process.env.TABS ?? 4) }, worker));
} finally {
  browser.kill(); server.kill(); await wait(500); rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
if (list) for (const line of met.sort()) console.log(line);
console.log(`${met.length} controls tried, ${dead.size} lead to what is off`);
process.exit(dead.size || met.length < 100 ? 1 : 0);
