// Clicks through the running interface and fails when something in sight leads to what is switched off.
// Usage: CHROME=<chrome> node --experimental-strip-types lazurio/check-off-ui.mjs [folder of the built interface, dist by default] [--phone] [--advanced] [--quick]
// Simple mode is what people get; upstream keeps an Advanced one in Settings, which must not lead anywhere either.
// It fails too when the page asks anything of another server than its own.
// A control is dead when its click asks an address of shared/lazurio/areas.ts. The list of controls it met goes to stdout with --list.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
// A phone has menus of its own.
const phone = process.argv.includes("--phone");
// Every push goes as deep as a page of Settings; a taken release goes all the way (lazurio-ci.yml).
const quick = process.argv.includes("--quick");
const mode = process.argv.includes("--advanced") ? "1" : "0";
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
  // Every load starts from the same first screen: a click that hid the sidebar must not decide what is found after it.
  try { localStorage.clear(); localStorage.setItem("omb-advanced-mode", "${mode}"); } catch {}
  // Nothing is written: a click that pauses, renames or deletes would change what the other tabs find. Its address is still noted.
  window.__asked = []; window.__ever = []; const real = window.fetch;
  window.fetch = function (input, init) {
    const path = new URL(typeof input === "string" ? input : input.url ?? String(input), location.href).pathname, method = (init?.method ?? input.method ?? "GET").toUpperCase();
    window.__asked.push(path); window.__ever.push(path);
    if (method !== "GET" && method !== "HEAD" && path.startsWith("/api/") && !path.startsWith("/api/auth/")) return Promise.resolve(new Response('{"error":"not during this check"}', { status: 503, headers: { "content-type": "application/json" } }));
    return real.apply(this, arguments);
  };
  window.open = () => null;
  // Beside the screen counts as in sight only in a strip that scrolls there, never in a list slid out of view.
  const within = (r) => r !== undefined && r.right > 0 && r.left < innerWidth;
  const shown = (el) => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 1 && r.height > 1 && (within(r) || within(el.closest("[role=tablist],[class*=overflow-x-auto],[class*=overflow-x-scroll]")?.getBoundingClientRect())) && s.visibility !== "hidden" && s.display !== "none" && !el.disabled && el.getAttribute("aria-disabled") !== "true"; };
  const name = (el) => (el.getAttribute("aria-label") || el.innerText || el.getAttribute("title") || "").replace(/[\\u2060-\\u2064]/g, "").replace(/\\s+/g, " ").trim().slice(0, 80);
  const top = () => [...document.querySelectorAll("[role=menu],[role=dialog],[role=alertdialog]")].filter((el) => shown(el)).pop();
  // Where a control stands: the menu or dialog on top by its name, its heading or its first item. The same control there is tried once.
  window.__place = () => { const el = top(); if (!el) return ""; const by = el.getAttribute("aria-labelledby"); return name(el.getAttribute("aria-label") ? el : (by && document.getElementById(by.split(" ")[0])) || el.querySelector("h1,h2,h3,[role=menuitem],button") || el); };
  // A sign-in or a key belongs to the Environment, so no field for one may be in sight.
  // The password a person makes up for a backup of their own signs nobody in anywhere.
  window.__fields = () => [...document.querySelectorAll("input[type=password],[data-key-row],[data-key-input],[data-code-paste],[data-redirect-paste],[data-engine-setup-api-key],[data-no-engines-api-keys]")].filter((el) => shown(el) && !el.closest("#backup-export")).map((el) => el.getAttribute("aria-label") || el.innerText?.slice(0, 60) || el.placeholder || el.tagName);
  // The keys of the texts in sight, in a build that marks them (src/lazurio/words.ts).
  window.__words = () => { const found = new Set(), read = (text) => { for (const [, code] of (text ?? "").matchAll(/\\u2060([\\u2061-\\u2064]+)\\u2060/g)) found.add(code.match(/.{4}/g).map((four) => String.fromCharCode([...four].reduce((sum, one) => sum * 4 + one.charCodeAt(0) - 0x2061, 0))).join("")); };
    for (const el of document.querySelectorAll("body *")) { const own = [...el.childNodes].some((node) => node.nodeType === 3 && node.data.includes("\\u2060")), said = ["aria-label", "title", "placeholder", "alt", "aria-description"].filter((name) => el.getAttribute(name)?.includes("\\u2060"));
      if ((own || said.length) && shown(el)) { for (const node of own ? el.childNodes : []) if (node.nodeType === 3) read(node.data); for (const name of said) read(el.getAttribute(name)); } }
    return [...found]; };
  window.__controls = () => [...(top() ?? document).querySelectorAll("button,[role=menuitem],[role=tab],[role=switch],a[href]")].filter(shown)
    .map((el) => { const card = el.closest("[data-settings-block]"); return { el, key: (card ? card.dataset.settingsBlock + " > " : "") + name(el) }; }).filter((c) => !/^$|> $/.test(c.key));
  window.__spot = (key) => { const c = window.__controls().find((c) => c.key === key); if (!c) return null; if (c.el.tagName === "A") c.el.addEventListener("click", (e) => e.preventDefault(), { once: true });
    c.el.scrollIntoView({ block: "nearest", inline: "nearest" }); const r = c.el.getBoundingClientRect(); window.__asked.length = 0; return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
})()`;

/** With --words it also lists every text that was in sight and has no Czech (src/lazurio/cs.json); that holds nothing up. It needs a build made with
 * VITE_LAZURIO_MARKED=1, whose texts carry their keys; --words=<file> writes down all that were seen. */
const wordsTo = process.argv.find((arg) => /^--words(=|$)/.test(arg))?.slice("--words=".length), visible = new Set();
/** What the page asked of anybody but its own server: an Environment's people are nobody else's business. */
const strangers = new Set();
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
  // What the page still waits for: its code and its data. A stream that stays open is let go after five seconds.
  const loading = new Map(), quiet = () => ![...loading.values()].some((since) => Date.now() - since < 5_000);
  socket.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.id) { waiting.get(m.id)?.(m); waiting.delete(m.id); } else if (m.method === "Network.requestWillBeSent") { const { origin, protocol } = new URL(m.params.request.url); if (protocol.startsWith("http") && origin !== base) strangers.add(m.params.request.url.slice(0, 200)); if (!/EventSource|WebSocket|Ping/.test(m.params.type)) loading.set(m.params.requestId, Date.now()); } else if (/^Network\.loading(Finished|Failed)$/.test(m.method)) loading.delete(m.params.requestId); else if (m.method === "Page.javascriptDialogOpening") void send("Page.handleJavaScriptDialog", { accept: m.params.type === "beforeunload" }); };
  const send = (method, params = {}) => new Promise((done) => {
    const own = ++id, late = setTimeout(() => { waiting.delete(own); if (list) console.log(`no answer to ${method} ${String(params.expression ?? "").slice(0, 80)}`); done({}); }, 10_000);
    waiting.set(own, (m) => { clearTimeout(late); done(m); }); socket.send(JSON.stringify({ id: own, method, params }));
  });
  const run = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result?.result?.value;
  if (phone) await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await send("Network.enable"); await send("Page.enable"); await send("Page.addScriptToEvaluateOnNewDocument", { source: inPage });
  // A real press and release: menus open on the press, which an element's own click() never sends.
  const click = async (key) => {
    const spot = await run(`window.__spot?.(${JSON.stringify(key)})`); if (!spot) return false;
    for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, ...spot, ...(type === "mouseMoved" ? {} : { button: "left", clickCount: 1 }) });
    return true;
  };
  const keys = async () => (await run("window.__controls?.().map((c) => c.key)")) ?? [];
  /** The page has settled once nothing it asked for is under way and what is in sight has stopped changing and moving, seen by the page itself: a busy machine is slow to draw. */
  const settle = async () => { let last = "", same = 0; for (let i = 0; i < 100 && same < 2; i++) {
    await wait(120); const now = await run("new Promise((done) => { const see = () => done(JSON.stringify(window.__controls?.().map((c) => [c.key, Math.round(c.el.getBoundingClientRect().left)]) ?? [])); requestAnimationFrame(() => requestIdleCallback(see, { timeout: 2000 })); setTimeout(see, 3000); })");
    same = quiet() && now && now !== "[]" && now === last ? same + 1 : 0; last = now; }
    if (wordsTo !== undefined) for (const key of await run("window.__words()") ?? []) visible.add(key); };
  const open = async (path) => {
    // A machine that changes its network under way interrupts a load; the load is asked for again.
    for (let i = 0; ; i++) {
      await send("Page.navigate", { url: base });
      if (await until("the page", () => run("window.__controls?.().length > 3"), 12_000).catch(() => false)) break;
      if (i === 4) throw new Error(`the page did not come up: ${await run("document.body.innerText.slice(0, 400)")}`);
    }
    await settle();
    // The list of bots can come a moment after the page does.
    for (const step of path) { if (!await until(step, () => click(step), 8_000).catch(() => false)) return false; await settle(); }
    return true;
  };
  // A busy machine can miss the page that signs the tab in; it is asked for again with a code of its own.
  for (let turn = 1; ; turn++) try {
    const offer = await fetch(`${base}/api/auth/pairing`, { method: "POST", body: JSON.stringify({ scopes: ["admin", "client"] }), headers: { "content-type": "application/json", origin: base } }).then((r) => r.json());
    await send("Page.navigate", { url: `${base}/pair#code=${offer.code ?? offer.pairing?.code}` });
    await until("the pairing page", () => click("Connect")); await until("the paired page", () => run("location.pathname === '/' && window.__controls?.().length > 3"), 15_000).catch(() => open([]));
    break;
  } catch (error) { if (turn === 4) throw error; }
  return { run, keys, settle, open, click };
}

for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => { browser.kill(); server.kill(); rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); process.exit(130); });
const words = JSON.parse(readFileSync(join(root, "src/locales/en.json"), "utf8"));
/** What these open is a large part of the app. A click on one that brings nothing was lost, and is made again. */
const DOORS = new Set(["botPanel.page.settings", "botPanel.advanced.title", "botPanel.avatar.edit", "botPanel.avatar.more", "sidebar.menu.settings", "automations.calendar"].map((key) => words[key]).filter(Boolean)), opened = new Set(), shut = new Set();
const dead = new Map(), seen = new Set(), met = [], missed = []; let alone = [];
try {
  await until("the server", () => fetch(`${base}/api/health`).then((r) => r.ok)); await until("the browser", () => fetch(`http://127.0.0.1:${debug}/json/version`).then((r) => r.ok));
  const send = (path, body) => fetch(base + path, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", origin: base } }).then((r) => r.json());
  const made = await send("/api/bots", { name: "Probe" }); await send(`/api/bots/${(made.bot ?? made).id}/messages`, { text: "Hello" });
  // From the first screen into every menu, page and dialog; the same control in the same place is tried once.
  // A click is followed only into what it newly brought into sight, so the menus around a page are not tried again on every page.
  const queue = [{ path: [], fresh: null }]; let busy = 0;
  const DEPTH = quick ? 3 : 5;
  // Bots made on the way have names of their own; a control of one is the control of all, and so with the models on offer.
  let names = []; const learn = async () => { const { bots = [] } = await fetch(`${base}/api/bots`).then((r) => r.json()).catch(() => ({})); names = bots.map((bot) => bot.name).sort((a, b) => b.length - a.length); };
  const plain = (key) => names.reduce((text, name) => text.replaceAll(name, "•"), key).replace(/(Claude )?(Fable|Opus|Sonnet|Haiku) [\d.]+/g, "a model").replace(/\d+/g, "#").replace(/^Add .+, .+/, "Add a template");
  const claim = (path, keys, fresh, place) => keys.filter((shown) => { const key = plain(shown), id = `${plain(place ?? "")} / ${key}`; if (fresh && !fresh.includes(shown) || seen.has(id)) return false; seen.add(id); met.push([...path, key].join(" › ")); return true; });
  // What the page asks by itself, with nobody clicking, is not the doing of a control.
  // Settings ask about updates and the team map about desktops as they open; what would show the answer is hidden.
  const byItself = new Set(["/api/updates/check", "/api/team-computers"]);
  const watcher = await tab(); await watcher.open([]); await wait(8_000); alone = [...new Set((await watcher.run("window.__asked") ?? []).filter(routeOff))];
  // Only what it repeats on a timer is skipped later. What it asked once while opening still counts against the control that asks it again.
  await watcher.run("void (window.__asked.length = 0)"); await wait(20_000); for (const path of await watcher.run("window.__asked") ?? []) byItself.add(path);
  const worker = async () => {
    const page = await tab();
    for (;;) {
      const next = queue.shift();
      if (!next) { if (!busy) return; await wait(100); continue; }
      // What a page that would not open again kept from being tried is tried later; what never works is counted, never dropped.
      const { path, fresh, turn = 0 } = next; let left = next.left; busy++;
      const later = (rest) => { if (!rest.length) return; if (turn < 4) queue.push({ path, fresh, left: rest, turn: turn + 1 }); else missed.push(...rest.map((key) => [...path, key].join(" › "))); };
      if (list) console.log(`${Math.round(performance.now() / 1000)} s  ${met.length} tried, ${queue.length} waiting  ${path.join(" › ") || "the first screen"}`);
      try {
        if (!await page.open(path)) { if (left) later(left); else if (turn < 2) queue.push({ ...next, turn: turn + 1 }); else missed.push(path.join(" › ")); continue; }
        await learn();
        left ??= claim(path, await page.keys(), fresh, await page.run("window.__place()"));
        while (left.length) {
          const key = left.shift();
          // Signing out ends the visit; everything else happens on data made for this check.
          if (/^(Sign out|Close|Close settings)$/.test(key)) continue;
          let before = await page.keys();
          if (!before.includes(key)) {
            if (!await page.open(path)) { later([key, ...left]); break; }
            // On a busy machine the last part of a page comes after it seemed settled.
            before = await until(key, async () => { const now = await page.keys(); return now.includes(key) && now; }, 5_000).catch(() => page.keys());
          }
          if (!await page.click(key)) { missed.push([...path, key].join(" › ")); continue; }
          await page.settle();
          const leads = async () => [...new Set((await page.run("window.__asked") ?? []).filter((asked) => routeOff(asked) && !byItself.has(asked)))];
          let off = await leads();
          // What a page asks by itself can come late, and what is refused is asked again on some later drawing. So the click is made again
          // on a page that has only just asked it: a control that leads there does it every time.
          const late = off.filter((asked) => alone.includes(asked));
          if (late.length) {
            if (!await page.open(path)) { later([key, ...left]); break; }
            await until("the page's own request", async () => { const ever = await page.run("window.__ever") ?? []; return late.every((asked) => ever.includes(asked)); }, 30_000).catch(() => undefined);
            if (!await page.click(key)) { later([key, ...left]); break; }
            await page.settle(); off = await leads();
          }
          if (off.length) { dead.set([...path, key].join(" › "), off); console.error(`DEAD  ${[...path, key].join(" › ")}  →  ${off.join(" ")}`); }
          const fields = await page.run("window.__fields()") ?? [];
          if (fields.length) { dead.set([...path, key].join(" › "), fields); console.error(`KEY  ${[...path, key].join(" › ")}  →  ${fields.join(", ")}`); }
          const after = await page.keys(), added = after.filter((k) => !before.includes(k));
          if (added.length && path.length + 1 < DEPTH) queue.push({ path: [...path, key], fresh: added });
          if (added.length) opened.add(key);
          // Where its page shows already, it brings nothing either; so one that has opened anywhere is not waited for again.
          else if (DOORS.has(key) && !opened.has(key)) { if (turn < 4) { later([key, ...left]); break; } shut.add(key); }
          if (JSON.stringify(after) !== JSON.stringify(before) && !await page.open(path)) { later(left); break; }
        }
      } finally { busy--; }
    }
  };
  await Promise.all(Array.from({ length: Number(process.env.TABS ?? 4) }, worker));
} finally {
  browser.kill(); server.kill(); await wait(500); rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
const czech = JSON.parse(readFileSync(join(root, "src/lazurio/cs.json"), "utf8")), english = wordsTo === undefined ? [] : [...visible].filter((key) => !(key in czech)).sort();
if (wordsTo) writeFileSync(wordsTo, JSON.stringify([...visible].sort(), null, 1));
for (const key of english) console.error(`NO CZECH  ${key}  ${words[key] ?? ""}`);
if (wordsTo !== undefined) { console.log(`${visible.size} texts were in sight, ${english.length} of them without Czech`); if (!visible.size) console.error("no text carries its key: build the interface with VITE_LAZURIO_MARKED=1"); }
if (list) for (const line of met.sort()) console.log(line);
for (const path of missed) console.log(`gone before it was tried  ${path}`);
// A check that did not get into Settings proves nothing about them.
const unseen = ["sidebar.menu.settings", "settings.group.ai", "settings.page.features", "settings.page.importExport", "settings.section.appearance", "sidebar.nav.automations", ...(quick ? [] : ["commandAllowlist.manage"]), ...(mode === "0" ? ["botPanel.advanced.title", "botPanel.avatar.more"] : ["botSettings.sections.identity"])]
  .map((key) => words[key]).filter((word) => !met.some((path) => path.endsWith(word)));
// Some controls do harm without asking an address first. None of them may have been in sight.
const NEVER = ["model.addApiKeys", "botIdentity.ai.openImageSettings", "automations.editor.app.cloud", "routines.runsOn.boat", "automations.newBox.whenAppEvent", "automations.recipes.open", "people.invite", "settings.simple.people.invite", "settings.simple.ai.setUp", "call.live.callWith", "chat.speak.read"];
for (const key of NEVER) if (!words[key]) { dead.set(key, []); console.error(`upstream has no text ${key} any more; look at NEVER in this file`); } else for (const path of met) if (new RegExp(`(?:^| › |> )${words[key].replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\{\w+\}/g, ".+")}$`).test(path)) { dead.set(path, [key]); console.error(`IN SIGHT  ${path}`); }
for (const key of opened) shut.delete(key);
if (shut.size) console.error(`DID NOT OPEN  ${[...shut].join(", ")}`);
if (unseen.length) console.error(`NOT REACHED  ${unseen.join(", ")}`);
console.log(`asked by the page as it opens; what shows the answer must be hidden: ${alone.sort().join(" ") || "nothing"}`);
console.log(`${met.length} controls tried, ${missed.length} gone before that, ${dead.size} lead to what is off`);
// A few menus close by themselves. More than that means that this machine was too busy to look, which is no pass.
for (const url of strangers) console.error(`ASKED A STRANGER  ${url}`);
const blind = missed.length > Math.max(10, met.length * 0.03);
if (blind) console.error("TOO MUCH WAS NOT TRIED  run it again on a quieter machine");
process.exit(dead.size || unseen.length || shut.size || strangers.size || blind || wordsTo !== undefined && !visible.size ? 1 : 0);
